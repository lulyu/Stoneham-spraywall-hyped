# December 13 v11 human review archive

Status: human review complete, unpublished. Physical identity checks remain before publication.

The original `review-progress.json` is a byte-for-byte copy of Lu's uploaded `review-progress _8_.json` (SHA-256 `32c22a9e648df23ad09632c82a63e8361f68196a4a89f8a8fda012664f73370a`). It is bound to candidate image `3d175442ab8ff401a583f4c69cfca74576493379ac750335d77fc6a09ee82d5b` and session `142360be55e7a4f3d970cad0f04266a9d5dcebef2f7447b9b6da17c76d306bd6`.

All 1008 human history records replay against the exact 862-hold v10 baseline, across 989 revisions. There are zero pending entries and 885 active holds: 746 retained IDs, 139 fresh IDs and 116 retired v10 IDs. One additional draft was dismissed. Every active contour is normalized, has a unique ID and is fully covered by new photos. No pair has intersection-over-union above 0.85.

## Physical identity reconciliation

Two clear physical replacements retained old IDs in the human checkpoint: an elongated red hold became a yellow pocket, and a brown hold became a blue textured ring. `identity-reconciled-progress.json` appends two assistant-attributed atomic replacements, preserving all original human events and the original export bytes. `publication-geometry.json` contains the same 885 outlines with those two fresh IDs: 744 retained v10 IDs, 141 fresh IDs and 118 retired v10 IDs.

`identity-reconciliation.json` records the old/new ID links and four remaining orientation/identity checks. The paired `retained-suspects.jpg` provides the evidence. These four positions need verification before a route compatibility sweep: two purple holds, one green hold and one small orange hold. Appearance scores alone cannot settle physical identity or rotation. Do not publish or use this as the next accepted reference until the identity checks are resolved.

## Files and validation

`confirmed-geometry.json` reproduces the unaltered human decisions. `publication-geometry.json` is the derived ID-corrected candidate, still non-publishable. `geometry-qa.json`, `summary.json`, the baseline artifacts, exact image/masks, proposals and provenance preserve the evidence. Comparisons and overlays remain offline preview artifacts.

Run `node reviews/2026-12-v11-reviewed/validate.mjs` from the repository to verify evidence hashes and replay both checkpoints. The original raw photos and the private review-server access key are not included.

The production wall remains v10. No wall catalog, route record or deployment was changed by this archive. Publication and the all-route compatibility scan require the normal publication workflow.
