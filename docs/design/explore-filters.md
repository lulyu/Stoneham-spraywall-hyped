# Explore filters and sorting

Explore defaults to all routes, newest first. The filter icon beside Refresh
opens a panel containing all filter and sort controls; fresh Explore visits start
with it collapsed. The icon highlights when filters or a non-default sort are
active. Collapsing the panel preserves those selections. Grade selects an exact grade;
Valid only hides outdated routes on the latest physical wall. Reset filters
restores all grades, all routes, and newest first. Grade sorting is numeric,
including VB and V10+, with unknown grades last. Both grade and star sorting
support either direction.

Stars use the existing public Enjoyment average, with rating count as a tie-break
and newest as the final tie-break. Unrated and unavailable summaries stay last in
both directions. Every Explore card shows a compact star and average at the right,
regardless of the selected sort, with vote counts in its accessible label and
hover text. Empty stars distinguish unrated, loading, and unavailable summaries.
Route list responses include `ratingAverage` and `ratingCount` from the
[community summary](comment-counts.md). Sorting uses these fields directly.
Opening a route loads its activity. Confirmed ratings update the list and
Refresh replaces the summaries.

Any active filter or non-default sort automatically follows all route-list pages,
so results include routes beyond the initially loaded page. A loading message
identifies partial results during this fetch. A list failure preserves loaded
routes and allows retry with Load more routes. Unchanged cursors stop with an
error rather than looping. Default browsing retains manual pagination.

Browser Back/Forward preserves the Explore query alongside the existing list and
scroll snapshots.

## Verification

Run `npm test` and `npm run build`. The browser fixtures in
`scripts/explore-filters-smoke.cjs` and `scripts/list-ratings-smoke.cjs`
cover filtering, ordering and activity requests.
