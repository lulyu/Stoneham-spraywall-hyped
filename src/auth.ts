import { createSessionAccess } from './sessionAccess.ts'
import { emitSessionEvent, onSessionEvent } from './sessionEvents.ts'
import { UserManager, WebStorageStateStore } from 'oidc-client-ts'
const authority = import.meta.env.VITE_COGNITO_AUTHORITY
const clientId = import.meta.env.VITE_COGNITO_CLIENT_ID
export const authConfigured = Boolean(authority && clientId)
const manager = authConfigured ? new UserManager({
  authority: authority!, client_id: clientId!, redirect_uri: window.location.origin + '/',
  post_logout_redirect_uri: window.location.origin + '/', response_type: 'code',
  scope: 'openid email profile stoneham-api/write',
  userStore: new WebStorageStateStore({ store: window.sessionStorage }),
  automaticSilentRenew: true,
}) : null
let initialization: Promise<void> | undefined
async function completeLogin() {
  if (!manager) return
  const params = new URLSearchParams(window.location.search)
  if (params.has('code') || params.has('error')) {
    let routeId: unknown
    try {
      const user = await manager.signinRedirectCallback()
      routeId = (user.state as { routeId?: unknown } | undefined)?.routeId
    } finally {
      const url = new URL(window.location.pathname, window.location.origin)
      if (typeof routeId === 'string' && routeId.length <= 200) url.searchParams.set('route', routeId)
      window.history.replaceState({}, '', url)
    }
  }
}
const sessionAccess = createSessionAccess(manager, () => emitSessionEvent('expired'))
onSessionEvent((event) => { if (event === 'expired') sessionAccess.invalidate() })
manager?.events.addSilentRenewError(() => { sessionAccess.invalidate(); emitSessionEvent('expired') })
manager?.events.addAccessTokenExpired(() => { void sessionAccess.token() })
manager?.events.addUserLoaded(() => { sessionAccess.acceptUser(); emitSessionEvent('loaded') })
manager?.events.addUserUnloaded(() => emitSessionEvent('signedout'))
export const accessToken = () => sessionAccess.token()
export async function signIn() {
  if (!manager) throw new Error('Login has not been configured yet.')
  // Let Cognito offer both email and Google on its hosted sign-in page.
  await manager.signinRedirect({
    state: { routeId: new URLSearchParams(window.location.search).get('route') },
  })
}
// Only an explicit reauthentication for password setup directs the user to Google.
export async function signInWithGoogle() {
  if (!manager) throw new Error('Login has not been configured yet.')
  await manager.signinRedirect({ extraQueryParams: { identity_provider: 'Google' } })
}

export async function signOut() {
  if (!manager) return
  const metadata = await manager.metadataService.getMetadata()
  if (!metadata.authorization_endpoint) throw new Error('Login service metadata is incomplete.')
  const logout = new URL('/logout', metadata.authorization_endpoint)
  logout.searchParams.set('client_id', clientId!)
  logout.searchParams.set('logout_uri', window.location.origin + '/')
  await manager.removeUser()
  window.location.assign(logout.toString())
}

export function initializeAuth() { return initialization ??= completeLogin() }

export async function accountDetails() {
  const user = await manager?.getUser()
  return {
    displayName: typeof user?.profile.name === 'string' ? user.profile.name.slice(0, 60) : '',
    google: /^google_/i.test(String(user?.profile['cognito:username'] ?? '')),
    email: typeof user?.profile.email === 'string' ? user.profile.email : '',
  }
}
