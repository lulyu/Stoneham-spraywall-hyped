# Documentation review for every pull request

Read the [documentation index](../docs/README.md) before editing. Recheck the
full PR diff against its base after the last change, including review fixes.
Write repository documentation in English.

## Find the right home

| Content | Location |
| --- | --- |
| User-facing features and project setup | [Project README](../README.md) |
| Current behavior, APIs, storage and permissions | `docs/design/` |
| Reusable operating guides, commands and troubleshooting | `docs/` |
| Superseded designs and proposals | `docs/history/design/` |
| Experiments, trials and development logs | `docs/history/notes/` |
| Wall-specific review, measurements and publication evidence | `reviews/` |

Update the existing page when behavior evolves. Create a page only for a
distinct topic. When retiring a design, preserve the original context, add a
historical notice and link to the current guidance. Keep historical results
intact. Label examples with the version they describe and link to the source
of truth for changing values such as the current wall.

## Before opening or updating a PR

1. Compare the diff with the project README, affected design pages and operating
   guides. Check UI labels, defaults, API fields, permissions, data migrations,
   setup commands and release steps where relevant. Fix discrepancies in the
   same PR.
2. Add new or moved pages to the appropriate section of `docs/README.md`.
   Search for old paths across the repository, including tool messages.
   Check relative links, images and heading anchors from the referring files.
3. Verify changed instructions against the implementation and relevant tests.
   Use fixtures or a dry run for operations that change data. Report anything
   that could not be verified.
4. Include a **Documentation** section in the PR description, even when using
   a CLI that bypasses the template. List the pages updated and checks run.
   If no edits are needed, name the guidance reviewed and explain why it
   remains accurate. Avoid creating a development note just to record a PR.
