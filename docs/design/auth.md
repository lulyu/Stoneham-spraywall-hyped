# Cognito authentication layer

## Hosted sign-in

All sign-in and recovery entry points use the same Cognito authorization code
flow with PKCE. Omitting the provider hint lets the hosted page show Google,
email sign-in, self-registration and password recovery. Cognito handles credentials and codes
for these hosted flows. First-time password setup in Profile is separate.

The existing pool uses email as the sign-in identifier. Cognito confirms new
accounts by email and sends password reset codes only to verified email.
Passwords require at least 12 characters with upper and lower case, a number
and a symbol. Public display names are editable and may repeat. An email-only
account can choose a name in Profile. Ownership stays bound to the Cognito
subject. No automatic linking or ownership transfer occurs across providers.

## Adding a password to an existing Google account

Profile → Login & security → Set password calls two JWT-protected endpoints
with the write scope. Both require an enabled Google-only profile, a matching
subject and username, a unique email lookup and authentication within 15 minutes.

- `POST /v1/me/password/code` sends an eight-digit code to the address fetched
  from Cognito. Keep the returned random challenge in browser memory. A resend
  replaces the previous challenge after a 60-second cooldown. Delivery also
  requires a slot in the [shared SES limit](community-guardrails.md#shared-ses-limit).
  When exhausted, new requests return HTTP 429 until 00:00 UTC. Previously
  issued codes can still be confirmed within their validity window.
- `POST /v1/me/password/confirm` accepts challenge, code and password over TLS.
  The browser and dedicated Lambda process these transiently. Never enable
  request-body logging. DynamoDB stores a verifier bound to the account, email
  and authentication time under `PASSWORD#<sub>` / `SETUP`. A conditional write
  enforces five attempts and ten minutes. A correct code is consumed before
  marking the address verified and setting the permanent password. Request a
  new code after a failed write. Existing passwords use hosted recovery.

Only the dedicated setup role can update user attributes and set passwords in
this pool. Cognito IAM grants these operations pool-wide, so the handler must
derive the target from the authorized session. The pre-signup function can
only list users. It rejects detected email matches on native signup. ListUsers
is eventually consistent and casing or races can defeat that check. Never use
email equality to grant ownership or merge users.

[AdminSetUserPassword](https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_AdminSetUserPassword.html)
changes EXTERNAL_PROVIDER to CONFIRMED while preserving the subject. AWS
discourages this because access can diverge from the external provider.
Here an independent login is intentional. Revoking Google alone leaves
password access active, including any admin privileges. Disable the account
in Cognito when revoking all access and account for outstanding tokens.

## Email rollout

1. In us-east-1 verify the SES domain climbhyped.com and production sending
   access for no-reply@climbhyped.com. Check Cognito's separate signup and
   recovery email quotas. Hosted flows bypass application write quotas.
2. Build a new backend ZIP with all three handlers. Use the
   [backend template](../../infra/cloudformation/backend.json) before releasing
   the frontend. Review the change set to retain the pool, client, callbacks
   and Google provider. Check the trigger invocation permission.
3. In a test pool with an allowed callback and test inbox, confirm native signup,
   sign-out and reset. Check duplicate signup using an existing Google email,
   add a password via Profile, then sign in both ways and compare subjects,
   routes and sends. Verify password recovery after another Google login.
   Production callbacks exclude preview domains.
4. The route-share, pagination-auth and password-setup browser fixtures use
   mocks. They cannot validate live delivery, IAM or Cognito alias behavior.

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
authorizer context and separately checks ownership/group membership. The main API Lambda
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
