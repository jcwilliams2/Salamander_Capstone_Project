import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { API } from '../lib/api'
import { LandingBrand } from './Brand'

function formatWeek(iso) {
    const [y, m, d] = String(iso || '').split('-').map(Number)
    if (!y || !m || !d) return ''
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function Cover({ url, title }) {
    const [failed, setFailed] = useState(false)
    if (!url || failed) return <div className="landing-cover landing-cover-empty">{title}</div>
    return <img className="landing-cover" src={url} alt="" loading="lazy" onError={() => setFailed(true)} />
}

function BookCard({ book, rank }) {
    return (
        <li className="landing-card">
            <Link to={`/book/${book.id}`}>
                <div className="landing-cover-wrap">
                    <Cover url={book.cover_url} title={book.title} />
                    {rank != null && <span className="landing-rank" aria-label={`Rank ${rank}`}>#{rank}</span>}
                </div>
                <div className="landing-title">{book.title}</div>
                {book.author && <div className="landing-author">{book.author}</div>}
            </Link>
        </li>
    )
}

function LandingPage({ signedIn = false, onStudy }) {
    const [state, setState] = useState({ status: 'loading', data: null })

    useEffect(() => {
        let cancelled = false
        fetch(`${API}/landing`)
            .then(async (res) => {
                const data = await res.json().catch(() => null)
                if (!res.ok || !Array.isArray(data?.catalog) || !data?.nyt) throw new Error(`Unexepected response (${res.status})`)
                return { status: 'ready', data }
            })
            .catch((err) => {
                console.error('Failed to load landing page', err)
                return { status: 'error', data: null }
            })
            .then((next) => { if (!cancelled) setState(next) })
        return () => { cancelled = true }
    }, [])

    const { status, data} = state
    const lists = data?.nyt?.lists || []

    return (
        <div className="landing">
            <section className="landing-hero">
                <LandingBrand />
                <h1>A reading list that explains itself</h1>
                <p className="landing-lead">
                    Rate what you've read, keep track of what you're reading, 
                    and discover books beyond your usual shelf.
                </p>
                <p className="landing-actions">
                    {signedIn ? (
                        <Link className="landing-button" to="/">Go to your recommendations</Link>
                    ) : (
                        <>
                            <Link className="landing-button" to="/signup">Create a free account</Link>
                            <Link className="landing-button landing-button-secondary" to="/login">Log in</Link>
                        </>
                    )}
                    
                </p>

                {!signedIn && onStudy && (
                    <div className="landing-study">
                        <p>Salamander is also part of a university research study. Taking part is voluntary.</p>
                        <button type="button" className="landing-button landing-button-secondary" onClick={onStudy}>
                            Take part in the study
                        </button>
                    </div>
                )}
            </section>

            {status === 'loading' && <p style={{ color: 'var(--text-muted)' }}>Loading books...</p>}
            {status === 'error' && (
                <p role="alert" style={{ color: 'var(--text-muted)' }}>
                    We couldn't load the book showcase right now. You can still sign up or log in above.
                </p>
            )}

            {status === 'ready' && data.catalog.length > 0 && (
                <section aria-labelledby="landing-catalog">
                    <h2 id="landing-catalog">Today's picks from the catalog</h2>
                    <p className="landing-note">A new selection every day. Open any book to read more about it.</p>
                    <ul className="landing-grid">
                        {data.catalog.map((b) => <BookCard key={b.id} book={b} />)}
                    </ul>
                </section>
            )}

            {status === 'ready' && lists.length > 0 && (
                <section aria-labelledby="landing-nyt">
                    <h2 id="landing-nyt">New York Times Best Sellers</h2>
                    {lists.map((list) => (
                        <div key={list.list_name} className="landing-list">
                            <h3>
                                {list.label}
                                {formatWeek(list.published_date) && (
                                    <span className="landing-note"> · week of {formatWeek(list.published_date)}</span>
                                )}
                            </h3>
                            <ul className="landing-grid">
                                {list.books.map((b) => <BookCard key={`${list.list_name}-${b.id}`} book={b} rank={b.rank} />)}
                            </ul>
                        </div>
                    ))}
                    <p className="landing-attribution">
                        <a href="https://developer.nytimes.com" target="_blank" rel="noopener noreferrer">{data.nyt.attribution}</a>
                    </p>
                </section>
            )}
        </div>
    )
}

export default LandingPage