# Build a registered wall from new photos

Run this stage with the previous accepted wall frame, its active holds JSON,
and a private JSON array of absolute or relative photo paths. Relative paths
resolve beside the array file. Use 1–12 unobstructed, overlapping images of
the same update with full coverage of the climbing surface. Keep the order
fixed for reproducible seam selection. No labels for the new wall are needed.

Use the OpenCV, NumPy and Pillow environment described in the
[wall update workflow](wall-update-workflow.md). From the repository root,
set PHOTO_LIST to the path of the array, PREVIOUS to the previous wall ID,
NEXT to a fresh candidate ID and OUTPUT to a new private directory.

```sh
OPENBLAS_NUM_THREADS=1 python -m tools.wall_rescan.photo_candidate \
  --photos "$PHOTO_LIST" \
  --reference "public/wall/versions/$PREVIOUS/wall.jpg" \
  --old-holds "src/data/walls/$PREVIOUS/holds.json" \
  --reference-version "$PREVIOUS" --candidate-version "$NEXT" \
  --output "$OUTPUT"
```

Use the resulting manifest.json with sam2_refresh and candidate_review.
Pass the same reference files. Inspect preview.jpg and comparison.gif for
movement, foreground obstructions, clipping, seams and parallax. All hold
decisions remain pending.

## Quality and provenance

- The previous frame must be 7292 × 5514. For each EXIF-oriented photo,
  mutual SIFT matches feed a MAGSAC homography. An independent 20% descriptor
  partition checks consistency. Reject poorly supported or unsafe transforms
  using the shared registration and shape gates.
- Mask the old polygons and a six-pixel rim out of the local correction fit.
  Estimate residuals on the surrounding surface by normalized Gaussian
  smoothing. Cap the inverse sampling displacement at 12 native pixels and
  enable it only if median error improves without worse p95 on both a
  background validation subset and a mixed foreground/background subset. The descriptor holdout remains separate.
- Compare held_out_consistent_match_error to correctedConsistentHoldout in
  alignment.json on the same matches within 18 pixels of the global estimate.
  The all-match metrics include outliers. These measure feature consistency
  and can underrepresent weakly textured areas or protrusions.
- Select one photo at each pixel by graph cut and preserve the complete
  old silhouette with a margin when possible. Recheck native components
  after upsampling. Repair a split only when one real photo covers the
  entire region and its bare-wall margin. See repairedComponents and
  splitOldHoldIds in alignment.json. New shapes can still cross seams. The native render applies bounded RGB exposure compensation and
  cubic sampling. The source coordinates at each output pixel are obtained
  by adding the bilinearly interpolated displacement in fields.npz on a
  10-pixel grid, then applying the inverse homography.
- source-index.png uses one-based source numbers. Index zero marks copied
  reference pixels with zero coverage and uncertainty bit 16. Uncertainty bit
  1 identifies internal seams and bit 8 identifies inherited polygons split
  between photographs. Less than 95% new-photo coverage stops the build.
  Check uncovered areas even when this gate passes.

## Replaying the December update

The v10 to v11 replay used photo hashes with prefixes a42751e4, 97fc7b19
and 6f3468ad in that order. The approved v10 wall and hold files have
hash prefixes ab074cd9 and e9f23897. The replay used OpenCV 4.11.0, NumPy
2.5.4 and Pillow 13.0.0, with one OpenCV thread. Library versions and
hardware can affect feature matching, seam selection and JPEG bytes.

The first prototype can be replayed with `--legacy-registration`. It
selected local corrections using only background validation and skipped the
native component check. Its wall hash prefix was 0b48526e. The center
photo's median held-out residual increased from 4.68 to 4.98 pixels.
This motivated testing the additional validation criterion. The December
update is therefore a development case.

| Source | Consistent matches / held out | Global median / p95 px | Default median / p95 px |
| --- | ---: | ---: | ---: |
| Right | 476 / 512 | 4.42 / 13.70 | 3.74 / 12.35 |
| Center | 232 / 318 | 4.68 / 15.69 | 4.68 / 15.69 |
| Left | 492 / 535 | 3.42 / 7.96 | 2.35 / 7.01 |

The default candidate (wall hash prefix 75d36990) observed 98.1971% of the
frame. Native repair assigned six connected regions to single sources.
The count of previous polygons crossing between photographs fell from
7 of 862 in the prototype to 0 of 862. This criterion cannot detect cuts
through unlabelled new objects or hold edges outside previous polygons.
Relative to the prototype, 1.41% of source indices changed, JPEG mean
absolute channel difference was 0.798 on a 0–255 scale and 1.25% of pixels
differed by more than 20 in at least one channel.
