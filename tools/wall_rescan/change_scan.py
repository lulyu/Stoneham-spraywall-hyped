"""Experimental change-guided SAM2 scan. Outputs unreviewed candidates only."""
import argparse
from pathlib import Path

import cv2
import numpy as np

from tools.wall_rescan.sam2_refresh import CONFIG, coverage_fraction, digest, polygon_overlap, write


def overlaps(items, others, size):
    boxes = np.asarray([[np.min(h['polygon'], axis=0), np.max(h['polygon'], axis=0)]
                        for h in others]).reshape(-1, 2, 2)
    for i, h in enumerate(items):
        lo, hi = np.min(h['polygon'], axis=0), np.max(h['polygon'], axis=0)
        for j in np.flatnonzero(((boxes[:, 1] >= lo) & (boxes[:, 0] <= hi)).all(axis=1)):
            iou, inside = polygon_overlap(h['polygon'], others[j]['polygon'], size)
            if iou:
                yield i, int(j), iou, inside


def change_points(reference, image, coverage):
    """Sample change interiors, including neutral colors and previously occupied areas."""
    h, w = image.shape[:2]
    small = (w // 4, h // 4)

    def smooth(frame):
        return cv2.GaussianBlur(cv2.resize(frame, small, interpolation=cv2.INTER_AREA), (9, 9), 2)

    before, after = smooth(reference), smooth(image)
    delta = cv2.absdiff(before, after).max(2)
    valid = cv2.resize(coverage, small, interpolation=cv2.INTER_NEAREST) > 0
    # Prioritize color interiors before the neutral and low-contrast passes.
    chroma = np.ptp(after, axis=2)
    points = []
    available = valid.astype(np.uint8)
    for region in [(delta > 42) & (chroma > 34), delta > 48, (delta > 23) & (chroma > 48)]:
        dist = cv2.distanceTransform((region & valid).astype(np.uint8), cv2.DIST_L2, 5)
        while True:
            _, radius, _, (x, y) = cv2.minMaxLoc(dist, mask=available)
            if radius < 4:
                break
            points.append((4*x+2, 4*y+2))
            cv2.circle(available, (x, y), 16, 0, -1)
    return points


def tiles(points, size, stride=800, pad=200):
    groups = {}
    for x, y in points:
        key = (x // stride, y // stride)
        groups.setdefault(key, []).append((x, y))
    for (i, j), seeds in groups.items():
        x, y = max(0, i*stride-pad), max(0, j*stride-pad)
        right, bottom = min(size[0], (i+1)*stride+pad), min(size[1], (j+1)*stride+pad)
        yield (x, y, right, bottom), (np.asarray(seeds)-(x, y))/(right-x, bottom-y)


def edge_tiles(image, coverage):
    """Look for thin side-on holds missed by the coarse change grid."""
    h, w = image.shape[:2]
    band = min(192, w // 8)
    for left, right in [(0, band), (w-band, w)]:
        strip = image[:, left:right]
        color = np.ptp(cv2.GaussianBlur(strip, (7, 7), 2), axis=2)
        valid = coverage[:, left:right] > 0
        distance = cv2.distanceTransform(((color > 40) & valid).astype(np.uint8), cv2.DIST_L2, 5)
        for top in range(0, h, 384):
            points = []
            part = distance[top:top+384]
            while True:
                _, radius, _, (u, v) = cv2.minMaxLoc(part)
                if radius < 5:
                    break
                points.append((u+left, v+top))
                cv2.circle(part, (u, v), 36, 0, -1)
            if points:
                x, y = (0 if not left else max(0, w-544)), max(0, top-96)
                r, b = min(w, x+544), min(h, top+480)
                yield (x, y, r, b), (np.asarray(points)-(x, y))/(r-x, b-y)


def outline(mask, origin, size, coverage):
    contours, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return
    contour = max(contours, key=cv2.contourArea)
    x, y, w, h = cv2.boundingRect(contour)
    if min(x, y, mask.shape[1]-x-w, mask.shape[0]-y-h) < 2:
        return
    area = cv2.contourArea(contour)
    if area < 420 or area < .27*w*h or area > .55*mask.size:
        return
    epsilon = .004*cv2.arcLength(contour, True)
    polygon = cv2.approxPolyDP(contour, epsilon, True)
    while len(polygon) > 16:
        epsilon *= 1.2
        polygon = cv2.approxPolyDP(contour, epsilon, True)
    normalized = ((polygon[:, 0]+origin)/size).tolist()
    if len(normalized) >= 3 and coverage_fraction(normalized, coverage, size) >= .99:
        return normalized


def scan(folder, checkpoint, output, edges=False):
    import torch
    from sam2.automatic_mask_generator import SAM2AutomaticMaskGenerator
    from sam2.build_sam import build_sam2

    torch.set_num_threads(2)
    torch.manual_seed(0)
    cv2.setNumThreads(1)
    image = cv2.imread(str(folder/'wall_registered.jpg'))
    coverage = cv2.imread(str(folder/'coverage.png'), 0)
    reference = cv2.imread(str(folder/'reference.jpg'))
    if image is None or reference is None or coverage is None:
        raise ValueError('Missing registered image, reference image or coverage')
    size = image.shape[1::-1]
    if reference.shape != image.shape or coverage.shape != image.shape[:2]:
        raise ValueError('Image, coverage and reference must share the registered frame')
    if edges:
        crops = list(edge_tiles(image, coverage))
    else:
        crops = list(tiles(change_points(reference, image, coverage), size))
    metadata = dict(image=digest(folder/'wall_registered.jpg'), reference=digest(folder/'reference.jpg'),
                    coverage=digest(folder/'coverage.png'), model=digest(checkpoint),
                    mode='edges' if edges else 'changes')
    print(sum(len(grid) for _, grid in crops), 'points in', len(crops), 'crops', flush=True)
    candidates = []
    if not crops:
        write(output, dict(metadata=metadata, publishable=False, complete=True, candidates=[]))
        return
    model = build_sam2(CONFIG, str(checkpoint), device='cpu', apply_postprocessing=False)
    with torch.inference_mode():
        for index, ((x, y, r, b), grid) in enumerate(crops):
            generator = SAM2AutomaticMaskGenerator(
                model, points_per_side=None, point_grids=[grid], points_per_batch=8,
                pred_iou_thresh=.69, stability_score_thresh=.80, box_nms_thresh=.8)
            for result in generator.generate(cv2.cvtColor(image[y:b, x:r], cv2.COLOR_BGR2RGB)):
                polygon = outline(result['segmentation'], (x, y), size, coverage)
                if polygon:
                    candidates.append(dict(polygon=polygon, score=float(result['predicted_iou']),
                                           stability=float(result['stability_score'])))
            print(index+1, len(grid), len(candidates), flush=True)
            write(output, dict(metadata=metadata, publishable=False, complete=index+1 == len(crops), candidates=candidates))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('checkpoint', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--edges', action='store_true')
    args = parser.parse_args()
    if args.output.exists():
        parser.error('Choose a new output file')
    scan(args.folder, args.checkpoint, args.output, args.edges)
