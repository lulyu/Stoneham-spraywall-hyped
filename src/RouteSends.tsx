import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { communityRequest } from './community'
export type Sender = { id: string; name: string }
type Page = { items: Sender[]; nextCursor?: string }
const unique = (items: Sender[]) => [...new Map(items.map(item => [item.id, item])).values()]

export default function RouteSends({ baseUrl, problemId, justLogged }: { baseUrl: string; problemId: string; justLogged?: Sender }) {
  const id = useId(), row = useRef<HTMLDivElement>(null), measure = useRef<HTMLSpanElement>(null)
  const [page, setPage] = useState<Page | null>(null)
  const [expanded, setExpanded] = useState(false), [overflow, setOverflow] = useState(false)
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [attempt, setAttempt] = useState(0)
  const pending = useRef(false), generation = useRef(0)
  const path = '/v1/problems/' + encodeURIComponent(problemId) + '/sends'
  useEffect(() => {
    const sequence = ++generation.current
    setBusy(true); setError(''); setPage(null); setExpanded(false)
    void communityRequest<Page>(baseUrl, path).then(value => { if (sequence === generation.current) setPage(value) })
      .catch(error => { if (sequence === generation.current) setError(error instanceof Error ? error.message : 'Could not load sends.') })
      .finally(() => { if (sequence === generation.current) setBusy(false) })
    return () => { generation.current++ }
  }, [baseUrl, path, attempt])
  const items = unique([...(justLogged ? [justLogged] : []), ...(page?.items ?? [])])
  const names = items.map(item => item.name).join(', ')
  useLayoutEffect(() => {
    const update = () => setOverflow(Boolean(row.current && measure.current && measure.current.getBoundingClientRect().width > row.current.clientWidth))
    update()
    const observer = new ResizeObserver(update)
    if (row.current) observer.observe(row.current)
    return () => observer.disconnect()
  }, [names])
  const more = overflow || Boolean(page?.nextCursor)
  return <section className="route-sends" aria-label="Logged sends">
    <div ref={row} className={`route-sends-row ${expanded ? 'is-expanded' : ''}`}>
      <span className="route-sends-measure-clip" aria-hidden="true"><span ref={measure} className="route-sends-measure"><strong>Logged sends:</strong> {names || 'No sends yet'}</span></span>
      <div id={id} className="route-sends-text"><strong>Logged sends:</strong>{' '}
        {names || (busy ? 'Loading…' : error ? 'Unavailable' : page?.nextCursor ? 'More results available' : 'No sends yet')}
      </div>
      {(more || expanded) && <button className="send-list-toggle" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(value => !value)}>{expanded ? 'Less' : 'More'}</button>}
    </div>
    {error && <p className="error-message" role="alert">{error} <button className="ghost small" disabled={busy} onClick={() => setAttempt(value => value + 1)}>Retry sends</button></p>}
    {expanded && page?.nextCursor && <button className="ghost small" disabled={busy} onClick={async () => {
      if (pending.current) return
      const sequence = generation.current
      pending.current = true; setBusy(true); setError('')
      try {
        const next = await communityRequest<Page>(baseUrl, path + '?cursor=' + encodeURIComponent(page.nextCursor!))
        if (sequence === generation.current) setPage(previous => ({ items: unique([...(previous?.items ?? []), ...next.items]), nextCursor: next.nextCursor }))
      } catch (error) { if (sequence === generation.current) setError(error instanceof Error ? error.message : 'Could not load more sends.') }
      finally { pending.current = false; if (sequence === generation.current) setBusy(false) }
    }}>{busy ? 'Loading…' : 'Load more sends'}</button>}
  </section>
}
