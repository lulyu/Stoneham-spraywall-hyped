"""Fuse independent local masks with prior drafts without assigning physical identities."""
import argparse
import json
from pathlib import Path

import cv2
import numpy as np

from tools.wall_rescan.change_scan import overlaps
from tools.wall_rescan.sam2_refresh import coverage_fraction, digest, write


def appearance_delta(hold, reference, image):
    """Median channel change in the interior, avoiding parallax at the rim."""
    points = np.rint(np.asarray(hold['polygon'])*image.shape[1::-1]).astype(np.int32)
    x, y, w, h = cv2.boundingRect(points)
    mask = cv2.fillPoly(np.zeros((h, w), np.uint8), [points-np.int32([x, y])], 1)
    distance = cv2.distanceTransform(mask, cv2.DIST_L2, 5)
    delta = cv2.absdiff(image[y:y+h, x:x+w], reference[y:y+h, x:x+w]).max(2)
    interior = distance[:delta.shape[0], :delta.shape[1]] > .25*distance.max()
    return float(np.median(delta[interior])) if interior.any() else 255.


def identity_review(old, inherited, differences):
    stable = {h['oldHoldIds'][0] for h in inherited
              if len(h['oldHoldIds']) == 1 and h['evidence']['oldMaskIoU'] >= .7}
    return [h['id'] for h in old if h['id'] not in stable or differences[h['id']] >= 40]


def merge(previous, automatic, size, differences):
    """Keep supported nested grips. Quarantine weak fragments instead of deleting IDs."""
    local = sorted(automatic, key=lambda p: p['score'] + .25*p['stability'], reverse=True)
    suppressed = set()
    for i, j, iou, _ in overlaps(local, local, size):
        if i < j and i not in suppressed and iou >= .5:
            suppressed.add(j)
    local = [h for j, h in enumerate(local) if j not in suppressed]
    evidence = [[] for _ in previous]
    for i, j, iou, inside in overlaps(previous, local, size):
        evidence[i].append((iou, inside, j))

    kept, deferred, covered = [], [], set()
    nested_details = set()
    for item, neighbors in zip(previous, evidence):
        score = item['evidence']['modelScore']
        inherited = bool(item['oldHoldIds'])
        weak = (inherited and score < .91 and item['evidence']['oldMaskIoU'] < .8
                and all(differences[key] >= 40 for key in item['oldHoldIds']))
        supported = any(iou >= .5 for iou, _, _ in neighbors)
        if weak and not supported:
            nested = any(inside >= .8 for _, inside, _ in neighbors)
            reason = 'possible-fragment' if nested else 'weak-inherited-mask'
            deferred.append(dict(item, reason=reason))
            continue
        # A newly proposed piece of an otherwise stable grip is often a
        # highlight or bolt. Keep it available for review as a possible add-on.
        if inherited and score >= .91 and item['evidence']['oldMaskIoU'] >= .8:
            for iou, inside, j in neighbors:
                if (inside >= .8 and iou < .5 and
                        cv2.contourArea(np.float32(local[j]['polygon'])) <
                        cv2.contourArea(np.float32(item['polygon']))):
                    nested_details.add(j)
        kept.append(item)
        covered.update(j for iou, _, j in neighbors if iou >= .5)

    for j, h in enumerate(local):
        if j in covered:
            continue
        area = cv2.contourArea(np.float32(np.array(h['polygon'])*size))
        edge = h['source'] == 'edges'
        if j in nested_details:
            deferred.append(dict(h, reason='detail-of-stable-hold'))
        elif area < (450 if edge else 1100) or h['score'] < .86 or h['stability'] < .9:
            deferred.append(dict(h, reason='weak-local-mask'))
        else:
            kept.append(h)
    return kept, deferred


def read_scan(path, expected, mode):
    data = json.loads(path.read_text())
    if not data['complete'] or data['metadata'] != dict(expected, mode=mode):
        raise ValueError(f'Incomplete or mismatched {mode} scan')
    return [dict(h, id=f'{mode}-{i}', source=mode, oldHoldIds=[], status='needs-review')
            for i, h in enumerate(data['candidates'])]


def review_proposals(base, masks, priority, coverage, uncertainty):
    """Adapt the merged run to candidate_review, without carrying over any approvals."""
    size = base['metadata']['imageSize']
    proposals = []
    links = {}
    for mask in masks:
        if mask['oldHoldIds'] or mask.get('newLocation'):
            item = mask
        else:
            poly = mask['polygon']
            evidence = dict(modelScore=min(1., mask['score']),
                            observedFraction=coverage_fraction(poly, coverage, size),
                            uncertaintyFraction=coverage_fraction(poly, uncertainty, size))
            item = dict(mask, id=base['metadata']['hashes']['image'][:16] + '-' + mask['id'],
                        kind='hold', newLocation=True, evidence=evidence,
                        center=np.mean(poly, axis=0).tolist())
        proposals.append(item)
        for key in mask['oldHoldIds']:
            links[key] = mask['id']
    entries = []
    for entry in base['entries']:
        key = entry['oldHoldId']
        updated = dict(entry, proposalId=links.get(key))
        if key in priority or key not in links:
            updated['recommendation'] = 'identity-review-required'
        entries.append(updated)
    inherited = sum(bool(p['oldHoldIds']) for p in proposals)
    meta = dict(base['metadata'], proposalCount=len(proposals), inheritedProposalCount=inherited,
                supplementalProposalCount=len(proposals)-inherited, identityReviewRequiredCount=len(priority),
                recommendations={r: sum(e['recommendation'] == r for e in entries)
                                 for r in sorted({e['recommendation'] for e in entries})})
    return dict(base, metadata=meta, entries=entries, proposals=proposals, publishable=False)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('changes', type=Path)
    parser.add_argument('edges', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--review-output', type=Path, help='New proposals file for candidate_review')
    args = parser.parse_args()
    if args.review_output and (args.review_output.exists() or args.review_output.resolve() == args.output.resolve()):
        parser.error('Choose a separate new review output file')
    if args.output.exists():
        parser.error('Choose a new output file')
    folder = args.folder
    base = json.loads((folder/'sam2-proposals.json').read_text())
    meta = base['metadata']
    size = meta['imageSize']
    expected = dict(image=digest(folder/'wall_registered.jpg'), reference=digest(folder/'reference.jpg'),
                    coverage=digest(folder/'coverage.png'), model=meta['checkpointSha256'])
    for key in ('image', 'coverage'):
        if expected[key] != meta['hashes'][key]:
            raise ValueError(f'Baseline {key} hash mismatch')
    changes = read_scan(args.changes, expected, 'changes')
    edges = read_scan(args.edges, expected, 'edges')
    previous = base['proposals']
    inherited = [p for p in previous if p['oldHoldIds']]
    if digest(folder/'reference-holds.json') != meta['hashes']['oldHolds']:
        raise ValueError('Reference holds hash mismatch')
    old = json.loads((folder/'reference-holds.json').read_text())
    image = cv2.imread(str(folder/'wall_registered.jpg'))
    reference = cv2.imread(str(folder/'reference.jpg'))
    differences = {h['id']: appearance_delta(h, reference, image) for h in old}
    priority = identity_review(old, inherited, differences)
    runs, deferred = {}, {}
    for label, drafts, masks in [('changes', inherited, changes),
                                  ('automatic', inherited, changes+edges),
                                  ('hybrid', previous, changes+edges)]:
        runs[label], deferred[label] = merge(drafts, masks, size, differences)
    if args.review_output:
        if digest(folder/'uncertainty.png') != meta['hashes']['uncertainty']:
            raise ValueError('Uncertainty hash mismatch')
        coverage = cv2.imread(str(folder/'coverage.png'), 0)
        flags = cv2.imread(str(folder/'uncertainty.png'), 0) & 14
        write(args.review_output, review_proposals(base, runs['hybrid'], priority, coverage, flags))
    write(args.output, dict(publishable=False, reviewRequired=True, metadata=expected,
                            identityReview=priority, runs=runs, deferred=deferred))


if __name__ == '__main__':
    main()
