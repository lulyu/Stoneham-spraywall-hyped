import RouteSends, { type Sender } from './RouteSends'
import { useEffect, useRef, useState } from 'react'
import { communityRequest, type CommunityData, type MyActivity, type Comment } from './community'
import { signIn } from './auth'
import PublicProfileLink from './PublicProfileLink'
import { fetchCommentCount } from './commentCounts'
import type { RouteRating } from './exploreRoutes'

export default function Community({ baseUrl, problemId, userId, onCommentCountChange, onRatingChange }: { baseUrl: string; problemId: string; userId?: string; onCommentCountChange?: (problemId: string, count: number) => void; onRatingChange?: (problemId: string, rating: RouteRating) => void }) {
  const path = '/v1/problems/' + encodeURIComponent(problemId)
  const [data, setData] = useState<CommunityData | null>(null)
  const [mine, setMine] = useState<MyActivity | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [text, setText] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const pendingComment = useRef<string | null>(null)
  const saving = useRef(false)
  const [reload, setReload] = useState(0)
  const [justLogged, setJustLogged] = useState<Sender>()
  useEffect(() => {
    let live = true
    setLoading(true); setError('')
    void communityRequest<CommunityData>(baseUrl,path+'/community').then(async summary=>{
      const commentCount=summary.commentCount??await fetchCommentCount(baseUrl,problemId,fetch,summary).catch(()=>undefined)
      const ids=summary.comments.map(c=>c.id).join(',')
      const activity=userId?await communityRequest<MyActivity>(baseUrl,path+'/my-activity?commentIds='+encodeURIComponent(ids),'GET',undefined,true).catch(e=>{if(live)setError(e.message);return null}):null
      if(live){setData({...summary,commentCount});setMine(activity)}
    })
      .catch((e) => { if (live) setError(e.message) })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [baseUrl, path, userId, reload])

  useEffect(() => { setEditingId(null); setDeletingId(null); setEditText('') }, [userId])
  useEffect(() => {
    const count = data?.commentCount
    if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 0) onCommentCountChange?.(problemId, count)
  }, [data?.commentCount, problemId, onCommentCountChange])

  useEffect(() => {
    if (data) onRatingChange?.(problemId, {ratingAverage: data.ratingAverage, ratingCount: data.ratingCount})
  }, [data?.ratingAverage, data?.ratingCount, problemId, onRatingChange])

  async function mutate(action: () => Promise<void>) {
    if (saving.current) return
    saving.current = true; setBusy(true); setError('')
    try { await action() } catch (e) { setError(e instanceof Error ? e.message : 'Please retry.') }
    finally { saving.current = false; setBusy(false) }
  }
  return <section id="route-activity" className="community-panel" aria-label="Route activity">
    {loading && <p role="status">Loading route activity…</p>}
    {error && <p role="alert" className="error-message">{error} <button className="ghost small" disabled={busy} onClick={() => setReload((n) => n + 1)}>Retry activity</button></p>}
    {data && <>
      {!userId ? <button className="ghost" onClick={() => void signIn().catch((e) => setError(e.message))}>Sign in to send, rate or comment</button> : <>
        <button className="primary" disabled={busy || !mine || mine.sent} onClick={() => void mutate(async () => {
          const sent = await communityRequest<{ sentAt: string; sender: Sender }>(baseUrl, path + '/sends', 'POST', undefined, true)
          setJustLogged(sent.sender)
          setMine((previous) => ({ sent: true, sentAt: sent.sentAt, rating: previous?.rating ?? null, commentIds: previous?.commentIds ?? [] }))
        })}>{mine?.sent ? 'Send logged' : 'Log send'}</button>
        {mine?.sentAt && <p className="muted">Sent {new Date(mine.sentAt).toLocaleDateString()}</p>}
        <div className="rating-row" role="group" aria-label="Rate this route">
          <span>Enjoyment</span>
          <div className="rating-stars">{[1, 2, 3, 4, 5].map((score) => <button className={`rating-star ${(mine?.rating ?? 0) >= score ? 'is-filled' : ''}`} key={score} aria-label={'Rate ' + score + ' out of 5'} aria-pressed={mine?.rating === score} disabled={busy || !mine} onClick={() => void mutate(async () => {
            await communityRequest(baseUrl, path + '/rating', 'PATCH', { score }, true)
            setMine((previous) => previous ? { ...previous, rating: score } : previous)
            const summary = await communityRequest<CommunityData>(baseUrl, path + '/community')
            setData((previous) => previous ? { ...previous, ratingAverage: summary.ratingAverage, ratingCount: summary.ratingCount, commentCount: summary.commentCount ?? previous.commentCount } : summary)
          })}><svg aria-hidden="true" viewBox="0 0 24 24" width="30" height="30"><path fill={(mine?.rating ?? 0) >= score ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.9-6.2-3.3-6.2 3.3 1.2-6.9-5-4.9 6.9-1z" /></svg></button>)}</div>
        </div>
      </>}
      <RouteSends key={problemId} baseUrl={baseUrl} problemId={problemId} justLogged={justLogged} />
      <h3>Comments</h3>
      {userId && <form onSubmit={(event) => { event.preventDefault(); void mutate(async () => {
        pendingComment.current ??= crypto.randomUUID()
        const added = await communityRequest<Comment>(baseUrl, path + '/comments', 'POST', { text: text.trim(), requestId: pendingComment.current }, true)
        setData((previous) => previous ? { ...previous, commentCount: added.commentCount ?? (previous.commentCount === undefined ? undefined : previous.commentCount + (previous.comments.some(comment => comment.id === added.id) ? 0 : 1)), comments: [added, ...previous.comments.filter((c) => c.id !== added.id)] } : previous)
        setMine((previous) => previous ? { ...previous, commentIds: [...new Set([...(previous.commentIds ?? []), added.id])] } : previous)
        setText(''); pendingComment.current = null
      }) }}>
        <label htmlFor={'comment-' + problemId}>Your comment</label>
        <textarea id={'comment-' + problemId} rows={3} maxLength={1000} value={text} disabled={busy} onChange={(e) => { setText(e.target.value); pendingComment.current = null }} />
        <button className="ghost" disabled={busy || !text.trim()}>Post comment</button>
      </form>}
      {!data.comments.length && <p className="muted">No comments yet.</p>}
      <div className="comments-list">{data.comments.map((c) => <article key={c.id}>
        {c.hasAuthorProfile ? <PublicProfileLink baseUrl={baseUrl} path={path + '/comments/' + encodeURIComponent(c.id) + '/author-profile'} name={c.author} /> : <strong>{c.author}</strong>} <time className="muted" dateTime={c.createdAt}>{new Date(c.createdAt).toLocaleDateString()}</time>
        {c.updatedAt && <span className="muted"> · Edited</span>}
        {editingId === c.id && userId && mine?.commentIds?.includes(c.id) ? <form onSubmit={(event) => {
          event.preventDefault()
          void mutate(async () => {
            const saved = await communityRequest<Comment>(baseUrl, path + '/comments/' + encodeURIComponent(c.id), 'PATCH', { text: editText.trim() }, true)
            setData((previous) => previous ? { ...previous, commentCount: saved.commentCount ?? previous.commentCount, comments: previous.comments.map((item) => item.id === c.id ? saved : item) } : previous)
            setEditingId(null); setEditText('')
          })
        }}>
          <label htmlFor={'edit-comment-' + c.id}>Edit your comment</label>
          <textarea id={'edit-comment-' + c.id} rows={3} maxLength={1000} autoFocus value={editText} disabled={busy} onChange={(e) => setEditText(e.target.value)} />
          <div className="comment-actions">
            <button className="primary small" disabled={busy || !editText.trim()}>Save comment</button>
            <button type="button" className="ghost small" disabled={busy} onClick={() => { setEditingId(null); setEditText('') }}>Cancel edit</button>
          </div>
        </form> : <p>{c.text}</p>}
        {userId && mine?.commentIds?.includes(c.id) && editingId !== c.id && <div className="comment-actions">
          {deletingId === c.id ? <>
            <span role="status">Delete this comment?</span>
            <button className="ghost small danger" disabled={busy} onClick={() => void mutate(async () => {
              const result = await communityRequest<{commentCount?: number}>(baseUrl, path + '/comments/' + encodeURIComponent(c.id), 'DELETE', undefined, true)
              setData((previous) => previous ? { ...previous, commentCount: result.commentCount ?? (previous.commentCount === undefined ? undefined : Math.max(0, previous.commentCount - (previous.comments.some(comment => comment.id === c.id) ? 1 : 0))), comments: previous.comments.filter((item) => item.id !== c.id) } : previous)
              setMine((previous) => previous ? { ...previous, commentIds: previous.commentIds?.filter((id) => id !== c.id) } : previous)
              setDeletingId(null)
            })}>Confirm delete</button>
            <button className="ghost small" disabled={busy} onClick={() => setDeletingId(null)}>Keep comment</button>
          </> : <>
            <button className="ghost small" disabled={busy} onClick={() => { setEditingId(c.id); setEditText(c.text); setDeletingId(null) }}>Edit comment</button>
            <button className="ghost small" disabled={busy} onClick={() => { setDeletingId(c.id); setEditingId(null) }}>Delete comment</button>
          </>}
        </div>}
      </article>)}</div>
      {data.nextCursor && <button className="ghost small" disabled={busy} onClick={() => void mutate(async () => {
        const next = await communityRequest<CommunityData>(baseUrl, path + '/community?cursor=' + encodeURIComponent(data.nextCursor!))
        if(userId){
          const activity=await communityRequest<MyActivity>(baseUrl,path+'/my-activity?commentIds='+encodeURIComponent(next.comments.map(c=>c.id).join(',')),'GET',undefined,true)
          setMine(previous=>previous?{...previous,commentIds:[...new Set([...(previous.commentIds??[]),...(activity.commentIds??[])])]}:activity)
        }
        setData((previous) => previous ? { ...previous, commentCount: next.commentCount ?? previous.commentCount, comments: [...new Map([...previous.comments, ...next.comments].map((c) => [c.id, c])).values()], nextCursor: next.nextCursor } : next)
      })}>More comments</button>}
    </>}
  </section>
}
