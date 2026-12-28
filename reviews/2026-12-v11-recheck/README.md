# v11 annotation revision 2

The December 13 photo and the first 885 published IDs and outlines are unchanged.
The second human review added 52 active holds. At the reviewer’s request the
assistant dismissed the ambiguous upper-right object 54, leaving 936 holds.
No other proposed mask becomes active without an explicit review event.

The original export is preserved in review-progress.json. The derived checkpoint
adds one attributed event. Run `node reviews/2026-12-v11-recheck/validate.mjs`
from the repository root to replay and compare with the archived revision 2 dataset. The
parent archive supplies the unchanged frame, coverage, old map and queue.

## Release verification

The backend artifact `backend/wall-v11-936-3b50ceec353c5cb4.zip` has SHA-256
`3b50ceec353c5cb4b4eee7f9692b250a7233ca6ac3092edd254a6ac1e196ba6c`.
CloudFormation completed the code update without replacing resources.
The dry run, application and convergence check each processed 17 routes over
four pages. Three remained compatible and 14 outdated. No records changed.
