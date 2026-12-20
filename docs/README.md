# Hyped documentation

For a new wall, start with the [update checklist](wall-update-workflow.md).
The [wall catalog](../src/wallVersions.ts) identifies the active version.
Use [review records](../reviews/) for evidence about a particular release.

## Current operating guides

| Task | Start here |
| --- | --- |
| Prepare a draft from photos | [Automatic wall update](automatic-wall-update.md) |
| Install SAM2, run the review server or recover a failed stage | [Runbook](wall-update-runbook.md) · [CPU setup](wall-update-runbook.md#21-required-environment) |
| Inspect registration and seams | [Photo candidate](photo-candidate.md) |
| Inspect individual detection stages | [Change and edge scans](wall-preannotation-experiment.md) · [Residual scan](automatic-wall-update.md) |
| Measure detection and polygon overlap | [Benchmark and replay](benchmark-wall-updates.md) |
| Correct outlines and export decisions | [Review editor](unified-wall-review.md) · [Checkpoint recovery](design/review-storage.md) |
| Release an approved wall and check route compatibility | [Publication and Upgrade](wall-publication.md) |
| Configure hosting | [Custom domain](custom-domain.md) · [Backend deployment](../infra/cloudformation/README.md) |

The runbook uses v9 as a worked example. For a new update use the automatic
command with the current reference, then review and export before publication.

## Current design

- **Accounts** · [Authentication and permissions](design/auth.md) · [Admin activity](design/admin-users.md) · [Community guardrails](design/community-guardrails.md)
- **Browsing** · [Wall navigation](design/wall-navigation.md) · [Explore filters and sorting](design/explore-filters.md) · [Route versions and compatibility](wall-publication.md)
- **Activity** · [Comment counts and ratings](design/comment-counts.md) · [Logged sends](design/route-sends.md)
- **Profiles** · [My routes](design/profile-routes.md) · [Public history](design/public-profile-history.md)
- **Annotation** · [Review storage](design/review-storage.md)

## Historical design

These snapshots explain earlier decisions. Their implementation status and
assumptions apply to the original work.

- [First shared backend](history/design/infra.md)
- [Rescan registration proposal](history/design/wall-rescan-registration.md)
- [Crop editor](history/design/sam2-local-annotator.md) and [full-wall editor](history/design/sam2-full-wall-annotator.md)

## Historical development notes

- [First SAM2 crop experiment](history/notes/sam2-top-left-experiment.md)
- v5 · [Inherited hold refresh](history/notes/wall-v5-sam2-refresh.md) · [Review server trial](history/notes/wall-v5-review-server.md)
- v6 · [High-resolution candidate](history/notes/wall-v6-highres.md)
- v7 · [Seam trial](history/notes/wall-v7-seam-trial.md)

## Maintaining this index

Update current design in `design/` and reusable operating guides here when
behavior changes. Move superseded proposals to `history/design/` and experiment
logs to `history/notes/`. Label archived pages and update inbound links.
Keep version-specific approvals, measurements and release evidence in `reviews/`.
