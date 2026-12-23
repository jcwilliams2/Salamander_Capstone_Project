import { API } from '../lib/api'
import { useState, useEffect } from 'react'
import VoteControls from './VoteControls'
import StatusSelector from './StatusSelector'
import BookLink from './BookLink'
import WhyButton from './WhyButton'
import { useSearchParams } from 'react-router-dom'

const PAGE_SIZE = 24

function Cover({ url, title }) {
    const [failed, setFailed] = useState(false)
    if (!url || failed) {
        return (
            <div style={{ height: '160px', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                No cover
            </div>
        )
    }
    return <img src={url} alt={title} onError={() => setFailed(true)} style={{ height: '160px' }} />
}

function BookGrid({ books, userId, showWhy }) {

    return (
        <div className="book-grid" style={{ textAlign: 'center' }}>
            {books.map((book) => (
                <div key={book.id}>
                    <BookLink id={book.id}>
                        <Cover url={book.cover_url} title={book.title} />
                        <div><strong>{book.title}</strong></div>
                    </BookLink>
                    <div>{book.author}</div>
                    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', marginTop: '9px', gap: '8px', flexWrap: 'wrap' }}>
                        <VoteControls userId={userId} bookId={book.id} initialVote={book.vote} />
                        <StatusSelector userId={userId} bookId={book.id} initialStatus={book.status} />
                    </div>
                    {showWhy && <WhyButton userId={userId} bookId={book.id} />}
                </div>
            ))}
        </div>
    )
}

function Pager({ page, totalPages, onGo }) {
    return (
        <div style={{ margin: '16px 0' }}>
            <button onClick={() => onGo(page - 1)} disabled={page <= 1}>Previous</button>
            <span style={{ margin: '0 12px' }}>Page {page} of {totalPages}</span>
            <button onClick={() => onGo(page + 1)} disabled={page >= totalPages}>Next</button>
        </div>
    )
}

function GenreChips({ options, selected, onToggle, onClear }) {
    const [open, setOpen] = useState(() => !(typeof window !== 'undefined' && window.matchMedia?.('(max-width: 600px)').matches))
    if (options.length === 0) return null
    return (
        <div style={{ margin: '3px 0 27px' }}>
            <details className="genre-filter" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
                <summary>Filter by genre{selected.length > 0 ? ` (${selected.length} selected)` : ''}</summary>
                <div
                    role="group"
                    aria-label="Filter by genre"
                    className="genre-chips"
                    style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'center' }}
                >
                    {options.map(({ genre, count }) => {
                        const active = selected.includes(genre)
                        return (
                            <button
                                key={genre}
                                type="button"
                                className="genre-chip"
                                aria-pressed={active}
                                onClick={() => onToggle(genre)}
                                style={{ 
                                    padding: '4px 12px',
                                    borderRadius: '999px',
                                    cursor: 'pointer',
                                    border: active ? '2px solid var(--primary)' : '1px solid var(--border)',
                                    background: active ? 'var(--primary)' : 'transparent',
                                    color: active ? 'var(--text-on-primary)' : 'inherit',
                                    fontWeight: active ? 600 : 400,
                                }}
                            >
                                {active ? '✓ ' : ''}{genre} ({count})
                            </button>
                        )
                    })}
                </div>
            </details>
            {selected.length > 0 && (
                <p style={{ marginTop: '12px' }}>
                    Filtering by: <strong>{selected.join(', ')}</strong>{' '}
                    <button type="button" onClick={onClear}>Clear filters</button>
                </p>
            )}
        </div>
    )
}

function IsbnForm({ userId, onAdded }) {
    const [value, setValue] = useState('')
    const [state, setState] = useState({ phase: 'idle', message: '' })

    function submit(e) {
        e.preventDefault()
        const isbn = value.trim()
        if (!isbn || state.phase === 'adding') return
        setState({ phase: 'adding', message: '' })
        fetch(`${API}/catalog/request`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ user_id: userId, isbn }),
        })
            .then(async (res) => {
                const data = await res.json().catch(() => ({}))
                if (!res.ok) throw new Error(data.detail || 'Request failed')
                return data
            })
            .then((data) => {
                if (data.status === 'added' || data.status === 'exists') {
                    setState({ phase: 'added', message: '' })
                    onAdded(data.book?.title)
                } else {
                    setState({ phase: 'failed', message: data.message || "We couldn't add that book." })
                }
            })
            .catch((err) => setState({ phase: 'failed', message: err.message }))
    }

    return (
        <form onSubmit={submit} style={{ margin: '12px 0' }}>
            <label>
                Know the ISBN? {' '}
                <input
                    type="text"
                    inputMode="numeric"
                    placeholder="10 or 13 digits"
                    aria-label="ISBN"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    style={{ padding: '4px 8px', marginRight: '8px' }}
                />
            </label>
            <button type="submit" disabled={!value.trim() || state.phase === 'adding' || state.phase === 'added'}>
                {state.phase === 'adding' ? 'Adding...' : 'Add by ISBN'}
            </button>
            {state.phase === 'adding' && <p>Adding this book. It can take a few seconds...</p>}
            {state.phase === 'added' && <p>Added. Updating your results...</p>}
            {state.phase === 'failed' && <p style={{ color: 'var(--danger)' }}>{state.message}</p>}
        </form>
    )
}

function RequestPrompt({ query, userId, auto, onAdded }) {
    const [state, setState] = useState({ phase: auto ? 'looking' : 'idle', candidates: [], busyIsbn: null, message: '' })

    function fetchCandidates(signal) {
        fetch(`${API}/catalog/lookup?q=${encodeURIComponent(query)}`, { signal })
            .then((res) => res.json())
            .then((data) => {
                const list = Array.isArray(data.candidates) ? data.candidates : (data.candidate ? [data.candidate] : [])
                setState({ phase: list.length ? 'found' : 'none', candidates: list, busyIsbn: null, message: '' })
            })
            .catch((err) => {
                if (err.name === 'AbortError') return
                console.error('Catalog lookup failed', err)
                setState({ phase: 'none', candidates: [], busyIsbn: null, message: "We couldn't reach the other sources right now." })
            })
    }

    function lookup() {
        setState((prev) => ({ ...prev, phase: 'looking' }))
        fetchCandidates()
    }

    useEffect(() => {
        if (!auto) return
        const controller = new AbortController()
        fetchCandidates(controller.signal)
        return () => controller.abort()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [query, auto])

    function confirm(candidate) {
        setState((prev) => ({ ...prev, phase: 'adding', busyIsbn: candidate.isbn, message: '' }))
        fetch(`${API}/catalog/request`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ user_id: userId, isbn: candidate.isbn }),
        })
            .then(async (res) => {
                const data = await res.json().catch(() => ({}))
                if (!res.ok) throw new Error(data.detail || 'Request failed')
                return data
            })
            .then((data) => {
                if (data.status === 'added' || data.status === 'exists') {
                    setState((prev) => ({ ...prev, phase: 'added' }))
                    onAdded(data.book?.title)
                } else {
                    setState((prev) => ({ ...prev, phase: 'failed', message: data.message || "We couldn't add that book." }))
                }
            })
            .catch((err) => setState((prev) => ({ ...prev, phase: 'failed', message: err.message })))
    }

    const { phase, candidates, busyIsbn, message } = state
    if (phase === 'dismissed') return null
    if (phase === 'idle') {
        return (
            <p style={{ margin: '16px 0' }}>
                Not the book you wanted?{' '}
                <button type="button" onClick={() => lookup()}>Check other sources</button>
            </p>
        )
    }
    if (phase === 'looking') return <p style={{ fontStyle: 'italic' }}>Checking other sources...</p>
    if (phase === 'none') {
        return (
            <div style={{ margin: '16px auto', maxWidth: '640px', textAlign: 'center' }}>
                <p>
                    {message || (auto
                        ? `We checked other sources and didn't find a match for "${query}".`
                        : 'No other matches found elsewhere.'
                    )}
                </p>
                <IsbnForm userId={userId} onAdded={onAdded} />
            </div>
        )
    }

    return (
        <div style={{ border: '1px solid var(--border)', borderRadius: '8px', padding: '16px', maxWidth: '640px', margin: '16px auto', textAlign: 'center' }}>
            <p>
                {auto
                    ? "This book isn't in the Salamander catsalog yet. We found matches elsewhere. Which one would you like to add?"
                    : "We found other books matching your search that aren't in the catalog yet. Add the one you meant."}
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', justifyContent: 'center', marginTop: '16px' }}>
                {candidates.map((c) => (
                    <div key={c.isbn} style={{ flex: '1 1 140px', maxWidth: '170px', marginBottom: '8px' }}>
                        <Cover url={c.cover_url} title={c.title} />
                        <div style={{ margin: '5px auto 2px' }}><strong>{c.title}</strong></div>
                        <div style={{ marginBottom: '6px' }}>{c.author}</div>
                        <button type="button" disabled={phase === 'adding' || phase === 'added'} onClick={() => confirm(c)}>
                            {phase === 'adding' && busyIsbn === c.isbn ? 'Adding...' : 'Add to catalog'}
                        </button>
                    </div>
                ))}
            </div>
            {phase === 'adding' && <p>Adding this book. It can take a few seconds...</p>}
            {phase === 'added' && <p>Added. Updating your results...</p>}
            {phase === 'failed' && <p style={{ color: 'var(--danger)' }}>{message}</p>}
            <div style={{ marginTop: '16px' }}>
                <p style={{ marginBottom: 0 }}>Still not the one?</p>
                <IsbnForm userId={userId} onAdded={onAdded} />
            </div>
            {(phase === 'found' || phase === 'failed') && (
                <button type="button" style={{ marginTop: '12px' }} onClick={() => setState((prev) => ({ ...prev, phase: 'dismissed' }))}>
                    No thanks
                </button>
            )}
        </div>
    )
}

function CatalogPage({ userId, showWhy }) {
    const [params, setParams] = useSearchParams()
    const query = params.get('q') ?? ''
    const page = Math.max(1, Number.parseInt(params.get('page'), 10) || 1)
    const selected = params.getAll('genre')
    const [search, setSearch] = useState({ q: '', items: [], failed: false })
    const [browse, setBrowse] = useState({ page: 0, items: [], total: 0, failed: false })
    const [genreOptions, setGenreOptions] = useState([])
    const [filtered, setFiltered] = useState({ key: '', items: [], total: 0, failed: false })
    const [refresh, setRefresh] = useState(0)

    function update(changes) {
        setParams((prev) => {
            const next = new URLSearchParams(prev)
            if ('q' in changes) {
                if (changes.q) next.set('q', changes.q)
                    else next.delete('q')
            }
            if ('page' in changes) {
                if (changes.page > 1) next.set('page', String(changes.page))
                else next.delete('page')
            }
            if ('genres' in changes) {
                next.delete('genre')
                changes.genres.forEach((g) => next.append('genre', g))
            }
            return next
        }, { replace: true })
    }

    const trimmed = query.trim()
    const searching = trimmed.length >= 2
    const filtering = selected.length > 0
    const searchReady = searching && search.q === trimmed
    const browseReady = browse.page === page
    const totalPages = Math.max(1, Math.ceil(browse.total / PAGE_SIZE))
    const filterKey = `${selected.join(',')}|${searching ? trimmed : ''}|${page}`
    const filterReady = filtering && filtered.key === filterKey
    const filterPages = Math.max(1, Math.ceil(filtered.total / PAGE_SIZE))

    useEffect(() => {
        fetch(`${API}/catalog/genres`)
            .then((res) => res.json())
            .then((data) => setGenreOptions(Array.isArray(data.genres) ? data.genres : []))
            .catch((err) => console.error('Genre list failed', err))
    }, [])

    useEffect(() => {
        if (trimmed.length < 2 || filtering) return

        const controller = new AbortController()
        const timer = setTimeout(() => {
            fetch(`${API}/catalog/search?q=${encodeURIComponent(trimmed)}&user_id=${userId}`, { signal: controller.signal })
                .then((res) => res.json())
                .then((data) => 
                    setSearch({ q: trimmed, items: Array.isArray(data.results) ? data.results : [], failed: false })
                )
                .catch((err) => {
                    if (err.name === 'AbortError') return
                    console.error('Catalog search failed', err)
                    setSearch({ q: trimmed, items: [], failed: true })
                })
        }, 700)
        
        return () => {
            clearTimeout(timer)
            controller.abort()
        }
    }, [trimmed, userId, filtering, refresh])

    useEffect(() => {
        if (!filtering) return

        const controller = new AbortController()
        const key = filterKey
        const timer = setTimeout(() => {
            const params = new URLSearchParams({
                genres: selected.join(","),
                q: searching ? trimmed : '',
                page,
                page_size: PAGE_SIZE,
                user_id: userId,
            })
            fetch(`${API}/catalog/filter?${params}`, { signal: controller.signal })
                .then((res) => res.json())
                .then((data) => 
                    setFiltered({
                        key,
                        items: Array.isArray(data.results) ? data.results : [],
                        total: data.total ?? 0,
                        failed: false,
                    })
                )
                .catch((err) => {
                    if (err.name === 'AbortError') return
                    console.error('Catalog filter failed', err)
                    setFiltered({ key, items: [], total: 0, failed: true })
                })
        }, searching ? 700 : 0)

        return () => {
            clearTimeout(timer)
            controller.abort()
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filterKey, userId])

    useEffect(() => {
        const controller = new AbortController()
        fetch(`${API}/catalog/browse?page=${page}&page_size=${PAGE_SIZE}&user_id=${userId}`, { signal: controller.signal })
            .then((res) => res.json())
            .then((data) =>
                setBrowse({
                    page,
                    items: Array.isArray(data.results) ? data.results : [],
                    total: data.total ?? 0,
                    failed: false,
                })
            )
            .catch((err) => {
                if (err.name === 'AbortError') return
                console.error('Catalog browse failed', err)
                setBrowse((prev) => ({ ...prev, page, items: [], failed: true }))
            })
        return () => controller.abort()
    }, [page, userId])

    function goToPage(next) {
        update({ page: next })
        window.scrollTo(0, 0)
    }

    function toggleGenre(genre) {
        const next = selected.includes(genre) ? selected.filter((g) => g !== genre) : [...selected, genre]
        update({ genres: next, page: 1 })
    }

    function clearGenres(){
        update({ genres: [], page: 1 })
    }

    function handleQuery(e) {
        update(filtering ? { q: e.target.value, page: 1 } : { q: e.target.value })
    }

    return (
        <div>
            <h2>Catalog</h2>
            <input
                type="search"
                placeholder="Search by title or author"
                aria-label="Search the catalog"
                value={query}
                onChange={handleQuery}
                className="catalog-search"
                style={{ padding: '8px', marginBottom: '16px', marginTop: '3px' }}
            />

            <GenreChips options={genreOptions} selected={selected} onToggle={toggleGenre} onClear={clearGenres} />

            {filtering ? (
                <>
                    {!filterReady && <p>Filtering...</p>}
                    {filterReady && filtered.failed && <p style={{ color: 'var(--danger)' }}>Couldn't apply the filter. Please try again.</p>}
                    {filterReady && !filtered.failed && filtered.items.length === 0 && (
                        <p>No books match {selected.join(' or ')}{searching ? ` for "${trimmed}"` : ''}.</p>
                    )}
                    {filterReady && !filtered.failed && <BookGrid books={filtered.items} userId={userId} showWhy={showWhy} />}
                    <Pager page={page} totalPages={filterPages} onGo={goToPage} />
                </>
            ) : searching ? (
                <>
                    {!searchReady && <p>Searching...</p>}
                    {searchReady && search.failed && <p style={{ color: 'var(--danger)' }}>Search failed. Please try again.</p>}
                    {searchReady && !search.failed && search.items.length === 0 && <p>No books found for "{trimmed}".</p>}
                    {searchReady && !search.failed && <BookGrid books={search.items} userId={userId} showWhy={showWhy} />}
                    {searchReady && !search.failed && (
                        <RequestPrompt
                            key={`${trimmed}|${search.items.length === 0}`}
                            query={trimmed}
                            userId={userId}
                            auto={search.items.length === 0}
                            onAdded={(title) => { if (title) update({ q: title }); setRefresh((r) => r + 1) }}
                        />
                    )}
                </>
            ) : (
                <>
                    {!browseReady && <p>Loading catalog...</p>}
                    {browseReady && browse.failed && <p style={{ color: 'var(--danger)' }}>Couldn't load the catalog. Please try again.</p>}
                    {browseReady && !browse.failed && <BookGrid books={browse.items} userId={userId} showWhy={showWhy} />}
                    <Pager page={page} totalPages={totalPages} onGo={goToPage} />
                </>
            )}
        </div>
    )
}

export default CatalogPage