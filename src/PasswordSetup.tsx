import { useState } from 'react'
import { accessToken, signInWithGoogle } from './auth'

export default function PasswordSetup({ baseUrl, email }: { baseUrl: string; email: string }) {
  const [challenge, setChallenge] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [reauth, setReauth] = useState(false)
  const [done, setDone] = useState(false)

  async function submit(fields?: FormData) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const token = await accessToken()
      if (!token) { setReauth(true); return }
      const response = await fetch(baseUrl.replace(/\/$/, '') + '/v1/me/password/' + (fields ? 'confirm' : 'code'), {
        method: 'POST',
        headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify(fields ? { challenge, code: fields.get('code'), password: fields.get('password') } : {}),
        signal: AbortSignal.timeout(15000),
        redirect: 'error',
      })
      if (response.status === 401) { setReauth(true); return }
      const result = await response.json()
      if (!response.ok) { setError(result.error || 'Password setup failed. Please try again.'); return }
      if (fields && result.success) {
        setChallenge('')
        setDone(true)
      } else if (!fields && result.challenge) setChallenge(result.challenge)
      else setError('Unexpected response. Please try again.')
    } catch { setError('Could not reach password setup. Please try again.') }
    finally { setBusy(false) }
  }

  return <details className="login-security">
    <summary>Login &amp; security</summary>
    {done ? <p role="status">Password set. You can now use Google or your email and password for this account.</p>
      : reauth ? <>
        <p>Sign in again with Google, then return to Profile to set a password.</p>
        <button className="primary small" onClick={() => void signInWithGoogle().catch(() => setError('Could not open Google sign-in.'))}>Continue with Google</button>
      </> : challenge ? <form key={challenge} onSubmit={event => {
        event.preventDefault()
        const form = event.currentTarget
        const fields = new FormData(form)
        if (fields.get('password') !== fields.get('repeat')) { setError('Passwords do not match.'); return }
        void submit(fields)
      }}>
        <p role="status">Check {email} for your 8-digit code. It expires in 10 minutes.</p>
        <fieldset className="editor-fields profile-fields" disabled={busy}>
          <input type="hidden" autoComplete="username" value={email} />
          <label>Email code<input name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{8}" maxLength={8} required /></label>
          <label>New password<input type="password" name="password" autoComplete="new-password" minLength={12} maxLength={256} required /></label>
          <span className="muted">Use 12–256 characters with uppercase, lowercase, a number, a symbol and no spaces.</span>
          <label>Confirm password<input type="password" name="repeat" autoComplete="new-password" required /></label>
          <button className="primary small">{busy ? 'Please wait…' : 'Save password'}</button>
          <button type="button" className="ghost small" onClick={() => void submit()}>Resend code</button>
        </fieldset>
      </form> : <>
        <p>Use Google only? Add a password to this account and keep your routes and sends. We’ll send a code to {email}. Your password will keep working even if you disconnect Google.</p>
        <button disabled={busy} className="primary small" onClick={() => void submit()}>{busy ? 'Sending…' : 'Set password'}</button>
        <p className="muted">Already have a password? Choose “Forgot your password?” on the sign-in page to reset it.</p>
      </>}
    {error && <p className="error-message" role="alert">{error}</p>}
  </details>
}
