"""Reconcile residual masks, isolate duplicates, and produce review-only proposals."""
import argparse
import json
from pathlib import Path

import cv2
import numpy as np

from tools.wall_rescan.change_scan import overlaps
from tools.wall_rescan.merge_change_scan import appearance_delta, review_proposals
from tools.wall_rescan.sam2_refresh import digest, raster, write


def simple(polygon):
    """Reject the same strict segment crossings as the browser's validateHold."""
    def turn(a, b, c):
        return (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0])

    if not 3 <= len(polygon) <= 16 or not cv2.contourArea(np.float32(polygon)):
        return False
    if not all(0 <= value <= 1 for point in polygon for value in point):
        return False
    segments = list(zip(polygon, polygon[1:]+polygon[:1]))
    return not any(turn(a, b, c)*turn(a, b, d) < 0 and turn(c, d, a)*turn(c, d, b) < 0
                   for i, (a, b) in enumerate(segments) for c, d in segments[i+2:])


def rim_support(image, polygon):
    """Fraction of inner rim pixels close to a visible edge, in native coordinates."""
    points = raster(polygon, image.shape[1::-1])
    x, y, w, h = cv2.boundingRect(points)
    x0, y0 = max(x-8, 0), max(y-8, 0)
    crop = image[y0:y+h+8, x0:x+w+8]
    mask = np.zeros(crop.shape[:2], np.uint8)
    cv2.fillPoly(mask, [points-np.int32([x0, y0])], 1)
    rim = mask - cv2.erode(mask, np.ones((5, 5), np.uint8))
    gradient = cv2.morphologyEx(cv2.GaussianBlur(crop, (5, 5), 1), cv2.MORPH_GRADIENT,
                                np.ones((9, 9), np.uint8)).max(2)
    return float(np.count_nonzero((gradient > 30) & (rim > 0)) / max(1, cv2.countNonZero(rim)))


def refine(items, deferred, candidates, image, reference, old):
    size = image.shape[1::-1]
    kept, aside = [], []
    for item in items:
        if simple(item['polygon']):
            kept.append(item)
        else:
            aside.append(dict(item, reason='invalid-outline'))
    # Reconsider borderline inherited masks only if appearance and scale agree.
    for h in deferred:
        evidence = h.get('evidence', {})
        if (h['reason'] == 'weak-inherited-mask' and len(h['oldHoldIds']) == 1
                and evidence['modelScore'] >= .85 and evidence['oldMaskIoU'] >= .6
                and .8 <= evidence['areaRatio'] <= 1.25 and simple(h['polygon'])
                and appearance_delta(old[h['oldHoldIds'][0]], reference, image) < 60
                and not any(iou > .4 for _, _, iou, _ in overlaps([h], kept, size))):
            kept.append({k: v for k, v in h.items() if k != 'reason'})
        else:
            aside.append(h)

    # Each crop can yield three competing masks for its prompt. Prefer a strong
    # edge and independent support from a previously deferred SAM2 pass.
    support = np.zeros(len(candidates))
    for i, _, iou, _ in overlaps(candidates, deferred, size):
        support[i] = max(support[i], iou)
    ranked = []
    for i, h in enumerate(candidates):
        if not simple(h['polygon']):
            aside.append(dict(h, reason='invalid-residual'))
            continue
        area = cv2.contourArea(np.float32(np.asarray(h['polygon'])*size))
        rim = rim_support(image, h['polygon'])
        if area < 1100 or rim < .72 or (h['score'] < .8 and support[i] < .5):
            aside.append(dict(h, reason='weak-residual'))
            continue
        quality = h['score'] + .12*rim + .06*support[i]
        ranked.append((quality, i))
    used = set()
    for _, i in sorted(ranked, reverse=True):
        h = candidates[i]
        point = tuple(h['point'])
        if point in used:
            aside.append(dict(h, reason='alternate-mask'))
            continue
        item = dict(h, id=f'residual-{i}', source='residual', oldHoldIds=[], status='needs-review')
        neighbors = list(overlaps([item], kept, size))
        if any(iou >= .4 or inside >= .75 for _, _, iou, inside in neighbors):
            aside.append(dict(item, reason='overlapping-residual'))
            continue
        kept.append(item)
        used.add(point)
    return kept, aside


def run(folder, merged, residual, output):
    cv2.setNumThreads(1)
    data = json.loads(merged.read_text())
    scan = json.loads(residual.read_text())
    base = json.loads((folder/'sam2-proposals.json').read_text())
    meta = base['metadata']
    expected = dict(image=digest(folder/'wall_registered.jpg'), reference=digest(folder/'reference.jpg'),
                    coverage=digest(folder/'coverage.png'), model=meta['checkpointSha256'])
    if (scan['metadata'] != expected or data['metadata'] != expected or scan['mergedSha256'] != digest(merged)
            or any(x['publishable'] is not False for x in (base, data, scan))
            or meta['hashes'] != dict(image=expected['image'], coverage=expected['coverage'],
                                      oldHolds=digest(folder/'reference-holds.json'),
                                      uncertainty=digest(folder/'uncertainty.png'))):
        raise ValueError('Input evidence mismatch')
    image = cv2.imread(str(folder/'wall_registered.jpg'))
    reference = cv2.imread(str(folder/'reference.jpg'))
    old = {e['oldHoldId']: e['oldGeometry'] for e in base['entries']}
    kept, aside = refine(data['runs']['automatic'], data['deferred']['automatic'],
                         scan['candidates'], image, reference, old)
    coverage = cv2.imread(str(folder/'coverage.png'), 0)
    flags = cv2.imread(str(folder/'uncertainty.png'), 0) & 14
    result = review_proposals(base, kept, data['identityReview'], coverage, flags)
    result['metadata'].pop('supplementalSources', None)
    result['metadata']['limitations'] = [
        'Drafts combine inherited prompts and local automatic scans. Physical identity requires review.',
        'Unobserved regions and nearby nested grips may be missed. Inspect the deferred list.',
    ]
    result['metadata'].update(residualSha256=digest(residual), mergedSha256=digest(merged),
                              deferredCount=len(aside), automatedUpdate=True)
    result['deferred'] = aside
    write(output, result)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ('folder', 'merged', 'residual', 'output'):
        parser.add_argument(arg, type=Path)
    args = parser.parse_args()
    if args.output.exists():
        parser.error('Choose a new output file')
    run(**vars(args))
