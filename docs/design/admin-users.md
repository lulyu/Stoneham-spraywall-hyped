# Administrator user overview

Open **Profile → Admin · Users & activity** while signed in as a member of the
Cognito `admins` group. Ordinary accounts cannot open it, and the API verifies
administrator membership independently of the UI.

The view shows registered account count, display name, registration date,
last seen, last saved activity, and counts of authored routes, comments, ratings
and sends. It does not return email addresses, tokens, bios or comment text.
Display names prefer saved profiles and otherwise use the account's name.

## Meaning of the timestamps and counts

- **Last seen** starts with this release. A verified `GET /v1/me` records a
  server-generated timestamp at most once per 15 minutes per account. The client
  calls it on session initialization and periodically while visible, with a
  five-minute minimum between background presence attempts. Returning to a tab
  can also trigger the check. Closed, signed-out or hidden apps do not heartbeat.
  This is approximate authenticated app presence, not exact login time, a live
  online indicator, or a record of anonymous visits. Earlier visits show
  `Not recorded yet`; Cognito account modification time is not used as login time.
- **Last saved activity** is the newest saved timestamp among the account's
  routes, undeleted comments, ratings and sends. Passive reads are not activity.
- Route counts include all authored versions, including hidden routes; directory
  pointers are not counted as duplicate routes. Comments include hidden comments
  and exclude deleted comments. Ratings and sends count current saved records,
  rather than every click or edit. Legacy records without an account owner do not
  get attributed to an account by setter name.

## Implementation and cost bounds

The view lazily requests the existing JWT-protected administrator endpoint:
`GET /v1/admin/moderation?kind=overview`. It uses existing pool-scoped ListUsers
and table-scoped Scan/UpdateItem permissions. No new service, database, index,
IAM permission or authentication route is needed.

A snapshot follows Cognito and DynamoDB pagination, including empty filtered
pages, but is bounded to ten pages per source (up to 600 accounts and 2,000
evaluated table rows). If a bound is reached, the UI explicitly marks the snapshot
partial and counts as lower bounds. A per-Lambda-instance 60-second cache limits
repeated scans. The snapshot is not a transactionally consistent audit export;
ordinary concurrent activity can appear on the next refresh. If this community
outgrows the bounded snapshot, replace the scan with incremental per-user counters
and a dedicated directory index rather than increasing the limits indefinitely.

Presence writes use a separate `USER#<verified-sub> / SEEN` item and a conditional
server-side timestamp update. They never overwrite profiles or activity. A
presence-storage failure is logged and does not fail the identity response.
The overview itself never mutates account or activity records.

## Validation

`backend/tests/admin-users.test.cjs` covers anonymous/non-admin rejection before
reads, account pagination, empty scan pages, canonical record aggregation,
profile-name overrides, deleted-comment exclusion, privacy, caching, bounded
partial reports, verified presence and conditional throttling.

`scripts/admin-users-smoke.cjs` uses isolated browser API fixtures to verify
admin-only visibility, lazy loading, error/retry, counts, unknown timestamps,
and widths 320/390/980. It sends no production writes.
