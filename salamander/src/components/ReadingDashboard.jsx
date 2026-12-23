import { API } from '../lib/api'
import { useState, useEffect } from 'react'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LabelList, PieChart, Pie, Cell } from 'recharts'
import GoalPace from './GoalPace'
import ReadingLog from './ReadingLog'
import MonthCard from './MonthCard'
import CurrentlyReading from './CurrentlyReading'

const RECENT_PLACEMENT = 'top'

const BAR = 'var(--primary)'
const INK = 'var(--text)'
const INK_2 = 'var(--text-muted)'
const GRID = 'var(--border)'

const axisTick = { fill: INK_2, fontSize: 12 }
const hoverCursor = { fill: 'var(--text)', fillOpacity: 0.08 }

const tooltipProps = {
    cursor: hoverCursor,
    contentStyle: { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text)' },
    labelStyle: { color: 'var(--text)' },
    itemStyle: { color: 'var(--text)' },
}

function RecentCover({ url, title }) {
    const [failed, setFailed] = useState(false)
    if (!url || failed) {
        return (
            <div style={{ height: '180px', width: '120px', border: `1px solid ${GRID}`, borderRadius: '4px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: INK_2, fontSize: '0.85em' }}>
                No cover
            </div>
        )
    }
    return (
        <img
            src={url}
            alt={title}
            onError={() => setFailed(true)}
            style={{ height: '180px', width: '120px', objectFit: 'cover', borderRadius: '4px', boxShadow: '0 2px 8px var(--shadow)' }}
        />
    )
}

function RecentReads({ userId, refreshKey = 0 }) {
    const [books, setBooks] = useState([])

    useEffect(() => {
        const controller = new AbortController()
        fetch(`${API}/recent-finished/${userId}?limit=3`, { signal: controller.signal })
            .then((res) => {
                if (!res.ok) throw new Error(`Unexpected response (${res.status})`)
                    return res.json()
            })
            .then((data) => setBooks(Array.isArray(data?.books) ? data.books : []))
            .catch((err) => {
                if (err.name === 'AbortError') return
                console.error('Failed to load recent reads', err)
                setBooks([])
            })
        return () => controller.abort()
    }, [userId, refreshKey])

    if (books.length === 0) return null

    return (
        <section style={{ maxWidth: '720px', margin: '24px auto 0', textAlign: 'center' }}>
            <h3 style={{ margin: 0 }}>Recently finished</h3>
            <div style={{ display: 'flex', gap: '28px', justifyContent: 'center', flexWrap: 'wrap', marginTop: '16px' }}>
                {books.map((b) => (
                    <div key={b.id} style={{ width: '140px' }}>
                        <div style={{ display: 'flex', justifyContent: 'center' }}>
                            <RecentCover url={b.cover_url} title={b.title} />
                        </div>
                        <div style={{ marginTop: '8px', fontWeight: 600, color: INK, fontSize: '0.9em' }}>{b.title}</div>
                        <div style={{ color: INK_2, fontSize: '0.85em' }}>{b.author}</div>
                        <div style={{ color: INK_2, fontSize: '0.8em' }}>
                            {new Date(b.finished_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                        </div>
                    </div>
                ))}
            </div>
        </section>
    )
}

function monthName(year, month) {
    return new Date(year, month, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' })
}

function shortMonth(year, month) {
    return new Date(year, month, 1).toLocaleString('en-US', { month: 'short', year: '2-digit' })
}

function yearData(dates) {
    const now = new Date()
    const out = []
    for (let i = 11; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
        out.push({ y: d.getFullYear(), m: d.getMonth(), label: shortMonth(d.getFullYear(), d.getMonth()), count: 0 })
    }
    dates.forEach((dt) => {
        const row = out.find((r) => r.y === dt.getFullYear() && r.m === dt.getMonth())
        if (row) row.count += 1
    })
    return out
}

function monthData(dates, year, month) {
    const days = new Date(year, month + 1, 0).getDate()
    const out = Array.from({ length: days }, (_, i) => ({ label: String(i + 1), count: 0 }))
    dates.forEach((dt) => {
        if (dt.getFullYear() === year && dt.getMonth() === month) out[dt.getDate() - 1].count += 1
    })
    return out
}

function Tile ({ label, value, color }) {
    return (
        <div style={{ border: `1px solid ${GRID}`, boxShadow: color ? `inset 0 4px 0 ${color}` : 'none', borderRadius: '8px', padding: '12px 16px', minWidth: '110px' }}>
            <div style={{ fontSize: '1.9em', fontWeight: 600, color: INK }}>{value}</div>
            <div style={{ fontSize: '0.85em', color: INK_2 }}>{label}</div>
        </div>
    )
}

function DataTable({ columns, rows }) {
    return (
        <details style={{ marginTop: '8px', fontSize: '0.85em', color: INK_2 }}>
            <summary style={{ cursor: 'pointer' }}>View as table</summary>
            <table style={{ margin: '8px auto', borderCollapse: 'collapse' }}>
                <thead>
                    <tr>
                        {columns.map((c) => (
                            <th key={c.key} style={{ padding: '4px 12px', textAlign: 'left', borderBottom: `1px solid ${GRID}` }}>{c.label}</th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {rows.map((r, i) => (
                        <tr key={i}>
                            {columns.map((c) => (
                                <td key={c.key} style={{ padding: '4px 12px', textAlign: 'left' }}>{r[c.key]}</td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
        </details>
    )
}

const SLICE_OPACITY = [1, 0.8, 0.62, 0.46, 0.32]

function GenreDonut({ genres }) {
    const sorted = [...genres].sort((a, b) => b.count - a.count)
    const total = sorted.reduce((sum, g) => sum + g.count, 0)
    if (total === 0) return null

    const slices = sorted.slice(0, 5).map((g, i) => ({ name: g.genre, value: g.count, fill: 'var(--primary)', opacity: SLICE_OPACITY[i] }))
    const otherCount = sorted.slice(5).reduce((sum, g) => sum + g.count, 0)
    if (otherCount > 0) slices.push({ name: 'Other', value: otherCount, fill: 'var(--text-muted)', opacity: 0.55 })
    const percent = (value) => Math.round((value / total) * 100)

    return (
        <div>
            <div style={{ textAlign: 'center', color: INK_2, fontSize: '0.85em' }}>Genre mix (top genres)</div>
            <ResponsiveContainer width="100%" height={190}>
                <PieChart>
                    <Pie data={slices} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="95%" stroke="var(--surface)" strokeWidth={2} isAnimationActive={false}>
                        {slices.map((s) => <Cell key={s.name} fill={s.fill} fillOpacity={s.opacity} />)}
                    </Pie>
                    <Tooltip {...tooltipProps} formatter={(value, name) => [`${value} (${percent(value)}%)`, name]} />
                </PieChart>
            </ResponsiveContainer>
            <ul style={{ listStyle: 'none', padding: 0, margin: '4px 0 0', fontSize: '0.85em', color: INK_2 }}>
                {slices.map((s) => (
                    <li key={s.name} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '2px 0' }}>
                        <span style={{ width: '10px', height: '10px', borderRadius: '2px', background: s.fill, opacity: s.opacity, flex: '0 0 auto' }} />
                        <span style={{ flex: 1 }}>{s.name}</span>
                        <span>{percent(s.value)}%</span>
                    </li>
                ))}
            </ul>
        </div>
    )
}

function ChartSection({ title, subtitle, children }) {
    return (
        <section style={{ maxWidth: '720px', margin: '32px auto 0', textAlign: 'left' }}>
            <h3 style={{ margin: 0 }}>{title}</h3>
            <p style={{ margin: '4px 0 12px', color: INK_2, fontSize: '0.9em' }}>{subtitle}</p>
            {children}
        </section>
    )
}

const smallButton = (active) => ({
    padding: '4px 12px',
    borderRadius: '6px',
    border: `1px solid ${active ? BAR : GRID}`,
    background: active ? BAR : 'transparent',
    color: active ? 'var(--text-on-primary)' : INK_2,
    cursor: 'pointer',
})

function RangeToggle({ view, onChange }) {
    return (
        <div role="group" aria-label="Time range" style={{ display: 'inline-flex', gap: '4px' }}>
            {[['year', 'Year'], ['month', 'Month']].map(([key, label]) => (
                <button key={key} onClick={() => onChange(key)} aria-pressed={view === key} style={smallButton(view === key)}>
                    {label}
                </button>
            ))}
        </div>
    )
}

function ReadingDashboard({ userId, showGoal = true }) {
    const [state, setState] = useState({ loading: true, stats: null, failed: false })
    const [view, setView] = useState('year')
    const [refreshKey, setRefreshKey] = useState(0)
    const [cursor, setCursor] = useState(() => {
        const now = new Date()
        return { y: now.getFullYear(), m: now.getMonth() }
    })

    useEffect(() => {
        const controller = new AbortController()
        fetch(`${API}/reading-stats/${userId}`, { signal: controller.signal })
            .then((res) => {
                if (!res.ok) throw new Error(`Unexpected response (${res.status})`)
                return res.json()
            })
            .then((stats) => setState({ loading: false, stats, failed: false }))
            .catch((err) => {
                if (err.name === 'AbortError') return
                console.error('Failed to load reading stats', err)
                setState({ loading: false, stats: null, failed: true })
            })
        return () => controller.abort()
    }, [userId, refreshKey])

    const { loading, stats, failed } = state

    if (loading) return <p>Loading your reading history...</p>
    if (failed || !stats) return <p style={{ color: 'var(--danger)' }}>Couldn't load your reading history. Please try again.</p>

    const { status_counts: s, vote_counts: v } = stats
    const genres = stats.genres || []
    const logged = s.finished + s.reading + s.dnf + s.want_to_read

    const dates = (stats.finished_at || []).map((iso) => new Date(iso)).filter((d) => !Number.isNaN(d.getTime()))

    const now = new Date()
    const thisMonthIndex = now.getFullYear() * 12 + now.getMonth()
    const cursorIndex = cursor.y *12 + cursor.m
    const earliest = dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : null
    const earliestIndex = earliest ? earliest.getFullYear() * 12 + earliest.getMonth() : thisMonthIndex
    const canGoBack = cursorIndex > earliestIndex
    const canGoForward = cursorIndex < thisMonthIndex

    function shiftMonth(delta) {
        setCursor(({ y, m }) => {
            const d = new Date(y, m + delta, 1)
            return { y: d.getFullYear(), m: d.getMonth()}
        })
    }

    const isMonthView = view === 'month'
    const narrowScreen = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(max-width: 600px)').matches)
    const chartData = isMonthView ? monthData(dates, cursor.y, cursor.m) : yearData(dates)
    const total = chartData.reduce((sum, r) => sum + r.count, 0)
    const heading = monthName(cursor.y, cursor.m)
    const tableRows = isMonthView
        ? chartData.filter((r) => r.count > 0).map((r) => ({ label: `${new Date(cursor.y, cursor.m, 1).toLocaleString('en-US', { month: 'short' })} ${r.label}`, count: r.count }))
        : chartData
    const goalCard = showGoal ? <GoalPace userId={userId} refreshKey={refreshKey} /> : null
    const logCard = showGoal
        ? <ReadingLog userId={userId} onSaved={() => setRefreshKey((k) => k + 1)} />
        : null
    const monthCard = showGoal ? <MonthCard userId={userId} refreshKey={refreshKey} /> : null

    return (
        <div>
            <h2>Reading History</h2>

            {logged === 0 ? (
                <>
                    {goalCard}
                    <p>No reading history yet. Set a book's status from Recommendations or the Catalog and your stats will show up here.</p>
                </>
            ) : (
                <>
                    <CurrentlyReading userId={userId} refreshKey={refreshKey} />
                    {RECENT_PLACEMENT === 'top' && <RecentReads userId={userId} refreshKey={refreshKey} />}
                    <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap', marginTop: '25px' }}>
                        <Tile label="Finished" value={s.finished} color="var(--status-finished)" />
                        <Tile label="Reading" value={s.reading} color="var(--status-reading)" />
                        <Tile label="Want to Read" value={s.want_to_read} color="var(--status-want)" />
                        <Tile label="Did not Finish" value={s.dnf} color="var(--status-dnf)" />
                        <Tile label="Liked" value={v.up} color="var(--success)" />
                        <Tile label="Disliked" value={v.down} color="var(--danger)" />
                    </div>

                    <div style={{ maxWidth: '720px', margin: '0 auto' }}>{goalCard}{monthCard}{logCard}</div>

                    <ChartSection
                        title="What you read"
                        subtitle="Genres across books you've finished, are reading, or didn't finish."
                    >
                        {genres.length === 0 ? (
                            <p>No genre data yet.</p>
                        ) : (
                            <>
                                <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap', alignItems: 'center' }}>
                                    <div style={{ flex: '2 1 340px', minWidth: 0 }}>
                                        <ResponsiveContainer width="100%" height={Math.max(160, genres.length * 36)}>
                                            <BarChart data={genres} layout="vertical" margin={{ top: 4, right: 32, bottom: 4, left: 8 }}>
                                                <XAxis type="number" hide />
                                                <YAxis type="category" dataKey="genre" width={120} tick={{ fill: INK_2, fontSize: 13 }} axisLine={false} tickLine={false} />
                                                <Tooltip {...tooltipProps} formatter={(value) => [value, 'Books']} />
                                                <Bar dataKey="count" fill={BAR} radius={[0, 4, 4, 0]} barSize={16} isAnimationActive={false}>
                                                    <LabelList dataKey="count" position="right" style={{ fill: INK_2, fontSize: 12 }} />
                                                </Bar>
                                            </BarChart>
                                        </ResponsiveContainer>
                                    </div>
                                    <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                                        <GenreDonut genres={genres} />
                                    </div>
                                </div>
                                <DataTable
                                    columns={[{ key: 'genre', label: 'Genre' }, { key: 'count', label: 'Books' }]}
                                    rows={genres}
                                />
                            </>
                        )}
                    </ChartSection>

                    <ChartSection
                        title="Books finished over time"
                        subtitle={isMonthView
                            ? `${total} finished in ${heading}, by day.`
                            : `${total} finished in the last 12 months, by month.`}
                    >
                        <div style={{ display: 'flex', flexWrap: 'wrap', marginBottom: '8px', alignItems: 'center', gap: '8px' }}>
                            <RangeToggle view={view} onChange={setView} />
                            {isMonthView && (
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                                    <button onClick={() => shiftMonth(-1)} disabled={!canGoBack} aria-label="Previous month" style={{ ...smallButton(false), opacity: canGoBack ? 1 : 0.4, cursor: canGoBack ? 'pointer' : 'default' }}>‹</button>
                                    <span style={{ minWidth: '130px', textAlign: 'center', color: INK }}>{heading}</span>
                                    <button onClick={() => shiftMonth(1)} disabled={!canGoForward} aria-label="Next month" style={{ ...smallButton(false), opacity: canGoForward ? 1 : 0.4, cursor: canGoForward ? 'pointer' : 'default' }}>›</button>
                                </div>
                            )}
                        </div>

                        <ResponsiveContainer width="100%" height={240}>
                            <BarChart data={chartData} margin={{ top: 8, right: 8, bottom: 4, left: 0 }}>
                                <CartesianGrid vertical={false} stroke={GRID} />
                                <XAxis dataKey="label" interval={narrowScreen ? 'preserveStartEnd' : 0} minTickGap={isMonthView ? 8 : 14} tick={axisTick} axisLine={false} tickLine={false} />
                                <YAxis allowDecimals={false} domain={[0, (max) => Math.max(max, 1)]} tick={axisTick} axisLine={false} tickLine={false} width={28} />
                                <Tooltip
                                    {...tooltipProps}
                                    formatter={(value) => [value, 'Finished']}
                                    labelFormatter={(label) => (isMonthView ? `${new Date(cursor.y, cursor.m, 1).toLocaleString('en-US', { month: 'short' })} ${label}` : label)}
                                />
                                <Bar dataKey="count" fill={BAR} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
                            </BarChart>
                        </ResponsiveContainer>
                        {total === 0 && <p style={{ color: INK_2, fontSize: '0.9em' }}>No books finished in this period.</p>}
                        <DataTable
                            columns={[{ key: 'label', label: isMonthView ? 'Day' : 'Month' }, { key: 'count', label: 'Finished' }]}
                            rows={tableRows}
                        />
                    </ChartSection>
                    {RECENT_PLACEMENT === 'bottom' && <RecentReads userId={userId} refreshKey={refreshKey} />}
                </>
            )}
        </div>
    )
}

export default ReadingDashboard