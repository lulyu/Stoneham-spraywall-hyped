# Hyped@Stoneham CRG Spray Wall

A mobile-first route-setting app for the Stoneham CRG spray wall.

**[Open the app](https://stoneham-spraywall-project.vercel.app/)**

## Features

- Pan and pinch to zoom on the real wall photo; tap holds to set a route with
  **Start**, **Finish**, **Hold**, and **Foot-only** roles.
- Sign in with Google or a verified email and password to save routes, edit your routes, and log sends,
  enjoyment ratings, and comments. Browsing does not require sign-in.
- Explore all routes on the latest wall. Outdated routes remain clickable and
  open on a compatible historical wall, with an old-wall notice. Routes with
  comments show a comment icon and total beside their name. Filter by grade or
  **Valid only**, and sort by newest, grade, or average enjoyment stars. Each card
  shows its average star rating at the right.
- Upgrade your outdated route into a new draft with the surviving holds and a
  suggested V2/V3 name. Saving creates a new route; the original and its activity
  stay intact.
- Edit your profile and browse **My routes**, newest first: five initially, then
  **Load more**. Creator attribution uses the account identity; the editable
  Setter credit can name someone else.
- Use browser or phone **Back** to return to the previous screen, including the
  Explore list behind a route. Click **Hyped** to return Home.
- View public creator profiles and your own send history. Use **Browse wall
  history** at the bottom of the page to see earlier wall versions.

## Signing in

Choose **Login to set**. On the Cognito page, choose Google or enter your email
and password. For a new email account, choose **Sign up** and verify the code
sent to your inbox. **Forgot your password?** sends a reset code to the verified
email address. Set your public display name under **Profile**.

Use the same sign-in method each time. If you registered with Google, choose
Google. If you registered with a password, enter your original email and
password. A second registration with the same email, including different
capitalization, is blocked. Finish any pending email confirmation before
signing in. There is no account linking or conversion.

## Current wall and updates

The [wall catalog](src/wallVersions.ts) defines the default wall and the
earlier versions available for historical routes. The app opens the current physical wall by default. Explore and My routes show
only the latest version in each Upgrade family; Other versions below a route
opens its earlier versions with their original activity.

A publication checks every hold used by each existing route, including starts,
finishes, and foot-only holds. If all IDs still exist, the route gains the new
wall ID in `supportedWallVersionIds`. Otherwise, it is marked `outdated` and
remains available on an older wall. Compatible routes keep their IDs and activity.

Wall preparation is a maintainer workflow: compose/register photos, generate
SAM2 suggestions, review the outlines, archive the completed review, deploy the
versioned catalog, and run the compatibility sweep before releasing the frontend.
Start with the [wall-update checklist](docs/wall-update-workflow.md) and
[automatic preannotation](docs/automatic-wall-update.md). Follow the
[publication guide](docs/wall-publication.md) after review.

## Permissions

| Action | Who can do it |
| --- | --- |
| Browse routes, wall history, ratings, comments, and public profiles | Anyone |
| Create routes, manage a profile, log sends, rate, and comment | Signed-in users |
| Remove one route version (recoverable) | Its creator or a gym administrator |
| Edit a route | Its creator or a gym administrator |
| Edit or delete a comment | Its author |
| Upgrade an outdated route into a new route | Its original creator; admin status alone does not grant this |
| Hide/restore content or suspend/unban an account | A signed-in member of the Cognito `admins` group |
| Run the wall publication/compatibility HTTP endpoint | A signed-in member of the Cognito `admins` group |
| Deploy wall images, catalogs, or application code | Maintainers with the relevant GitHub and AWS/Vercel permissions |

The publication endpoint enforces administrator membership **on the backend**;
ordinary authenticated users receive 403. Administrator membership is assigned
through Cognito administration, never through an editable profile field. The
publication CLI instead requires AWS IAM permission to invoke the backend Lambda.
Publishing here runs the compatibility sweep for an already deployed wall
version; it is not an online image-upload or deployment dashboard.

**The annotation/review tools have separate access control.** Their browser UI is
not gated by the app's Cognito admin role. Imported scans and review checkpoints
are local working data, and exporting them does not publish a wall. The Python
SAM2 service supports an optional shared access key; use that protection for a
temporary HTTPS review session. An unkeyed server has no authentication and
should stay local. See [review server setup](docs/wall-update-runbook.md#10-record-human-or-assistant-review) and
[authentication details](docs/design/auth.md).

Account writes are rate-limited in the API with shared DynamoDB quotas. Public
comment/rating totals use transactional summaries. Administrators can open
**Profile → Admin moderation** to hide/restore content or suspend/unban accounts;
these actions require a reason and create audit records. See
[community guardrails](docs/design/community-guardrails.md) for limits and rollout details.

## Run locally

Use **Node.js 24** and the committed lockfiles.

```sh
npm ci
npm run dev
```

Open the Vite URL. Without backend configuration, routes are saved on that device
in browser storage, using the current wall map.

For shared mode, copy the environment template:

```sh
cp .env.example .env.local
```

Set `VITE_API_BASE_URL`, `VITE_COGNITO_AUTHORITY`, and `VITE_COGNITO_CLIENT_ID` for
your backend, then restart Vite. These are public client settings. AWS credentials,
Google OAuth client secrets, access tokens, and temporary reviewer keys do not
belong in frontend environment variables or committed files.

## Checks

Frontend:

```sh
npm test
npm run build
```

Backend:

```sh
npm ci --prefix backend
npm test --prefix backend
npm run typecheck --prefix backend
npm run build --prefix backend
```

Offline wall-registration tests use Python 3.12:

```sh
python -m venv .venv-rescan
. .venv-rescan/bin/activate
python -m pip install -r tools/wall_rescan/requirements.txt
python -m unittest discover -s tests/wall_rescan -v
```

CI runs frontend and backend checks on pull requests, pushes to `main` and
manual runs. Pull requests touching wall-rescan tools, tests, the annotation
server or the rescan workflow also run the offline Python suite. SAM2 inference requires the separate
model setup described in the annotation documentation.

Browser regression scripts live in `scripts/`. For example,
`scripts/my-routes-smoke.cjs` covers profile pagination, retries, account isolation,
and historical-route navigation with isolated authenticated API fixtures. Use
`APP_URL` for a configured frontend, `PLAYWRIGHT_MODULE_PATH` when Playwright is
installed elsewhere, and `CHROMIUM_PATH` for a system Chromium executable.

## Project layout

| Path | Purpose |
| --- | --- |
| `src/` | React/TypeScript app, route viewer, profiles, and review editor |
| `src/data/walls/` | Versioned hold maps and publication manifests |
| `src/data/polygons/holds.json` | Original v4 hold map retained for history |
| `public/wall/versions/` | Versioned wall images and provenance |
| `backend/` | TypeScript API Lambda and build-time wall catalog |
| `infra/cloudformation/` | API Gateway, Lambda, DynamoDB, and Cognito infrastructure |
| `tools/wall_rescan/` | Photo registration, stitching, SAM2 proposals, and review bundles |
| `reviews/` | Archived review checkpoints and confirmed geometry |

Production uses **React + Vite on Vercel**, **API Gateway + Lambda + DynamoDB**,
and **Cognito hosted sign-in**. Shared writes validate ownership and hold
IDs on the backend. Revision checks protect against concurrent route edits;
failed saves preserve the draft. Review checkpoints use IndexedDB with explicit
exports for backup.

## Contributing and further reading

Fork the repository and open a pull request. Include the relevant checks and, for
UI changes, a mobile screenshot or browser verification. Wall-data changes should
include their provenance and review evidence; keep stable hold IDs for unchanged
physical holds. Experimental SAM2 suggestions are not accepted geometry.

The [documentation index](docs/README.md) separates current design and operating
guides from historical proposals and development notes. For backend changes, see
[authentication](docs/design/auth.md), [community guardrails](docs/design/community-guardrails.md)
and [deployment](infra/cloudformation/README.md).

Administrators can also open **Profile → Admin · Users & activity** for the
registered-account directory and saved activity counts. Approximate last-seen
tracking starts with this release; earlier visits are unknown. See
[Administrator user overview](docs/design/admin-users.md) for privacy, count definitions
and bounded snapshot behavior.
