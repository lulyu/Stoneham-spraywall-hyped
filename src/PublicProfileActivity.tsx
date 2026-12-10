import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { communityRequest } from './community'
type Entry = { id: string; name: string; grade: string; familyId?: string; version?: number }
type Page = { items: Entry[]; nextCursor?: string }
const merge = (before: Entry[], after: Entry[]) => [...new Map([...before, ...after].map(item => [item.id, item])).values()]

export default function PublicProfileActivity({ baseUrl, path, section }: { baseUrl: string; path: string; section: 'sends' | 'routes' }) {
  const id = useId(), sequence = useRef(0), pending = useRef(false)
  const [page, setPage] = useState<Page>({ items: [] })
  const [expanded, setExpanded] = useState(false), [busy, setBusy] = useState(true), [error, setError] = useState(''), [reload, setReload] = useState(0)
  const url = path + (path.includes('?') ? '&' : '?') + 'section=' + section
  useEffect(() => {
    const generation = ++sequence.current
    setPage({ items: [] }); setExpanded(false); setBusy(true); setError('')
    void communityRequest<Page>(baseUrl, url).then(value => { if (sequence.current === generation) setPage(value) })
      .catch(error => { if (sequence.current === generation) setError(error instanceof Error ? error.message : 'Could not load activity.') })
      .finally(() => { if (sequence.current === generation) setBusy(false) })
    return () => { sequence.current++ }
  }, [baseUrl, url, reload])
  const families = new Map<string, Entry>()
  for (const item of page.items) {
    const key = item.familyId || item.id, previous = families.get(key)
    if (!previous || (item.version || 1) > (previous.version || 1)) families.set(key, item)
  }
  const items = section === 'routes' ? [...families.values()] : page.items
  const text = useRef<HTMLParagraphElement>(null)
  const [overflow, setOverflow] = useState(false), [visibleLinks, setVisibleLinks] = useState(0)
  const itemKey = JSON.stringify(items)
  useLayoutEffect(() => {
    const element = text.current
    if (!element) return
    const measure = () => {
      const lineHeight = parseFloat(getComputedStyle(element).lineHeight)
      const bottom = element.getBoundingClientRect().top + lineHeight * 2
      setOverflow(element.scrollHeight > lineHeight * 2 + 1)
      setVisibleLinks(expanded ? element.querySelectorAll('a').length : [...element.querySelectorAll('a')].filter(link => [...link.getClientRects()].some(rect => rect.top < bottom - 1)).length)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [itemKey, expanded])
  const title = section === 'sends' ? 'Sends' : 'Routes'
  return <section className="public-profile-activity" aria-label={title}>
    <div className="public-profile-activity-heading"><h3>{title}</h3>
      {(overflow || page.nextCursor || expanded) && <button className="profile-activity-toggle" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(value => !value)}>{expanded ? 'Less' : 'More'}</button>}
    </div>
    {busy && !page.items.length && <p className="muted" role="status">Loading {section}…</p>}
    {error && <p className="error-message" role="alert">{error} <button className="ghost small" disabled={busy} onClick={() => setReload(value => value + 1)}>Retry {section}</button></p>}
    {!busy && !error && !page.items.length && <p className="muted">{page.nextCursor ? 'More activity available.' : section === 'sends' ? 'No sends logged yet.' : 'No routes set yet.'}</p>}
    <p ref={text} id={id} className={`public-profile-route-links ${expanded ? 'is-expanded' : ''}`}>{items.map((item, index) => <span key={item.id} aria-hidden={!expanded && index >= visibleLinks ? true : undefined}>
      {index > 0 && ', '}<a tabIndex={!expanded && index >= visibleLinks ? -1 : undefined} href={import.meta.env.BASE_URL + '?route=' + encodeURIComponent(item.id)} title={item.name + ' (' + item.grade + ')'}>{item.name} <span className="profile-route-grade">({item.grade})</span></a>
    </span>)}</p>
    {expanded && page.nextCursor && <button className="ghost small" disabled={busy} onClick={async () => {
      if (pending.current) return
      const generation = sequence.current
      pending.current = true; setBusy(true); setError('')
      try {
        const next = await communityRequest<Page>(baseUrl, url + '&cursor=' + encodeURIComponent(page.nextCursor!))
        if (next.nextCursor && next.nextCursor === page.nextCursor) throw new Error('Could not advance activity. Please retry.')
        if (sequence.current === generation) setPage(previous => ({ items: merge(previous.items, next.items), nextCursor: next.nextCursor }))
      } catch (error) { if (sequence.current === generation) setError(error instanceof Error ? error.message : 'Could not load more activity.') }
      finally { pending.current = false; if (sequence.current === generation) setBusy(false) }
    }}>{busy ? 'Loading…' : 'Load more ' + section}</button>}
  </section>
}
