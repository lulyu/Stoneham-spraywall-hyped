# Cognito authentication layer

## Hosted sign-in

All sign-in and recovery entry points use the same Cognito authorization code
flow with PKCE. Omitting the provider hint lets the hosted page show Google,
email sign-in, self-registration and password recovery. The app and Lambda
never receive passwords or confirmation codes.

The existing pool uses email as the sign-in identifier. Cognito confirms new
accounts by email and sends password reset codes only to verified email.
Passwords require at least 12 characters with upper and lower case, a number
and a symbol. Public display names are editable and may repeat. An email-only
account can choose a name in Profile. Ownership stays bound to the Cognito
subject. No automatic linking or ownership transfer occurs across providers.

## Email rollout

1. Apply the [backend template](../../infra/cloudformation/backend.json) to
   the existing stack before releasing the frontend. Keep the current Lambda
   artifact, pool, client, callbacks and Google provider. Check the change set
   for unexpected replacements.
2. Verify email delivery capacity and monitor signup and reset volume. Hosted
   Cognito requests bypass the application's API Gateway write quotas.
3. On an allowed callback origin, verify new account confirmation, sign-out,
   password reset and re-entry, plus an existing Google account's routes.
   Preview domains are outside the production callback allowlist.
4. The route-share and pagination-auth browser fixtures mock the hosted page.
   They verify authorization parameters and recovery state. Live confirmation
   emails and password reset require a deployed pool and a test inbox.

## Public identity

Creator attribution resolves the route's `ownerId` (the verified Cognito subject),
independently of its editable Setter field. When that account has no saved public
display name, profile reads look up the exact subject in the configured user pool
and initialize the public name from its Google-mapped `name`, limited to 60
characters. This also repairs existing route/comment profiles on first read.
The conditional write only fills missing/empty names, retains the bio and yields
to concurrent manual profile edits. Email and federated usernames are never
copied into public profiles. Unknown/deleted accounts keep the existing fallback;
legacy routes without an owner are not assigned to a guessed creator.

The Lambda's additional permission is `cognito-idp:ListUsers` on this stack's
user-pool ARN only. Its SDK action analysis can be reproduced with:

```sh
DISABLE_IAM_POLICY_AUTOPILOT_TELEMETRY=true uvx iam-policy-autopilot@latest generate-policies \
  /workspace/Stoneham-spraywall-project/backend/src/accountName.ts \
  /workspace/Stoneham-spraywall-project/backend/src/db.ts \
  /workspace/Stoneham-spraywall-project/backend/src/community.ts \
  --region us-east-1 --account 010257981603 --service-hints cognito-idp dynamodb --pretty
```

The Cognito layer is deployed to production. Google OAuth configuration was read
by CloudFormation from Secrets Manager through a dynamic reference. No OAuth
secret is stored in the repository or Vite environment.

Verified live: public reads, anonymous and forged-token writes rejected with 401,
anonymous route DELETE rejected with 401, authorized CORS preflight, mobile Sign in navigation to
the configured Google client without a redirect error, and the Cognito logout
return URL. CloudFormation reports UPDATE_COMPLETE; the Lambda artifact hash
matches the deployed code. The user confirmed Google login and administrator UI access; administrator group
membership was verified through the Cognito management API. Two-user ownership
checks have unit coverage; live testing with two Google accounts remains pending. See
`infra/cloudformation/production.json` for deployed identifiers.

## Permissions

- Anonymous: health and problem list/read only.
- Signed-in user: create; edit only rows with ownerId equal to the verified sub.
- admins Cognito group: edit any row, including old unowned anonymous rows.
- Route DELETE requires its creator or an admin and a matching revision; it removes that version from public view while retaining recoverable records. The separate comment DELETE endpoint requires the comment author; it removes the comment body and public visibility while retaining an idempotency tombstone.
- ownerId is assigned by the server on creation and is not accepted in updates.
- Existing anonymous records remain unowned, not automatically claimable.
- Display names, email addresses, form values and localStorage never grant authority.

API Gateway verifies JWT signature, issuer, audience, expiry and the required
stoneham-api/write scope on the explicit POST, PATCH and /v1/me routes. This scope
requires a Cognito access token, not an ID token. Lambda only trusts the resulting
authorizer context and separately checks ownership/group membership. The Lambda
execution role cannot manage Cognito users or group membership. The default
route's handler also rejects writes without authorizer context, so an alternate
URL cannot bypass the ownership checks.

## Administrator assignment

After the intended administrator signs in, identify the exact Cognito username
and sub in the AWS console. An AWS operator with scoped Cognito administrative
permissions can add that verified user to the admins group:

```bash
aws cognito-idp admin-add-user-to-group --region us-east-1 \
  --user-pool-id POOL_ID --username VERIFIED_COGNITO_USERNAME --group-name admins
```

Remove access using admin-remove-user-from-group with the same arguments.
No public endpoint grants roles. This application group grants no AWS IAM role.
Access tokens last 15 minutes; membership changes affect newly issued tokens,
so existing tokens may keep their previous permissions until expiration.
Do not assign administrator access based solely on a submitted email address.

## Google setup and rollout

1. Create a Google Cloud OAuth web application. Register the Cognito domain's
   /oauth2/idpresponse as its authorized redirect URI.
2. Store the Google client secret in AWS Secrets Manager as a JSON client_secret
   value. Do not commit it, place it in Vite, or send it in chat.
3. Update the CloudFormation backend stack with GoogleClientId and GoogleSecretArn,
   plus the new Lambda artifact. The template creates the user pool, Google
   provider, public OAuth client, domain, admins group, JWT authorizer and protected
   routes. It also adds an initial 10 requests/second, burst 20 stage throttle;
   this is best effort throttling, not a spending cap.
4. Set Vercel Production VITE_COGNITO_AUTHORITY and VITE_COGNITO_CLIENT_ID from the
   stack outputs, retaining VITE_API_BASE_URL, then deploy this branch's frontend.
5. Test real Google login, sign-out, two distinct users and an administrator.
   Verify anonymous POST/PATCH = 401, non-owner PATCH = 403, admin edit of legacy
   records succeeds, and anonymous DELETE = 401. The API smoke script now checks rejection without creating records; the
   browser regression uses an isolated mocked authenticated session.

The browser uses oidc-client-ts authorization code flow with PKCE, state/nonce
validation, sessionStorage and renewal. Login occurs before setting a route.
Login expiry during editing reports a save error without a local-save fallback.
User-facing identity and permissions come from the authenticated /v1/me endpoint.
The frontend's visibility checks are convenience only; backend checks are mandatory.

Tests cover backend ownership/auth context and frontend token headers.
Real Google login and expired-session browser tests require the configured OAuth
application and remain rollout gates. Do not deploy only the frontend before the
backend authorization routes exist.
