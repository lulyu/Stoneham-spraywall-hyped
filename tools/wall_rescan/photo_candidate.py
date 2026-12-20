"""Register an update photo set to the previous Stoneham wall and build a candidate."""
import argparse
import hashlib
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from .compose import guard_regions
from .geometry import check_shape, fit_registration, project, summary
from .run import ROOT, digest, load_image, matches, write_json

SIZE = (7292, 5514)
WORK = (1823, 1379)
STEP = 10


def local_field(points, offsets, size):
    """Regularized, bounded inverse-sampling correction from wall-plane features."""
    shape = (size[1] // STEP + 2, size[0] // STEP + 2)
    grid = np.zeros((*shape, 3), np.float32)
    x, y = np.rint(points / STEP).astype(int).T
    np.add.at(grid, (y, x), np.column_stack((offsets, np.ones(len(points)))))
    smooth = cv2.GaussianBlur(grid, (0, 0), 15, borderType=cv2.BORDER_CONSTANT)
    # Taper to zero outside regions supported by at least one nearby observation.
    field = smooth[:, :, :2] / np.maximum(smooth[:, :, 2:], .0006)
    field *= 12 / np.maximum(12, np.linalg.norm(field, axis=2, keepdims=True))
    return field


def register(photo, ref, cache, background, legacy_registration=False):
    src, dst, _ = matches(photo, ref, 2600, 30000, 0, cache, 'flann')
    matrix, inliers, held, errors, metrics, failures = fit_registration(src, dst, photo.size, 18)
    metrics['shape'], shape_failures = check_shape(matrix, photo.size)
    if failures or shape_failures:
        raise ValueError(f'Unsafe registration: {failures + shape_failures}')
    x, y = np.rint(dst).astype(int).T
    fixed = background[y.clip(0, ref.height-1), x.clip(0, ref.width-1)] > 0
    # Keep a separate validation partition for choosing whether to apply the
    # local correction. Never use global holdout correspondences to select it.
    # Fit only on the wall, but require validation on the entire scene too.
    # A parallax correction beneficial on the wall can hurt raised holds.
    rng = np.random.default_rng(0)
    indices = rng.permutation(np.flatnonzero(fixed & inliers))
    train, background_validation = np.split(indices, [len(indices)*4//5])
    foreground = np.flatnonzero(~fixed & inliers)
    validation = np.concatenate((background_validation, rng.permutation(foreground)[:len(foreground)//5]))
    residuals = project(src, matrix) - dst
    field = local_field(dst[train], residuals[train], ref.size)

    def corrected(which):
        grid = (dst[which].reshape(-1, 1, 2) / STEP).astype(np.float32)
        offsets = cv2.remap(field, grid, None, cv2.INTER_LINEAR).reshape(-1, 2)
        return np.linalg.norm(residuals[which] - offsets, axis=1)

    def improves(which):
        if len(which) < 12:
            return False
        before, after = errors[which], corrected(which)
        return np.median(after) < np.median(before) and np.percentile(after, 95) <= np.percentile(before, 95)

    enabled = improves(background_validation) and (legacy_registration or improves(validation))
    if not enabled:
        field.fill(0)
    metrics.update(localCorrection=bool(enabled), backgroundInliers=len(indices),
                   correctedConsistentHoldout=summary(corrected(held & (errors <= 18))),
                   correctedAllHoldout=summary(corrected(held)))
    return matrix, field, metrics


def sample(rgb, matrix, field, size, y, rows, output_size):
    """Sample native photo pixels in bounded strips for previews and final rendering."""
    yy, xx = np.mgrid[y:y+rows, :output_size[0]].astype(np.float32)
    points = (np.stack([xx, yy], axis=2) + .5) * (np.float32(size) / np.float32(output_size)) - .5
    delta = cv2.remap(field, points / STEP, None, cv2.INTER_LINEAR)
    coords = cv2.perspectiveTransform(points + delta, np.linalg.inv(matrix))
    valid = ((coords >= 2) & (coords <= np.array(rgb.shape[1::-1])-3)).all(axis=2)
    pixels = cv2.remap(rgb, coords, None, cv2.INTER_CUBIC)
    return pixels, valid.astype(np.uint8)*255


def choose_sources(views, masks, holds):
    """Find seams between photographs, then keep each inherited silhouette coherent."""
    labels = np.zeros_like(masks[0])
    if len(views) == 1:
        labels[masks[0] > 0] = 1
        return labels
    seams = cv2.detail_GraphCutSeamFinder('COST_COLOR_GRAD').find(
        [v.astype(np.float32) for v in views], [(0, 0)] * len(views), [cv2.UMat(m) for m in masks])
    for i, (mask, seam) in enumerate(zip(masks, seams), 1):
        labels[(mask > 0) & (seam.get() > 0)] = i
    for i, mask in enumerate(masks, 1):
        labels[(mask > 0) & (labels == 0)] = i

    # Set one owner per component, preserving the graph cut's majority choice
    # whenever that photograph has complete coverage of the expanded region.
    count, groups, stats = guard_regions(holds, labels.shape[::-1], 4)
    for group in range(1, count):
        x, y, w, h, _ = stats[group]
        region = np.s_[y:y+h, x:x+w]
        pixels = groups[region] == group
        votes = np.bincount(labels[region][pixels], minlength=len(masks)+1)
        for i in np.argsort(-votes[1:]) + 1:
            if np.all(masks[i-1][region][pixels]):
                labels[region][pixels] = i
                break
    return labels


def uncertainty(index, holds, split_ids=None):
    flags = np.zeros_like(index)
    kernel = np.ones((5, 5), np.uint8)
    lo = cv2.erode(index, kernel)
    flags[(cv2.dilate(index, kernel) != lo) & (lo > 0)] = 1
    flags[index == 0] = 16
    for hold in holds:
        pts = np.rint(np.array(hold['polygon'])*index.shape[1::-1]).astype(np.int32)
        x, y, w, h = cv2.boundingRect(pts)
        roi = np.s_[y:y+h, x:x+w]
        inside = cv2.fillPoly(np.zeros_like(index[roi]), [pts-np.int32([x, y])], 1) > 0
        if np.count_nonzero(np.unique(index[roi][inside])) > 1:
            flags[roi][inside] |= 8
            if split_ids is not None:
                split_ids.append(hold['id'])
    return flags


def repair_seams(index, holds, warps, records):
    """Restore native connected hold components when downsampling merged neighbors."""
    count, groups, stats = guard_regions(holds, index.shape[::-1], 0)
    repaired = 0
    margin = 12
    for group in range(1, count):
        x, y, w, h, _ = stats[group]
        left, top = max(0, x-margin), max(0, y-margin)
        roi = np.s_[top:y+h+margin, left:x+w+margin]
        core = groups[roi] == group
        votes = np.bincount(index[roi][core], minlength=len(warps)+1)
        if np.count_nonzero(votes[1:]) < 2:
            continue
        # Buffer only into bare wall. Never overwrite a neighboring silhouette.
        distance = cv2.distanceTransform((~core).astype(np.uint8), cv2.DIST_L2, 5)
        region = (core | ((groups[roi] == 0) & (distance <= margin))) & (index[roi] > 0)
        yy, xx = np.where(region)
        coords = np.column_stack((xx+left, yy+top)).astype(np.float32)
        # OpenCV remap limits each output side to 32766 pixels. Pad into rows.
        grid = np.pad(coords, ((0, -len(coords) % 1024), (0, 0))).reshape(-1, 1024, 2)
        for i in np.argsort(-votes[1:]) + 1:
            matrix, field, _ = warps[i-1]
            delta = cv2.remap(field, grid/STEP, None, cv2.INTER_LINEAR)
            mapped = cv2.perspectiveTransform(grid+delta, np.linalg.inv(matrix)).reshape(-1, 2)[:len(coords)]
            size = np.array(records[i-1]['photo']['prepared_size'])
            if np.all((mapped >= 2) & (mapped <= size-3)):
                index[roi][region] = i
                repaired += 1
                break
    return repaired


def compose(paths, reference, holds, output, legacy_registration):
    background = np.ones(reference.size[::-1], np.uint8)
    for hold in holds:
        cv2.fillPoly(background, [np.rint(np.array(hold['polygon'])*reference.size).astype(np.int32)], 0)
    background = cv2.erode(background, np.ones((13, 13), np.uint8))
    ref_small = np.asarray(reference.resize(WORK))
    static = cv2.resize(background, WORK, interpolation=cv2.INTER_NEAREST) > 0
    views, masks, records, warps = [], [], [], []
    cache = {}
    for i, path in enumerate(paths, 1):
        photo, info = load_image(path)
        matrix, field, metrics = register(photo, reference, cache, background, legacy_registration)
        view, mask = sample(np.asarray(photo), matrix, field, SIZE, 0, WORK[1], WORK)
        # Estimate illumination only from similar stationary surface pixels.
        near = static & (mask > 0) & (cv2.absdiff(view, ref_small).max(axis=2) < 40)
        gains = np.ones(3, np.float32)
        if np.count_nonzero(near) >= 1000:
            gains = np.median((ref_small[near]+8.) / (view[near]+8.), axis=0).clip(.85, 1.18).astype(np.float32)
        views.append(np.rint(view*gains).clip(0, 255).astype(np.uint8))
        masks.append(mask)
        warps.append((matrix, field, gains))
        records.append(dict(sourceIndex=i, sha256=digest(path), photo=info, matrix=matrix.tolist(),
                            gains=gains.tolist(), metrics=metrics))
        print('Source', i, metrics['correctedConsistentHoldout'], flush=True)
    labels = choose_sources(views, masks, holds)
    index = cv2.resize(labels, SIZE, interpolation=cv2.INTER_NEAREST)
    repaired = 0 if legacy_registration else repair_seams(index, holds, warps, records)
    canvas = np.array(reference)
    for i, (path, warp) in enumerate(zip(paths, warps), 1):
        if digest(path) != records[i-1]['sha256']:
            raise ValueError('Photo changed during registration')
        matrix, field, gains = warp
        rgb = np.asarray(load_image(path)[0])
        for y in range(0, reference.height, 256):
            strip = index[y:y+256]
            if not np.any(strip == i):
                continue
            pixels, valid = sample(rgb, matrix, field, SIZE, y, len(strip), SIZE)
            strip[(strip == i) & (valid == 0)] = 0
            selected = strip == i
            canvas[y:y+256][selected] = np.rint(pixels[selected]*gains).clip(0, 255).astype(np.uint8)
    fraction = np.count_nonzero(index)/index.size
    if fraction < .95:
        raise ValueError(f'Only {fraction:.2%} of wall observed. Supply more overlapping photos.')
    np.savez_compressed(output/'fields.npz', **{f'source_{i}': w[1] for i, w in enumerate(warps, 1)})
    split_ids = []
    flags = uncertainty(index, holds, split_ids)
    alignment = dict(coverage=fraction, sources=records, fieldStep=STEP)
    if not legacy_registration:
        alignment.update(repairedComponents=repaired, splitOldHoldIds=split_ids, legacyRegistration=False)
    alignment['fieldHash'] = digest(output/'fields.npz')
    write_json(output/'alignment.json', alignment)
    Image.fromarray(index).save(output/'source-index.png')
    Image.fromarray(flags).save(output/'uncertainty.png')
    Image.fromarray((index > 0).astype(np.uint8)*255).save(output/'coverage.png')
    wall = Image.fromarray(canvas)
    wall.save(output/'wall.jpg', quality=95, subsampling=0)
    preview = wall.resize(WORK, Image.Resampling.LANCZOS)
    preview.save(output/'preview.jpg', quality=94)
    ref_preview = Image.fromarray(ref_small)
    palette = preview.quantize(256)
    ref_preview.quantize(palette=palette).save(output/'comparison.gif', save_all=True, append_images=[palette],
                                               duration=900, loop=0)
    return records, fraction


def build(photos, reference, old_holds, reference_version, candidate_version, output, legacy_registration=False):
    cv2.setNumThreads(1)
    cv2.ocl.setUseOpenCL(False)
    paths = json.loads(photos.read_text())
    if not isinstance(paths, list) or not 1 <= len(paths) <= 12 or not all(isinstance(p, str) for p in paths):
        raise ValueError('Provide a JSON array of 1 to 12 photo paths')
    if not reference_version or not candidate_version or reference_version == candidate_version:
        raise ValueError('Use distinct nonempty version IDs')
    paths = [(photos.parent/p).resolve() for p in paths]
    hold_hash, ref_hash = digest(old_holds), digest(reference)
    holds = json.loads(old_holds.read_text())
    ref = load_image(reference)[0]
    if ref.size != SIZE or not holds:
        raise ValueError('The previous Stoneham wall must have holds and measure 7292 x 5514')
    protected = ('public', 'src', 'backend', 'tools', 'infra', '.git')
    if any(output.resolve().is_relative_to((ROOT / name).resolve()) for name in protected):
        raise ValueError('Use an offline output directory outside production and source paths')
    if output.exists() and any(output.iterdir()):
        raise ValueError('Choose an empty output folder')
    output.mkdir(parents=True, exist_ok=True)
    records, fraction = compose(paths, ref, holds, output, legacy_registration)
    session = dict(scanId=candidate_version+'-photos', gymId='stoneham-crg', wallId='spray-wall-1',
                   referenceVersion=reference_version, candidateVersion=candidate_version,
                   referenceImageSha256=ref_hash, referenceHoldsSha256=hold_hash,
                   registeredImageSha256=digest(output/'wall.jpg'),
                   coordinateFrame=dict(size=list(SIZE), orientation='Previous accepted frame, EXIF-prepared photos'),
                   sourceContents=[dict(id=str(r['sourceIndex']), imageSha256=r['sha256']) for r in records],
                   compositionManifestSha256=digest(output/'alignment.json'))
    session['sessionId'] = hashlib.sha256(json.dumps(session, sort_keys=True).encode()).hexdigest()
    manifest = dict(format='stoneham-wall-candidate-v1', wallId=session['wallId'], wallVersionId=candidate_version,
                    referenceVersion=reference_version, status='candidate-needs-review', publishable=False,
                    imageSize=list(SIZE), sourceSession=session, referenceImageSha256=ref_hash,
                    referenceHoldsSha256=hold_hash, referenceFilledFraction=1-fraction,
                    qaFailures=['identity-review-pending', 'boundary-review-pending', 'new-hold-search-pending'])
    for key, name in [('image', 'wall.jpg'), ('coverage', 'coverage.png'), ('uncertainty', 'uncertainty.png'),
                      ('sourceIndex', 'source-index.png')]:
        manifest[key], manifest[key+'Sha256'] = name, digest(output/name)
    write_json(output/'manifest.json', manifest)
    return manifest


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('photos', 'reference', 'old-holds', 'output'):
        parser.add_argument('--'+name, type=Path, required=True)
    for name in ('reference-version', 'candidate-version'):
        parser.add_argument('--'+name, required=True)
    parser.add_argument('--legacy-registration', action='store_true',
                        help='Replay background-only validation without native component repairs')
    args = parser.parse_args()
    result = build(**vars(args))
    print('New photo coverage', 1-result['referenceFilledFraction'])
