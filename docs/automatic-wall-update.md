# Automatic preannotation for an existing wall

Run from the repository root in the pinned SAM2.1 Small environment described
in the [runbook](wall-update-runbook.md). The command takes the prior accepted
image and hold map, a new candidate ID, and a private JSON array of overlapping
photo paths. Relative photo paths resolve beside the array. Keep their order
fixed. Use a fresh output folder outside the source tree.

```sh
PREVIOUS=2026-11-v10
NEXT=2026-12-v11
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
python -m tools.wall_rescan.update_wall \
  --photos "$PHOTO_LIST" --reference-version "$PREVIOUS" --candidate-version "$NEXT" \
  --reference "public/wall/versions/$PREVIOUS/wall.jpg" \
  --old-holds "src/data/walls/$PREVIOUS/holds.json" \
  --checkpoint "$SAM2_CHECKPOINT" --threads 1 --output "$OUTPUT"
```

The example IDs replay the December update. For a new update use the current
published version and its actual image path from the manifest. The older v7
image uses a different directory name.

1. Inspect photo/preview.jpg, photo/comparison.gif and photo/alignment.json.
   See [registration and seam repair](photo-candidate.md) for QA gates.
2. The inherited pass prompts every previous hold with 20% contraction.
   Only the connected-component analysis window is cropped. The original
   tile grid, foreground and boundary checks are preserved.
3. The [change and edge scans](wall-preannotation-experiment.md) run without
   manual prompts. merged.json retains the previous automatic baseline.
4. The residual pass masks known proposals and a ten-pixel rim. It targets
   uncovered color and luminance changes. Independent 320 or 544 pixel
   patches share an encoder pass. Each result is clipped to its own tile,
   checked for prompt connectivity, tile contact, observed coverage and
   boundary contrast, then reconciled with nearby masks. A weak inherited
   proposal can return when scale, overlap and appearance support it.
5. The review folder is a new candidate_review bundle. Open it in the
   annotator. Inspect the deferred array in optimized.json for likely
   fragments, alternatives and low-confidence detections. It is excluded
   from primary scores. Summary and proposal files never approve a hold.
   Complete the [usual manual review and export](wall-update-workflow.md)
   before considering any publication.

## Reproduce the scoring

The checked-in compressed fixture contains intermediate geometry and model
evidence only. It needs the repository maps and images, not the private
photos or the SAM2 checkpoint. The following commands use the ordinary
wall-rescan Python requirements.

```sh
python -m tools.wall_rescan.replay_updates --output replay.json
python -m tools.wall_rescan.benchmark_updates --history . --output archives.json
python -m unittest discover -s tests/wall_rescan -v
```

The replay reruns filtering and matching on frozen inference. It does not time
or retest the encoder. v8 and v9 isolate the residual pass on archived
20%-inset inherited predictions. v10 and v11 start after automated change and
edge detection. No manual supplemental proposals are included. v11 uses the
936-hold correction. Each row compares the same image and starting proposal set.

| Target | Baseline | Normalized IoU before → after | Matches at .50 | Matches at .90 | Extras at .50 |
| --- | --- | --- | --- | --- | --- |
| v8 | Inherited | .975304 → .987507 | 784 → 795 | 772 → 781 | 3 → 3 |
| v9 | Inherited | .930506 → .987247 | 794 → 848 | 790 → 820 | 0 → 2 |
| v10 | Change and edge | .982074 → .986403 | 851 → 855 | 836 → 839 | 2 → 2 |
| v11 | Change and edge | .960493 → .974710 | 912 → 926 | 876 → 888 | 8 → 8 |

The [native-grid benchmark](benchmark-wall-updates.md) maximizes total one-to-one
IoU and divides by the larger of prediction and truth counts. Separate
maximum-cardinality matchings give precision and recall at each threshold.
The old maps supply identities for retained versus fresh breakdowns only.
Historical reviews reuse accepted proposals, inflating same-image performance.

## Three-photo v10 → v11 replay

The fresh photo candidate used the hashes and order in the [photo report](photo-candidate.md).
The individual stages ran with a single inherited decoder thread on CPU.
The full replay used the repaired mosaic. Its 892 change seeds, 32 edge masks,
and 73 residual seeds were generated without the next accepted map. Compare
to the published v11 truth in the common v10 frame.

| Stage | Proposals | Normalized IoU | Matches at .50 / .75 / .90 | Extras at .50 |
| --- | ---: | ---: | ---: | ---: |
| Inherited | 809 | .760316 | 765 / 737 / 574 | 44 |
| Change and edge | 911 | .881193 | 893 / 860 / 669 | 18 |
| Residual refinement | 929 | .896044 | 908 / 875 / 680 | 21 |

Score the final output after inference completes.

```sh
python -m tools.wall_rescan.benchmark_updates \
  --previous "src/data/walls/$PREVIOUS/holds.json" --truth "src/data/walls/$NEXT/holds.json" \
  --reference-version "$PREVIOUS" --version "$NEXT" --image "$OUTPUT/photo/wall.jpg" \
  --prediction inherited="$OUTPUT/inherited/sam2-refresh.json" \
  --prediction optimized="$OUTPUT/review/sam2-proposals.json"
```

Of 936 targets, 28 fell below .50. Source selection and parallax move
protrusions relative to the manually composed image, especially around
macros. A low match can reflect either a shifted view or a segmentation
error. Thin side grips, nested grips, and new shapes crossing seams need
visual review. Shared encoder context may also affect the smallest masks.
The December update informed development. A future wall with independently
drawn contours is needed for a prospective estimate.
