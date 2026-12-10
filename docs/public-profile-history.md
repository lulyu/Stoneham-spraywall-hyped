# Sends and routes in public profiles

Creator and comment-author profile dialogs show Sends and Routes below the bio.
Each section displays comma-separated inline route links, formatted as
`Route name (V grade)`, and initially takes at most two visual lines, with an
independent More/Less toggle. Expanded lists can
load additional pages. Long names wrap within the paragraph. Fully clipped links are excluded from
keyboard navigation and the accessibility tree until expanded. Links
use the current site's base path and `?route=<id>` so route-version selection
continues to choose the appropriate current/historical wall.

Sends are ordered newest first by the original logged-send time. Routes use the
newest-first creator directory and group Upgrade families to show their latest
visible version, consistent with Explore/My routes; other versions remain
accessible from the route's existing version history. Sends retain each actual
logged route version rather than combining a family's separate logs.

## Read API

The existing public profile anchors accept `section=sends` or `section=routes`
and an optional cursor:

- `/v1/problems/{id}/creator-profile?section=sends`
- `/v1/problems/{id}/comments/{commentId}/author-profile?section=routes`

Every request first validates the visible source route and its creator, or the
visible source comment and its author. The client cannot select an arbitrary
account subject. Private `/v1/me/sends` and `/v1/me/problems` remain authenticated.

Each section queries at most 20 entries from the existing user send/creator gsi1
partition and consistently hydrates canonical records. Hidden/deleted/missing
routes, deleted sends and stale owner pointers are excluded. Names and grades
come from the current canonical route, not a stale send snapshot. Empty filtered
pages retain their continuation cursor. Cursors are bound to author, section and
profile anchor; reconstructed database keys never require returning account
subjects. Public entries contain route ID, name and grade; Routes also include
public family ID/version metadata for grouping. Email, account metadata and exact
send timestamps are not returned.

No scan, schema migration, index, IAM permission or write is needed for activity
reads. Section requests are lazy and begin only when the dialog is open. Deploy
the backend before the frontend after user preview approval.

## Validation

Backend tests cover anonymous access through both anchors, newest-first ordering,
canonical names/grades, bounded pagination and cursor isolation, missing/hidden
records, stale ownership, deleted sends, source visibility and private endpoint
protection. Existing profile APIs retain their original response shape.

`scripts/public-profile-history-smoke.cjs` uses isolated fixtures to verify two
initial visual lines, independent expansion, latest-family grouping, pagination, route
URL navigation, creator/comment entry points, empty/error/retry behavior and
widths 320/390/980. Preview screenshots show simulated activity, not a production
account's actual send history. No production deployment or data changes are part
of preparing this preview.
