# v11 publication

The user authorized publication on December 14, 2026 after final rechecking.

## Accepted geometry

The immutable image is 7292 × 5514, SHA-256 `3d175442ab8ff401a583f4c69cfca74576493379ac750335d77fc6a09ee82d5b`. The map contains 885 holds: 741 retained v10 IDs, 144 fresh IDs and 121 retired v10 IDs. All five user-confirmed replacements/rotations receive fresh IDs. Position 5 in the identity comparison retains its old ID.

The original human export remains unchanged. Both the original and reconciled histories replay successfully against the exact baseline, with zero pending entries. The canonical map exactly equals `../2026-12-v11-reviewed/publication-geometry.json`. All 885 polygons have 100% new-photo coverage and no near-identical duplicate pairs.

The homepage shows `Wall updated · Dec 13, 2026` directly below the image. This is the supplied photograph date, distinct from the December 14 publication date. Historical viewing does not show the new date against an older image.

## Release gates

Frontend tests/build and backend tests/typecheck/build pass. Mobile browser lifecycle checks cover v11 default display, date caption, valid/outdated viewing, author-only Upgrade, surviving hold mapping, V2/V3, missing Start validation, original content preservation, historical browsing, and widths 320/390/980. Fixtures make no production route writes.

## Backend deployment and migration

CloudFormation completed with the prior template and parameters, changing only
ArtifactKey. The change set modifies the Lambda code and dependent API integration
reference, with no resource replacement, database or IAM change. The deployed
Lambda CodeSha256 matches the exact uploaded ZIP.

All four migration pages completed without conflicts: 17 route records processed,
3 compatible and 14 outdated. A second full dry run converged with zero changes.
The sweep changes compatibility metadata, not the original route or its activity.
Public before/after checks confirm every route ID, content field and activity
summary is preserved, with exact per-route hold compatibility. Private individual
activity rows were not exported. See `deployment-migration.json` and
`data-verification.json`.

Frontend promotion and the final public-site smoke check follow this completed
backend release. The Vercel branch preview passed before promotion.
