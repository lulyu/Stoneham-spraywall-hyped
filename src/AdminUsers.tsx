import { useEffect, useId, useState } from 'react'
import { communityRequest } from './community'

type User = { userId: string; displayName: string; registeredAt?: string; enabled: boolean; lastSeenAt?: string; lastActivityAt?: string; routes: number; comments: number; ratings: number; sends: number }
type Overview = { items: User[]; registeredCount: number; accountsComplete: boolean; activityComplete: boolean; generatedAt: string }
const time = (value?: string) => value ? new Date(value).toLocaleString() : 'Not recorded yet'

export default function AdminUsers({ baseUrl }: { baseUrl: string }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [overview, setOverview] = useState<Overview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  useEffect(() => {
    if (!open) return
    let active = true
    setBusy(true); setError('')
    void communityRequest<Overview>(baseUrl, '/v1/admin/moderation?kind=overview', 'GET', undefined, true)
      .then(value => { if (active) setOverview(value) })
      .catch(error => { if (active) setError(error instanceof Error ? error.message : 'Could not load users.') })
      .finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [baseUrl, open, reload])
  return <section className="moderation-panel" aria-label="Admin users">
    <button className="ghost" aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}>Admin · Users & activity</button>
    {open && <div id={id}>
      <h3>Users & activity</h3>
      <p className="muted">Administrator only. Last seen is recorded while a signed-in app is open, approximately every 15 minutes, starting with this update. Earlier visits are unknown. This is not a live online indicator.</p>
      {busy && <p role="status">Loading users…</p>}
      {error && <p role="alert" className="error-message">{error}</p>}
      {overview && <>
        <p><strong>{overview.accountsComplete ? '' : 'At least '}{overview.registeredCount} registered users</strong></p>
        {(!overview.accountsComplete || !overview.activityComplete) && <p role="status">Partial snapshot: the safety limit was reached. Counts are lower bounds.</p>}
        <p className="muted">Snapshot: {time(overview.generatedAt)}. Refresh may use a snapshot up to one minute old. Counts include hidden routes/comments and exclude deleted comments. Ratings and sends are current saved records.</p>
        <div className="moderation-list">{overview.items.map(user => <article key={user.userId}>
          <strong>{user.displayName}</strong>{!user.enabled && <span className="muted"> · Sign-in disabled</span>}
          <p className="muted">Registered: {time(user.registeredAt)}</p>
          <p>Last seen: {time(user.lastSeenAt)}</p>
          <p>Last saved activity: {time(user.lastActivityAt)}</p>
          <p>{user.routes} routes · {user.comments} comments · {user.ratings} ratings · {user.sends} sends</p>
        </article>)}</div>
      </>}
      <button className="ghost small" disabled={busy} onClick={() => setReload(value => value + 1)}>Refresh users</button>
    </div>}
  </section>
}
