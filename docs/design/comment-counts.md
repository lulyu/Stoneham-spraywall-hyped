# Route comment counts

Explore shows a comment icon and total beside a route's name only when its count
is positive. Zero or unavailable totals do not show a badge. The count has an
accessible singular/plural label and stays beside wrapping names on small screens.

Route list and detail responses include a derived `commentCount`. Community
responses and successful comment create/edit/delete replies include the current
total too. The UI updates the existing route list from those confirmed replies;
failed requests do not optimistically change a badge. Refresh reloads totals,
including comments from other users.

Each route version has a `COMMUNITY_SUMMARY` item containing the visible comment
count, rating count and rating total. Writes that change these totals update
the summary in the same transaction, with a revision check. Hidden and deleted
comments are excluded. [Summary initialization](community-guardrails.md) is an
explicit admin operation for older routes. Missing summaries return HTTP 503.

[Route reads](../../backend/src/db.ts) fetch the stored summaries consistently,
up to eight at a time for a list. The browser can show badges and stars without
fetching each route's activity. See [summary storage](../../backend/src/summaries.ts)
and [Explore sorting](explore-filters.md).

For legacy responses missing a count, the browser can still page through public
comments and deduplicate IDs. See `src/commentCounts.ts` and the browser fixture
`scripts/comment-counts-smoke.cjs`.
