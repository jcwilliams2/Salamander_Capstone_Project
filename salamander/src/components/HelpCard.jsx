import { useEffect, useState } from 'react'
import { API } from '../lib/api'
import {
    BODY_MAX,
    MAX_OPEN_PER_USER,
    SUBJECT_MAX,
    canSendMore,
    charactersLeft,
    fetchMyHelpMessages,
    formatHelpDate,
    readerStatusLabel,
    sendHelpMessage,
    validateHelpForm,
} from '../lib/helpMessages'

const EMPTY_FORM = { subject: '', body: '' }

export default function HelpCard({ token }) {
    const [form, setForm] = useState(EMPTY_FORM)
    const [errors, setErrors] = useState({})
    const [notice, setNotice] = useState('')
    const [problem, setProblem] = useState('')
    const [sending, setSending] = useState(false)
    const [mine, setMine] = useState({ status: 'loading', messages: [] })
    const [reloadKey, setReloadKey] = useState(0)

    useEffect(() => {
        if (!token) return
        let cancelled = false
        fetchMyHelpMessages(API, token).then((result) => {
            if (cancelled) return
            setMine(
                result.ok && Array.isArray(result.data)
                    ? { status: 'ready', messages: result.data }
                    : { status: 'error', messages: [] },
            )
        })
        return () => {
            cancelled = true
        }
    }, [token, reloadKey])

    const roomToSend = mine.status !== 'ready' || canSendMore(mine.messages)

    function change(field, value) {
        setForm((prev) => ({ ...prev, [field]: value }))
        setErrors((prev) => ({ ...prev, [field]: undefined }))
        setNotice('')
        setProblem('')
    }

    async function handleSubmit(event) {
        event.preventDefault()
        if (sending) return
        const { clean, errors: found } = validateHelpForm(form)
        if (Object.keys(found).length > 0) {
            setErrors(found)
            return
        }
        setSending(true)
        setProblem('')
        const result = await sendHelpMessage(API, token, clean)
        setSending(false)
        if (!result.ok) {
            if (Object.keys(result.fieldErrors).length > 0) setErrors(result.fieldErrors)
            else setProblem(result.error)
            return
        }
        setForm(EMPTY_FORM)
        setErrors({})
        setNotice("Thanks, we got your message. Replies will show up here.")
        setReloadKey((k) => k + 1)
    }

    return (
        <section className="help-card" aria-label="Help">
            <form onSubmit={handleSubmit} noValidate>
                <div className="help-field">
                    <label htmlFor="help-subject">Subject</label>
                    <input
                        id="help-subject"
                        type="text"
                        value={form.subject}
                        maxLength={SUBJECT_MAX + 50}
                        onChange={(e) => change('subject', e.target.value)}
                        aria-invalid={errors.subject ? 'true' : undefined}
                        aria-describedby={errors.subject ? 'help-subject-error' : undefined}
                    />
                    {errors.subject && <p id="help-subject-error" className="help-error" role="alert">{errors.subject}</p>}
                </div>

                <div className="help-field">
                    <label htmlFor="help-body">Message</label>
                    <textarea
                        id="help-body"
                        rows={5}
                        value={form.body}
                        onChange={(e) => change('body', e.target.value)}
                        aria-invalid={errors.body ? 'true' : undefined}
                        aria-describedby={errors.body ? 'help-body-error help-body-count' : 'help-body-count'}
                    />
                    <p id="help-body-count" className="help-count">
                        {charactersLeft(form.body, BODY_MAX)} characters left
                    </p>
                    {errors.body && <p id="help-body-error" className="help-error" role="alert">{errors.body}</p>}
                </div>

                {problem && <p className="help-error" role="alert">{problem}</p>}
                {notice && <p className="help-notice" role="status">{notice}</p>}
                {!roomToSend && (
                    <p className="help-note">
                        You have {MAX_OPEN_PER_USER} open messages. Please wait for a reply before sending another.
                    </p>
                )}

                <button type="submit" disabled={sending || !roomToSend}>
                    {sending ? 'Sending...' : 'Send message'}
                </button>
            </form>

            <h4>Your messages</h4>
            {mine.status === 'loading' && <p>Loading...</p>}
            {mine.status === 'error' && <p className="help-error" role="alert">We couldn't load your messages.</p>}
            {mine.status === 'ready' && mine.messages.length === 0 && (
                <p className="help-note">You haven't sent any messages yet.</p>
            )}
            {mine.status === 'ready' && mine.messages.length > 0 && (
                <ul className="help-list">
                    {mine.messages.map((m) => (
                        <li key={m.id} className="help-item">
                            <div className="help-item-head">
                                <strong>{m.subject}</strong>
                                <span className="help-status">{readerStatusLabel(m.status)}</span>
                            </div>
                            <p className="help-when">Sent {formatHelpDate(m.created_at)}</p>
                            <p className="help-text">{m.body}</p>
                            {m.admin_reply && (
                                <div className="help-reply">
                                    <p className="help-when">Reply, {formatHelpDate(m.replied_at)}</p>
                                    <p className="help-text">{m.admin_reply}</p>
                                </div>
                            )}
                        </li>
                    ))}
                </ul>
            )}
        </section>
    )
}