# Public route send list

Each route version shows **Logged sends** immediately above Comments. The
collapsed row uses one line, with More only when names overflow or more API
pages exist. More expands the names; Less collapses them. Load more sends reads
the next bounded page. Failed send-list requests can be retried independently of
ratings and comments. A successful Log send response adds the sender immediately,
even before the eventually consistent directory index catches up.

## Storage and public reads

Existing canonical send records remain `USER#subject / SEND#problemId`, indexed
under `USER#subject#SENDS` for private profile history. A new `route-send` pointer
at `PROBLEM#problemId / SEND#sha256(subject)` uses the existing gsi1 with partition
`PROBLEM#problemId#SENDS` and sort key `sentAt#sha256(subject)`. No new table,
index or permission is required. New sends atomically create the canonical record
and pointer. Retries preserve the original timestamp and cannot create duplicate
sends. Existing canonical records are never rewritten by this feature.

`GET /v1/problems/{id}/sends` is public only for an available route. It queries
at most 20 pointers, validates and consistently hydrates canonical records, then
reads current profile display names. Missing profiles fall back to the saved
name or Climber; public reads do not initialize profiles or query Cognito. Results
contain an opaque hash ID and display name, without emails, bios, account subject
IDs or send timestamps. Pagination cursors are route-bound and contain hashes
rather than account subjects. Stale/orphan pointers are ignored.

Send lists stay attached to the exact route ID; Upgrade versions do not inherit
or merge another version's sends. Counts in the administrator overview continue
to count canonical `send` records only, never the directory pointers.

## Release gate and historical backfill

This feature requires user preview approval before production deployment or
backfill. The preview uses isolated fixtures and changes no production records.

After approval, deploy the backend first and allow invocations of the old code
to drain (at least the function's configured timeout). Run:

```sh
node backend/scripts/backfill-route-sends.mjs --function stoneham-spraywall-prod-api
# Inspect the complete dry-run result and preserve a private canonical-send snapshot.
node backend/scripts/backfill-route-sends.mjs --function stoneham-spraywall-prod-api --apply
node backend/scripts/backfill-route-sends.mjs --function stoneham-spraywall-prod-api
# The final dry run must report changed: 0 across every page.
```

The CLI uses IAM-authorized Lambda invocation, never unsigned HTTP administrator
claims. The existing JWT-protected administrator backfill route accepts
`kind: route-sends`, optional cursor and dryRun (true by default). Each call scans
at most 50 evaluated rows and advances through empty filtered pages. Invalid send
records or inconsistent pointers stop the backfill; do not discard them silently.
Apply adds only missing pointers. Check original send timestamps, private history,
route metadata, comments and ratings remain unchanged before releasing the UI.

## Verification

Backend tests cover atomic/concurrent/idempotent logging, public response privacy,
current display names, bounded route-specific pagination, hidden routes, stale
pointers, canonical preservation and dry-run/apply/convergence across empty scan
pages. `scripts/route-sends-smoke.cjs` uses isolated browser fixtures to cover
one-line display, More/Less, pagination/deduplication, empty/error states, immediate
post-log display, and mobile/desktop overflow.

## Rating load optimization shipped with the send list

Route lists and individual route reads now return `ratingAverage` and
`ratingCount` alongside commentCount from their existing COMMUNITY_SUMMARY read.
The browser renders/sorts those values directly and no longer fetches a community
page per route to populate stars. Refresh replaces the summaries; rating changes
update both the selected route and the in-memory list. Full community data is
still requested when opening route activity, not for the list's star badges.

The list-ratings browser fixture verifies zero community requests during list
loading, star sorting and refresh, and one activity request on detail entry.
