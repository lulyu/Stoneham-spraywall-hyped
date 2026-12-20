# Change-guided preannotation

This page isolates the change and edge scans. For new photo sets, use
[automatic preannotation](automatic-wall-update.md), which also scans residual
regions before preparing a review bundle.

The v10 to v11 pair
is a development set. Its reviewed polygons informed the choice of thresholds,
and reviewers had access to the earlier proposals. Recheck performance on each new wall.

## Prepare a new review

Start from the unreviewed candidate_review bundle with explicit reference image
and hold files. Set D to that bundle, M to the SAM2 checkpoint, O to an empty
working directory and MANIFEST to the original candidate manifest. Run both
change_scan commands shown below. Then run

```sh
python -m tools.wall_rescan.merge_change_scan "$D" "$O/changes.json" "$O/edges.json" "$O/runs.json" --review-output "$O/merged.json"
python -m tools.wall_rescan.candidate_review --manifest "$MANIFEST" --proposals "$O/merged.json" --old-holds "$D/reference-holds.json" --reference "$D/reference.jpg" --output "$O/review"
```

Open the fresh review directory. The hybrid output includes prior supplemental
prompts if supplied, otherwise it matches the automatic run. Identity warnings
exclude risky inherited IDs from bulk confirmation. Inspect deferred.hybrid in
runs.json separately for overlooked objects. The evaluator is only for archives.

## Replay

Use the SAM2.1 Small environment in the [runbook](wall-update-runbook.md).
From the repository root, use a fresh output directory outside the archive.

```sh
D=reviews/2026-12-v11-reviewed
M=/path/to/sam2.1_hiera_small.pt
O=$(mktemp -d)
python -m tools.wall_rescan.change_scan "$D" "$M" "$O/changes.json"
python -m tools.wall_rescan.change_scan "$D" "$M" "$O/edges.json" --edges
python -m tools.wall_rescan.merge_change_scan "$D" "$O/changes.json" "$O/edges.json" "$O/runs.json"
python -m tools.wall_rescan.evaluate_change_scan "$D" "$O/runs.json"
```

The scanner uses the registered photo, reference photo and coverage mask.
It takes no manual prompts. The merger reuses the archived SAM2 proposals
to hold the inherited stage constant. It checks image, coverage, old hold
and checkpoint hashes. Only the evaluator reads reviewed geometry.
The intermediate JSON is for experiments only. It is neither a review
checkpoint nor a replacement for the existing review bundle.

## Method

- Smooth both frames at quarter resolution. Sample well-separated interior
  peaks of color and brightness changes, including changes inside old holds.
  Use SAM2 Automatic Mask Generator with these explicit point grids on
  overlapping crops up to 1200 px wide, without old bounding boxes.
- Scan both side strips for narrow colored objects using crops up to
  544 × 576 px. Only new-photo pixels may supply points. Reject clipped masks
  and outlines with less than 99% new-photo coverage.
- Merge by IoU, not containment alone. Independent evidence for a smaller
  grip can preserve it inside a larger outline. Put weak, unsupported
  inherited masks with changed appearance in a separate deferred list.
  Keep the original associations there for review. No IDs are created,
  retired or transferred automatically.
- Prioritize old IDs with a missing or ambiguous match, old-mask IoU below
  0.7 or median interior change of at least 40 on an 8-bit channel.
  This only sets a review priority. All old IDs remain pending.
- Thresholds and crop sizes assume the Stoneham 7292 × 5514 frame. Lighting,
  camera position and wall color can affect both detection and triage.

## Evaluation

Use maximum-cardinality one-to-one polygon matches at each IoU threshold.
A duplicate counts as an extra proposal. A match does not validate physical
identity. An unmatched suggestion can be a real hold missing from the
reference. F1 is twice the number of matches divided by the sum of proposal
and reviewed counts. Deferred masks do not count as primary suggestions.

### Historical v10 to v11 results

This experiment used the original 885-hold review. Use the
[current benchmark](benchmark-wall-updates.md) for the corrected 936-hold map.

The 885 reviewed holds include 741 retained and 144 fresh IDs. The change pass
used 951 prompts in 64 crops. The additional edge pass used 122 in 16 crops.
Both runs used the same SAM2.1 Small checkpoint as the baseline.

| Run | Proposals | Matches at .50 | Fresh at .50 | Misses | Extras | F1 at .50 | Matches at .75 | Matches at .90 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Archived inherited only | 816 | 773 | 34 | 112 | 43 | .9089 | 764 | 747 |
| Previous with supplemental prompts | 932 | 845 | 106 | 40 | 87 | .9301 | 839 | 822 |
| Inherited + change scan and filtering | 915 | 861 | 123 | 24 | 54 | .9567 | 852 | 831 |
| Automatic including edge pass | 920 | 866 | 128 | 19 | 54 | .9596 | 856 | 832 |
| Hybrid including prior supplemental prompts | 936 | 873 | 135 | 12 | 63 | .9588 | 866 | 845 |

Automatic recovered 30 matches and lost nine compared with the previous
drafts at .50. One fewer retained hold matched. Its 82 deferred suggestions
still need inspection. The edge pass improved recall at .50 but reduced F1
at .90 from .9233 to .9219. Treat very thin silhouettes as uncertain.
Identity triage flagged 188 old IDs, including all 121 ultimately retired
and 67 retained. This result is in-sample.

Of 41 earlier supplemental proposals with no reviewed overlap reaching .50,
35 also have an unmatched automatic suggestion at IoU .75 or higher. Inspect
these as possible omissions before treating them as false detections.
