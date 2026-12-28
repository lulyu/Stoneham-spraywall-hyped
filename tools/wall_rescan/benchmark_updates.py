"""Benchmark unreviewed update masks against a frozen, published wall map."""
import argparse
from hashlib import sha256
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

SIZE = (7292, 5514)
THRESHOLDS = (.5, .75, .9)
HISTORY = (
    ('2026-11-v7', '2026-11-v8', '2026-11-v8-reviewed/baseline'),
    ('2026-11-v8', '2026-11-v9', '2026-11-v9-assistant-reviewed/baseline'),
    ('2026-11-v9', '2026-11-v10', '2026-11-v10-assistant-reviewed/baseline'),
    ('2026-11-v10', '2026-12-v11', '2026-12-v11-reviewed'),
)


def raster(hold, size):
    """Use the original wall pixel grid and clip the final inclusive endpoint."""
    xy = np.asarray(hold['polygon'], dtype=float)
    if (xy.ndim != 2 or xy.shape[1] != 2 or len(xy) < 3
            or not np.isfinite(xy).all() or xy.min() < 0 or xy.max() > 1):
        raise ValueError('Expected a normalized polygon with at least three vertices')
    vertices = np.rint(xy * size).astype(np.int32)
    x, y, w, h = cv2.boundingRect(vertices)
    if not cv2.contourArea(vertices) or x >= size[0] or y >= size[1]:
        raise ValueError('Empty wall polygon')
    r, b = min(x+w, size[0]), min(y+h, size[1])
    mask = np.zeros((b-y, r-x), dtype=np.uint8)
    cv2.fillPoly(mask, [vertices - np.int32([x, y])], 1)
    return (x, y, r, b), mask, cv2.countNonZero(mask)


def iou_matrix(truth, proposals, size=SIZE):
    candidates = [raster(item, size) for item in proposals]
    left, top, right, bottom = np.array([c[0] for c in candidates]).reshape(-1, 4).T
    scores = np.zeros((len(truth), len(proposals)))
    for i, item in enumerate(truth):
        (x, y, r, b), mask, area = raster(item, size)
        for j in np.flatnonzero((left < r) & (top < b) & (right > x) & (bottom > y)):
            (u, v, s, t), other, other_area = candidates[j]
            l, a, h, k = max(x, u), max(y, v), min(r, s), min(b, t)
            overlap = cv2.countNonZero(mask[a-y:k-y, l-x:h-x] & other[a-v:k-v, l-u:h-u])
            scores[i, j] = overlap / (area + other_area - overlap)
    return scores


def assignment(weights):
    """Rectangular Hungarian assignment maximizing nonnegative weights, including ties."""
    n, m = weights.shape
    if n > m:
        return [(i, j) for j, i in assignment(weights.T)]
    # Row and column zero are sentinels for the start of an augmenting path.
    row_price, col_price = np.zeros(n+1), np.zeros(m+1)
    owner, parent = np.zeros(m+1, int), np.zeros(m+1, int)
    for i in range(1, n+1):
        owner[0], col = i, 0
        seen = np.zeros(m+1, bool)
        distance = np.full(m+1, np.inf)
        while owner[col]:
            seen[col] = True
            row = owner[col]
            cost = -weights[row-1] - row_price[row] - col_price[1:]
            improved = np.flatnonzero((cost < distance[1:]) & ~seen[1:]) + 1
            distance[improved] = cost[improved-1]
            parent[improved] = col
            distance[col] = np.inf
            delta = distance.min()
            tied = np.flatnonzero(distance == delta)
            free = tied[owner[tied] == 0]
            col = free[0] if len(free) else tied[0]
            row_price[owner[seen]] += delta
            col_price[seen] -= delta
            distance -= delta
        while col:
            owner[col] = owner[parent[col]]
            col = parent[col]
    return [(int(row)-1, j) for j, row in enumerate(owner[1:]) if row and weights[row-1, j] > 0]


def ratio(a, b):
    return round(float(a) / b, 6) if b else None


def score(truth, proposals, old_ids, size=SIZE):
    matrix = iou_matrix(truth, proposals, size)
    n, m = matrix.shape
    groups = ['retained' if h['id'] in old_ids else 'fresh' for h in truth]
    matched = np.zeros(n)
    for i, j in assignment(matrix):
        matched[i] = matrix[i, j]
    result = dict(truth=n, proposals=m, exactRasterMatches=int((matched == 1).sum()),
                  sumIoU=round(float(matched.sum()), 6),
                  normalizedIoU=ratio(matched.sum(), max(n, m)), thresholds={})
    for group in ('retained', 'fresh'):
        subset = matched[np.array(groups, dtype=str) == group]
        result[group] = dict(count=len(subset), meanIoU=ratio(subset.sum(), len(subset)))
    for threshold in THRESHOLDS:
        # One extra match always dominates any change in aggregate IoU.
        pairs = assignment(np.where(matrix >= threshold, min(n, m)+1+matrix, 0))
        count = len(pairs)
        metrics = dict(matched=count, extra=m-count, missed=n-count, precision=ratio(count, m),
                       recall=ratio(count, n), f1=ratio(2*count, n+m))
        for group in ('retained', 'fresh'):
            hits = sum(groups[i] == group for i, _ in pairs)
            metrics[group] = dict(matched=hits, recall=ratio(hits, result[group]['count']))
        result['thresholds'][str(threshold)] = metrics
    return result


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def map_bytes(path):
    # Recreate the exact standalone map hashed by the frozen inference fixture.
    if path.name == 'publication-geometry.json':
        holds = json.loads(path.read_text())['holds']
        return (json.dumps(holds, indent=2) + '\n').encode()
    return path.read_bytes()


def hold_map(path, version):
    items = json.loads(map_bytes(path))
    if (not isinstance(items, list)
            or any(not isinstance(item.get('id'), str) or not item['id'] for item in items)
            or len({item['id'] for item in items}) != len(items)):
        raise ValueError('Expected a published list with unique hold IDs')
    manifest = path.with_name('manifest.json')
    if path.name == 'holds.json' and manifest.is_file():
        data = json.loads(manifest.read_text())
        if data.get('wallVersionId') != version or data.get('holdCount') != len(items):
            raise ValueError(f'Mismatched published map for {version}')
    return items


def prediction(data, version, reference, previous_sha, image_sha):
    if isinstance(data, list):
        items = data
    elif isinstance(data, dict):
        if (data.get('publishable', False) is not False
                or data.get('datasetRole', 'unreviewed-model-proposals') != 'unreviewed-model-proposals'
                or 'history' in data):
            raise ValueError('Only pre-review proposals can be evaluated')
        items = data['proposals']
        meta = data.get('metadata', {})
        for key, expected in [('wallVersionId', version), ('referenceVersion', reference),
                              ('imageSize', list(SIZE)), ('acceptedHoldCount', 0)]:
            if any(key in obj and obj[key] != expected for obj in (data, meta)):
                raise ValueError(f'Proposal {key} mismatch')
        hashes = meta.get('hashes', {})
        for key, expected in [('oldHolds', previous_sha), ('image', image_sha)]:
            if expected and key in hashes and hashes[key] != expected:
                raise ValueError(f'Proposal {key} hash mismatch')
    else:
        raise ValueError('Expected a proposal list or proposal document')
    if not isinstance(items, list) or any(
            not isinstance(item, dict) or item.get('status', 'needs-review') != 'needs-review'
            or 'decisionTime' in item or 'reviewer' in item for item in items):
        raise ValueError('Expected unreviewed proposal list')
    return items


def benchmark(previous, truth, version, reference, predictions, image=None):
    if version == reference:
        raise ValueError('Expected two different wall versions')
    old_ids = {h['id'] for h in hold_map(previous, reference)}
    holds = hold_map(truth, version)
    if image:
        with Image.open(image) as frame:
            if frame.size != SIZE:
                raise ValueError('Wrong wall image dimensions')
    old_sha, truth_sha, image_sha = digest(previous), sha256(map_bytes(truth)).hexdigest(), digest(image) if image else None
    runs = {}
    for name, path in predictions:
        if not name or name in runs:
            raise ValueError('Expected unique prediction names')
        file_sha = digest(path)
        data = json.loads(path.read_text())
        if data and file_sha in (old_sha, truth_sha):
            raise ValueError('A published map cannot be scored as a prediction')
        items = prediction(data, version, reference, old_sha, image_sha)
        runs[name] = dict(sha256=file_sha, **score(holds, items, old_ids))
    return dict(version=version, referenceVersion=reference, previousSha256=old_sha,
                truthSha256=truth_sha, imageSha256=image_sha, runs=runs)


def benchmark_target(root, version):
    """Pin the image and labels used by the original v11 inference fixture."""
    if version == '2026-12-v11':
        return (root/'reviews/2026-12-v11-recheck/publication-geometry.json',
                root/'reviews/2026-12-v11-reviewed/wall_registered.jpg')
    return root/'src/data/walls'/version/'holds.json', root/'public/wall/versions'/version/'wall.jpg'


def historical(root):
    maps = root/'src/data/walls'
    results = []
    for ref, version, folder in HISTORY:
        truth, image = benchmark_target(root, version)
        predictions = [('archived', root/'reviews'/folder/'sam2-proposals.json')]
        results.append(benchmark(maps/ref/'holds.json', truth, version, ref, predictions, image))
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--history', type=Path, help='Repository root containing the four archived updates')
    parser.add_argument('--truth', type=Path)
    parser.add_argument('--previous', type=Path)
    parser.add_argument('--version')
    parser.add_argument('--reference-version')
    parser.add_argument('--prediction', metavar='NAME=FILE', action='append')
    parser.add_argument('--image', type=Path)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    cv2.setNumThreads(1)
    try:
        required = [args.previous, args.truth, args.version, args.reference_version, args.prediction]
        if args.history:
            if any(required) or args.image:
                parser.error('--history cannot be combined with single-update flags')
            report = historical(args.history)
        elif all(required):
            files = []
            for arg in args.prediction:
                name, path = arg.split('=', 1)
                files.append((name, Path(path)))
            report = benchmark(*required[:4], files, args.image)
        else:
            parser.error('Supply --history or all of --previous --truth --version --reference-version --prediction')
        text = json.dumps(report, indent=2, allow_nan=False)
        if args.output:
            with args.output.open('x') as stream:
                stream.write(text+'\n')
        else:
            print(text)
    except (KeyError, TypeError, ValueError, AttributeError, OSError) as error:
        parser.error(str(error))


if __name__ == '__main__':
    main()
