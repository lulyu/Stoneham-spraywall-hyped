"""Find changed grip interiors left uncovered after merging the first SAM2 passes."""
import argparse
import json
from pathlib import Path

import cv2
import numpy as np

from tools.wall_rescan.change_scan import CONFIG, outline
from tools.wall_rescan.sam2_refresh import digest, write


def seeds(image, reference, coverage, proposals):
    """Propose peaks on a fresh residual map. Avoid old-mask rims and new-photo gaps."""
    w, h = image.shape[1::-1]
    size = (w//2, h//2)

    def blur(frame):
        reduced = cv2.resize(frame, size, interpolation=cv2.INTER_AREA)
        return cv2.GaussianBlur(reduced, (7, 7), 1.5)

    after, before = blur(image), blur(reference)
    free = cv2.resize(coverage, size, interpolation=cv2.INTER_NEAREST)
    for item in proposals:
        cv2.fillPoly(free, [np.int32(np.array(item['polygon'])*size)], 0)
    free = cv2.erode(free, np.ones((11, 11), np.uint8))
    chroma = np.ptp(after, axis=2)
    delta = cv2.absdiff(after, before).max(2)
    points = []
    colorful = (chroma > 38) & (delta > 22)
    neutral = (delta > 50) & ((after.max(2) < 90) | (after.min(2) > 185))
    for foreground, threshold in [(colorful, 6), (neutral, 7)]:
        distance = cv2.distanceTransform(np.uint8(foreground & (free > 0)), cv2.DIST_L2, 5)
        while True:
            _, radius, _, (x, y) = cv2.minMaxLoc(distance)
            if radius < threshold:
                break
            points.append((2*x, 2*y, round(2*radius, 1)))
            cv2.circle(distance, (x, y), 38, 0, -1)
            cv2.circle(free, (x, y), 38, 0, -1)
    return points


def patches(points, size):
    """Pack disjoint contexts into a single encoder input, preserving native pixels."""
    for side, count in [(320, 3), (544, 2)]:
        group = [pt for pt in points if (pt[2] > 42) == (count == 2)]
        for start in range(0, len(group), count**2):
            batch = []
            for i, (x, y, radius) in enumerate(group[start:start+count**2]):
                left = min(max(0, x-side//2), size[0]-side)
                top = min(max(0, y-side//2), size[1]-side)
                batch.append((left, top, i%count*side, i//count*side, x, y, radius))
            yield side, count, batch


def predict(image, coverage, points, checkpoint):
    import torch
    from sam2.build_sam import build_sam2
    from sam2.sam2_image_predictor import SAM2ImagePredictor

    torch.set_num_threads(1)
    torch.manual_seed(0)
    model = build_sam2(CONFIG, str(checkpoint), device='cpu', apply_postprocessing=False)
    predictor = SAM2ImagePredictor(model)
    size = image.shape[1::-1]
    results = []
    with torch.inference_mode():
        for side, count, batch in patches(points, size):
            canvas = np.full((side*count, side*count, 3), 128, dtype=np.uint8)
            for left, top, u, v, *_ in batch:
                canvas[v:v+side, u:u+side] = image[top:top+side, left:left+side]
            predictor.set_image(cv2.cvtColor(canvas, cv2.COLOR_BGR2RGB))
            for left, top, u, v, x, y, radius in batch:
                coords = np.float32([[u+x-left, v+y-top]])
                masks, scores, _ = predictor.predict(point_coords=coords, point_labels=np.int32([1]),
                                                     multimask_output=True)
                for mask, score in zip(masks, scores):
                    if score < .67:
                        continue
                    tile = mask[v:v+side, u:u+side]
                    _, components = cv2.connectedComponents(tile.astype(np.uint8))
                    label = components[y-top, x-left]
                    if not label:
                        continue
                    polygon = outline(components == label, (left, top), size, coverage)
                    if polygon:
                        results.append(dict(polygon=polygon, score=float(score), point=[x, y], radius=radius))
            print('Decoded', len(batch), 'prompts;', len(results), 'masks so far', flush=True)
    return results


def scan(folder, merged, checkpoint, output):
    cv2.setNumThreads(1)
    data = json.loads(merged.read_text())
    expected = dict(image=digest(folder/'wall_registered.jpg'), reference=digest(folder/'reference.jpg'),
                    coverage=digest(folder/'coverage.png'), model=digest(checkpoint))
    if data['metadata'] != expected or data['publishable'] is not False:
        raise ValueError('Merge and scan inputs differ')
    image = cv2.imread(str(folder/'wall_registered.jpg'))
    reference = cv2.imread(str(folder/'reference.jpg'))
    coverage = cv2.imread(str(folder/'coverage.png'), 0)
    points = seeds(image, reference, coverage, data['runs']['automatic'])
    print(len(points), 'residual prompts', flush=True)
    masks = predict(image, coverage, points, checkpoint) if points else []
    write(output, dict(metadata=expected, publishable=False, mergedSha256=digest(merged),
                       candidates=masks, points=points))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ('folder', 'merged', 'checkpoint', 'output'):
        parser.add_argument(arg, type=Path)
    args = parser.parse_args()
    if args.output.exists():
        parser.error('Choose a new output file')
    scan(**vars(args))
