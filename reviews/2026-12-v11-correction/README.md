# v11 annotation revision 3

On December 28 the maintainer requested a same-wall correction. The assistant
compared the December 13 and December 28 photos. Both December 13 views of
the kickboard show the black foothold. The original composite clipped it at
the seam near x = 4813. The other three holds are visible in the old frame.

[Review the four outlines](outlines.jpg). From left to right they show the
kickboard foothold, the small green grip above the salmon hold and the mint
and yellow grips seen edge-on along the right edge. The yellow silhouette is
very narrow. Zoom in to inspect or select it.

[The correction record](correction.json) stores the four additions and image
hashes. The black outline comes from a local SAM2 prompt on the newly registered
image. The other outlines follow the visible silhouettes in the original v11
frame. The original human checkpoint and session describe the parent review.
This assistant correction is separate from that checkpoint.

## Image and map checks

The donor was the second source in the left-to-right December 28 registration.
The patch used the same pixel coordinates, RGB offset (+9, +11, +12), a
16-pixel feather and the original JPEG quantization tables. Only JPEG blocks
in [4720, 4832) × [5176, 5312) changed. Compare decoded RGB against
[the archived image](../2026-12-v11-reviewed/wall_registered.jpg).

Run `node --test tests/wallV11Publication.test.mjs` from the repository root.
The first 936 entries must exactly match [revision 2](../2026-12-v11-recheck/publication-geometry.json).
All four new IDs are unique. No old ID, route, wall history entry or physical
update date changes. No route migration is needed.

When releasing, update the backend catalog before the frontend so the API
accepts routes using the new IDs. This record documents preparation only.
