# Independent wall update benchmark

Use the Python environment from `tools/wall_rescan/requirements.txt`.
This scorer reads frozen unreviewed proposals, the previous published map
and the next published map. It requires no model, network or production access.

## Replay the four archived reviews

From the repository root run

```sh
python -m unittest discover -s tests/wall_rescan -p test_benchmark_updates.py
python -m tools.wall_rescan.benchmark_updates --history .
```

The archived runs below use the pre-review bundle for each version, including
manual supplemental prompts where present. The evaluator checks the image and
previous map hashes recorded with the proposals. For v11 the target is the
[frozen revision 2 map](../reviews/2026-12-v11-recheck/publication-geometry.json)
with 936 holds and its original image. Revision 3 changes the image and is
excluded from this historical comparison. The separate
59-proposal recheck only covers a subset and is excluded from the baseline.

| Update | Truth | Proposals | Exact raster matches | Normalized IoU | Matches at .50 / .75 / .90 | Fresh recall at .50 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| v7 → v8 | 801 | 792 | 764 | .980912 | 789 / 783 / 775 | 10/14 |
| v8 → v9 | 852 | 852 | 839 | .995248 | 850 / 843 / 839 | 50/51 |
| v9 → v10 | 862 | 875 | 839 | .976235 | 857 / 854 / 845 | 37/42 |
| v10 → v11 | 936 | 932 | 772 | .939697 | 886 / 880 / 863 | 147/195 |

Reviewers could accept draft contours unchanged. This explains the unusually
high proportion of pixel-identical masks and favors historical proposals.
Use the table as a regression reference. Compare fully automatic methods
under identical input conditions and reserve a future update for prospective
validation. Evaluate stitching separately when using published images.

## Compare predictions on one frame

```sh
python -m tools.wall_rescan.benchmark_updates \
  --reference-version 2026-11-v9 --version 2026-11-v10 \
  --previous src/data/walls/2026-11-v9/holds.json \
  --truth src/data/walls/2026-11-v10/holds.json \
  --image public/wall/versions/2026-11-v10/wall.jpg \
  --prediction inherited=reviews/2026-11-v10-assistant-reviewed/inference/sam2-inherited/sam2-refresh.json \
  --prediction archived=reviews/2026-11-v10-assistant-reviewed/baseline/sam2-proposals.json
```

Repeat `--prediction name=path` for each algorithm. The input may be a list
of objects with normalized `polygon` coordinates or a document with a
`proposals` list. Use `--output path.json` to save a new report including
input digests. A bare list lacks provenance. The scorer checks status,
versions, image dimensions and hashes where supplied and rejects byte-identical
published map inputs. The caller remains responsible for freezing predictions
before exposing the target annotations. When scoring an independently stitched
image, pass its actual file via `--image` and ensure it shares the published
coordinate frame. Each invocation expects one image across all predictions.

## Metrics

- Rasterize each polygon with OpenCV on the 7292 × 5514 grid, rounding each
  normalized vertex times the frame size and clipping to the image. Compute
  exact intersection and union pixel counts in the overlapping bounding boxes.
- Maximize the sum of IoUs across a one-to-one assignment. Divide by the larger
  of truth and proposal counts for `normalizedIoU`. Missing masks contribute
  zero. Duplicate predictions cannot claim the same hold twice.
- For .50, .75 and .90 independently, maximize the number of qualifying pairs
  and use the sum of IoUs to break ties. Report matched, extra and missed
  counts, precision, recall and F1. An undefined ratio is JSON null.
- Retained and fresh groups use each truth ID's membership in the previous map.
  Group mean IoU includes unmatched truth as zero. Group recall uses the same
  global matching as overall recall. Geometry alone cannot verify identity.
