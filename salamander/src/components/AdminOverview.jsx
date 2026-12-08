import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { API } from '../lib/api'
import { hasPermission } from '../lib/adminAccess'
import {
  bestsellerNote,
  durationText,
  fetchOverview,
  glanceItems,
  levelLabel,
  relativeTime,
  runStatus,
  runSummary,
  sectionReady,
  sourceLabel,
  usageLine,
} from '../lib/overviewAdmin'
import { NoAccess } from './AdminPage'

const UNAVAILABLE = "This part couldn't load right now. The rest of the page is still correct."

export default function AdminOverview({ admin, session }) {
  const token = session?.access_token
  const canView = admin.state === 'admin' && hasPermission(admin.me, 'overview.read')

  const [state, setState] = useState({ status: 'loading', data: null, error: '' })
  const [loadedAt, setLoadedAt] = useState(() => new Date())
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    if (!token || !canView) return
    let cancelled = false
    fetchOverview(API, token).then((result) => {
      if (cancelled) return
      setLoadedAt(new Date())
      setState(
        result.ok
          ? { status: 'ready', data: result.data, error: '' }
          : { status: 'error', data: null, error: result.error },
      )
    })
    return () => {
      cancelled = true
    }
  }, [token, canView, refreshKey])

  function refresh() {
    setState((s) => ({ ...s, status: 'loading', error: '' }))
    setRefreshKey((k) => k + 1)
  }

  if (admin.state === 'loading') return <p>Loading...</p>
  if (!canView) {
    return <NoAccess message="The system overview is limited to admin accounts. If you think you should have access, contact the person who runs Salamander." />
  }

  const data = state.data
  const cards = glanceItems(data?.glance)
  const providers = sectionReady(data?.usage) ? data.usage.providers || [] : []
  const runs = sectionReady(data?.runs) ? data.runs.runs || [] : []
  const note = bestsellerNote(data?.bestsellers, loadedAt)

  return (
    <main className="admin-page">
      <header className="admin-header">
        <p><Link to="/admin">Back to Admin</Link></p>
        <div className="catalog-heading-row">
          <h1>System overview</h1>
          <button type="button" onClick={refresh} disabled={state.status === 'loading'}>
            {state.status === 'loading' ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </header>

      {state.status === 'loading' && !data && <p>Loading...</p>}
      {state.status === 'error' && <p className="help-error" role="alert">{state.error}</p>}

      {data && (
        <>
          <section aria-labelledby="ov-glance" className="overview-section">
            <h2 id="ov-glance">At a glance</h2>
            {sectionReady(data.glance) ? (
              <div className="overview-cards">
                {cards.map((c) => {
                  const body = (
                    <>
                      <span className="overview-label">{c.label}</span>
                      <strong className="overview-value">{c.value}</strong>
                      <span className="help-when">{c.hint}</span>
                    </>
                  )
                  const cls = `overview-card${c.attention ? ' needs-attention' : ''}`
                  return c.to && c.attention ? (
                    <Link key={c.key} to={c.to} className={cls}>{body}</Link>
                  ) : (
                    <div key={c.key} className={cls}>{body}</div>
                  )
                })}
              </div>
            ) : (
              <p className="help-note">{UNAVAILABLE}</p>
            )}
          </section>

          <section aria-labelledby="ov-usage" className="overview-section">
            <h2 id="ov-usage">API usage today</h2>
            <p className="help-note">Calls Salamander has made to each outside service since midnight UTC. Counts are approximate.</p>
            {sectionReady(data.usage) ? (
              <ul className="help-list">
                {providers.map((p) => (
                  <li key={p.provider} className="help-item">
                    <div className="help-item-head">
                      <strong>{p.label}</strong>
                      <span className={`help-status overview-level-${p.level}`}>{levelLabel(p.level)}</span>
                    </div>
                    <p className="overview-line">{usageLine(p)}</p>
                    {p.limit != null && (
                      <div
                        className="overview-bar"
                        role="progressbar"
                        aria-label={`${p.label} usage`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.min(p.percent ?? 0, 100)}
                      >
                        <div className={`overview-bar-fill overview-level-${p.level}`} style={{ width: `${Math.min(p.percent ?? 0, 100)}%` }} />
                      </div>
                    )}
                    <p className="help-when">
                      {p.failures} failed today · {p.week_calls} {p.week_calls === 1 ? 'call' : 'calls'} in the last {data.usage.days} days
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="help-note">{UNAVAILABLE}</p>
            )}
          </section>

          <section aria-labelledby="ov-best" className="overview-section">
            <h2 id="ov-best">Bestseller lists</h2>
            <p className={note.tone === 'warn' ? 'help-error' : 'help-note'}>{note.text}</p>
          </section>

          <section aria-labelledby="ov-runs" className="overview-section">
            <h2 id="ov-runs">Recent ingestion runs</h2>
            {sectionReady(data.runs) ? (
              runs.length === 0 ? (
                <p className="help-note">No runs recorded yet. The next scheduled refresh will appear here.</p>
              ) : (
                <ul className="help-list">
                  {runs.map((r) => (
                    <li key={r.id} className="help-item">
                      <div className="help-item-head">
                        <strong>{sourceLabel(r.source)}</strong>
                        <span className="help-status">{runStatus(r)}</span>
                      </div>
                      <p className="help-when">
                        {relativeTime(r.started_at, loadedAt)} · took {durationText(r.duration_seconds)}
                      </p>
                      {runSummary(r) && <p className="overview-line">{runSummary(r)}</p>}
                      {r.error && <p className="help-error">Error: {r.error}</p>}
                    </li>
                  ))}
                </ul>
              )
            ) : (
              <p className="help-note">{UNAVAILABLE}</p>
            )}
          </section>

          <p className="help-when">Updated {relativeTime(loadedAt.toISOString(), loadedAt)}. Press Refresh for the latest numbers.</p>
        </>
      )}
    </main>
  )
}