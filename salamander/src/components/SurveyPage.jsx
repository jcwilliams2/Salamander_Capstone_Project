import { API } from '../lib/api'
import { Fragment, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { loadDraft, saveDraft, clearDraft } from '../lib/surveyDraft'
import { ALL_ITEMS, EVALUATION_ITEMS, ITEM_IDS, PROFILE_ITEMS, scaleFor } from '../lib/surveyItems'


function shuffled(list) {
    const copy = [...list]
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[copy[i], copy[j]] = [copy[j], copy[i]]
    }
    return copy
}

function RecsReminder({ books }) {
    const list = (books || []).filter((b) => b.id)
    if (list.length === 0) return null
    return (
        <details className="survey-recs">
            <summary>Look at my recommendations again ({list.length})</summary>
            <ul className="survey-recs-strip">
                {list.map((b) => (
                    <li key={b.id}>
                        {b.cover_url
                            ? <img src={b.cover_url} alt="" loading="lazy" />
                            : <div className="survey-recs-nocover">No cover</div>}
                        <span className="t">{b.title}</span>
                        <span className="a">{b.author}</span>
                    </li>
                ))}
            </ul>
        </details>
    )
}

function SurveyPage({ userId, recommendations = [] }) {
    const [progress, setProgress] = useState(null)
    const [draft] = useState(() => loadDraft(userId, ITEM_IDS))
    const [items] = useState(() => (draft ? draft.order.map((id) => ALL_ITEMS.find((item) => item.id === id)) : [...shuffled(EVALUATION_ITEMS), ...PROFILE_ITEMS]))
    const [answers, setAnswers] = useState(() => draft?.answers ?? {})
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [done, setDone] = useState(false)

    useEffect(() => {
        fetch(`${API}/study/progress/${userId}`)
            .then((res) => res.json())
            .then(setProgress)
            .catch((err) => {
                console.error('Failed to load survey progress', err)
                setProgress({ failed: true })
            })
    }, [userId])

    useEffect(() => {
        saveDraft(userId, items.map((item) => item.id), answers)
    }, [userId, items, answers])

    async function submit(e) {
        e.preventDefault()
        setBusy(true)
        setError('')
        try {
            const res = await fetch(`${API}/study/survey`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ user_id: userId, answers }),
            })
            const data = await res.json().catch(() => ({}))
            if (!res.ok) throw new Error(data.detail || 'Could not submit your answers.')
            clearDraft(userId)
            setDone(true)
        } catch (err) {
            setError(err.message)
        } finally {
            setBusy(false)
        }
    }

    if (!progress) return <p>Loading...</p>
    if (progress.failed) return <p style={{ color: 'var(--danger)' }}>We couldn't load the survey. Please refresh the page.</p>

    if (done || progress.survey_done) {
        return (
            <div style={{ maxWidth: '640px', margin: '32px auto', textAlign: 'center' }}>
                <h2>Thank you</h2>
                <p>Your responses have been recorded and your session is complete. You can now close this page.</p>
            </div>
        )
    }

    if (progress.rated < progress.required) {
        return (
            <div style={{ maxWidth: '640px', margin: '32px auto', textAlign: 'center' }}>
                <h2>Almost there</h2>
                <p>
                    Please mark {progress.required - progress.rated} more book
                    {progress.required - progress.rated === 1 ? '' : 's'} before the survey, using the vote buttons on
                    the books you see.
                </p>
                <Link to="/">Back to my recommendations</Link>
            </div>
        )
    }

    const complete = Object.keys(answers).length === items.length

    return (
        <form onSubmit={submit} className="survey-form">
            <h2 style={{ textAlign: 'center' }}>A few questions</h2>
            <p>
                Think about the books recommended to you in this app. For each statement, choose how much you agree.
                There are no right or wrong answers.
            </p>
            <RecsReminder books={recommendations} />
            <p className="field-hint survey-saved-note">Your answers are saved on this device while you work, so you can leave this page and come back.</p>

            {items.map((item, index) =>(
                <Fragment key={item.id}>
                    {item.id === PROFILE_ITEMS[0].id && (
                        <div className="survey-profile-intro">
                            <h3>About your reading</h3>
                            <p>These last questions are about you, not the app. Choose the answer that fits you best.</p>
                        </div>
                    )}
                    <fieldset className="survey-item">
                        <legend>{index + 1}. {item.text}</legend>
                        <div className="likert">
                            {scaleFor(item).map((label, i) => (
                                <label key={label} className="likert-option">
                                    <input
                                        type="radio"
                                        name={item.id}
                                        value={i + 1}
                                        checked={answers[item.id] === i + 1}
                                        onChange={() => setAnswers((prev) => ({ ...prev, [item.id]: i + 1}))}
                                    />{' '}
                                    {label}
                                </label>
                            ))}
                        </div>
                    </fieldset>
                </Fragment>
            ))}

            {error && <p style={{ color: 'var(--danger)' }}>{error}</p>}
            <div style={{ textAlign: 'center' }}>
                <button type="submit" className="survey-submit" disabled={!complete || busy}>
                    {busy ? 'Submitting...' : 'Submit'}
                </button>
                {!complete && <p>{items.length - Object.keys(answers).length} questions left</p>}
            </div>
        </form>
    )
}

export default SurveyPage