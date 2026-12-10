# Custom domain: climbhyped.com

The existing `stoneham-spraywall-project.vercel.app` production address remains
attached and serves the same application. `climbhyped.com` is an additional
production domain, without a redirect from the original address.

## DNS at Cloudflare

Keep the existing Cloudflare nameservers. In the domain's DNS records, add:

| Type | Name | Target | Proxy | TTL |
| --- | --- | --- | --- | --- |
| CNAME | `@` | `36064cb16da003d4.vercel-dns-017.com` | DNS only | Auto |

This is the project-specific recommended target returned by Vercel on
2026-12-10. Recheck Vercel domain configuration if it changes; do not substitute
a generic historical IP. Cloudflare flattens apex CNAME records. Preserve MX,
TXT and other unrelated records. Resolve only conflicting apex web records.
Vercel provisions HTTPS after DNS resolves correctly. `www` is not configured
by this change.

## API and authentication

CloudFormation retains the original `AllowedOrigin` parameter and adds the
optional `AdditionalOrigin=https://climbhyped.com`. With this parameter populated,
API Gateway CORS permits both exact HTTPS origins. Cognito callback and logout
URLs permit both origins with a trailing slash. An empty AdditionalOrigin retains
the original single-domain behavior. No wildcard, new user pool, app client,
Google OAuth client, API, or database is required.

The browser derives its login/logout redirect from its current origin. Google
continues redirecting to the existing Cognito hosted UI callback, so this does
not change Google's configured redirect URI. Existing accounts and shared routes
are the same on both sites. Browser sessions and local drafts/storage are scoped
to each origin, so signing in again on the new domain is expected.

## Verification

- Validate/lint the template and test both optional-origin branches.
- Review the CloudFormation change set: only API CORS and UserClient callback/
  logout properties should change, with no resource replacement.
- Confirm both callback/logout URLs and both exact CORS origins after deployment.
- Check old-domain access, CORS preflights, DNS configuration and new-domain HTTPS.
- After DNS is ready, verify public wall/routes and the Google sign-in flow on
  the new domain. A domain ownership verification flag alone is not evidence that
  DNS or HTTPS is ready.
