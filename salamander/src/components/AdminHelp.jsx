import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { API } from '../lib/api'
import { hasPermission } from '../lib/adminAccess'
import {
    NOTE_MAX,
    REPLY_MAX,
    STATUSES,
    adminStatusLabel,
    charactersLeft,
    fetchAdminHelpList,
    fetchAdminHelpMessage,
    formatHelpDate,
    sendAdminNote,
    sendAdminReply,
    sendAdminStatus,
    validateNoteText,
    validateReplyText,
} from '../lib/helpMessages'
import { NoAccess } from './AdminPage'

const FILTERS = ['all', ...STATUSES]

export default function AdminHelp({ admin, session }) {
    const token = session?.access_token
    const isAdmin = admin.state === 'admin'
    const canRead = isAdmin && hasPermission(admin.me, 'help.read')
    const canReply = isAdmin && hasPermission(admin.me, 'help.reply')
    const canNote = isAdmin && hasPermission(admin.me, 'help.notes')

    const [filter, setFilter] = useState('all')
    const [list, setList] = useState({ status: 'loading', items: [] })
    const [listKey, setListKey] = useState(0)
    const [selectedId, setSelectedId] = useState(null)
    const [detail, setDetail] = useState({ status: 'idle', message: null, notes: [] })
    const [detailKey, setDetailKey] = useState(0)
    const [replyText, setReplyText] = useState('')
    const [noteText, setNoteText] = useState('')
    const [busy, setBusy] = useState(false)
    const [feedback, setFeedback] = useState({ kind: '', text: '' })

    useEffect(() => {
        if (!token || !canRead) return
        let cancelled = false
        fetchAdminHelpList(API, token, filter).then((result) => {
            if (cancelled) return
            setList(
                result.ok && Array.isArray(result.data)
                    ? { status: 'ready', items: result.data }
                    : { status: 'error', items: [] }
            )
        })
        return () => {
            cancelled = true
        }
    }, [token, canRead, filter, listKey])

    useEffect(() => {
        if (!token || !canRead || !selectedId) return
        let cancelled = false
        fetchAdminHelpMessage(API, token, selectedId).then((result) => {
            if (cancelled) return
            setDetail(
                result.ok && result.data?.message
                    ? { status: 'ready', message: result.data.message, notes: result.data.notes || [] }
                    : { status: 'error', message: null, notes: [] },
            )
        })
        return () => {
            cancelled = true
        }
    }, [token, canRead, selectedId, detailKey])

    if (admin.state === 'loading') return <p>Loading...</p>
    if (!canRead) {
        return <NoAccess message="The admin tools are limited to admin accounts. If you think you should have access contact the person who runs Salamander." />
    }

    function chooseFilter(value) {
        setFilter(value)
        setList({ status: 'loading', items: [] })
    }

    function openMessage(id) {
        setSelectedId(id)
        setDetail({ status: 'loading', message: null, notes: [] })
        setReplyText('')
        setNoteText('')
        setFeedback({ kind: '', text: '' })
    }

    function closeMessage() {
        setSelectedId(null)
        setDetail({ status: 'idle', message: null, notes: [] })
        setReplyText('')
        setNoteText('')
        setFeedback({ kind: '', text: '' })
    }

    function refreshBoth() {
        setDetailKey((k) => k + 1)
        setListKey((k) => k + 1)
    }

    async function run(action, onSuccess) {
        if (busy) return
        setBusy(true)
        setFeedback({ kind: '', text: '' })
        const result = await action()
        setBusy(false)
        if (!result.ok) {
            setFeedback({ kind: 'error', text: result.error })
            return
        }
        onSuccess()
        refreshBoth()
    }
    
    function submitReply(event) {
        event.preventDefault()
        const { text, error } = validateReplyText(replyText)
        if (error) return setFeedback({ kind: 'error', text: error })
        run(() => sendAdminReply(API, token, selectedId, text), () => {
            setReplyText('')
            setFeedback({ kind: 'ok', text: 'Reply sent. The reader will see it in Settings.' })
        })
    }

    function submitNote(event) {
        event.preventDefault()
        const { text, error } = validateNoteText(noteText)
        if (error) return setFeedback({ kind: 'error', text: error })
        run(() => sendAdminNote(API, token, selectedId, text), () => {
            setNoteText('')
            setFeedback({ kind: 'ok', text: 'Note saved. Readers never see notes.' })
        })
    }

    function changeStatus(value) {
        if (!detail.message || value === detail.message.status) return
        run(() => sendAdminStatus(API, token, selectedId, value), () => 
            setFeedback({ kind: 'ok', text: `Status changed to ${adminStatusLabel(value)}.` }))
    }

    const message = detail.message

    return (
        <main className="admin-page">
            <header className="admin-header">
                <p><Link to="/admin">Back to Admin</Link></p>
                <h1>Help messages</h1>
            </header>

            <div className="admin-help-layout">
                <section aria-labelledby="inbox-heading" className="admin-help-inbox">
                    <h2 id="inbox-heading">Inbox</h2>
                    <label htmlFor="inbox-filter">Show</label>
                    <select id="inbox-filter" value={filter} onChange={(e) => chooseFilter(e.target.value)}>
                        {FILTERS.map((f) => (
                            <option key={f} value={f}>{f === 'all' ? 'All messages' : adminStatusLabel(f)}</option>
                        ))}
                    </select>

                    {list.status === 'loading' && <p>Loading...</p>}
                    {list.status === 'error' && <p className="help-error" role="alert">We couldn't load messages.</p>}
                    {list.status === 'ready' && list.items.length === 0 && <p className="help-note">No messages here.</p>}
                    {list.status === 'ready' && list.items.length > 0 && (
                        <ul className="help-list">
                            {list.items.map((m) => (
                                <li key={m.id}>
                                    <button
                                        type="button"
                                        className={`help-row${m.id === selectedId ? ' is-selected' : ''}`}
                                        aria-current={m.id === selectedId ? 'true' : undefined}
                                        onClick={() => openMessage(m.id)}
                                    >
                                        <span className="help-row-top">
                                            <strong>{m.subject}</strong>
                                            <span className="help-status">{adminStatusLabel(m.status)}</span>
                                        </span>
                                        <span className="help-when">{m.sender_label} · {formatHelpDate(m.created_at)}</span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>

                <section aria-labelledby="message-heading" className="admin-help-detail">
                    <div className="admin-help-detail-head">
                        <h2 id="message-heading">Message</h2>
                        {selectedId && <button type="button" onClick={closeMessage}>Close</button>}
                    </div>
                    {!selectedId && <p className="help-note">Choose a message from the inbox.</p>}
                    {selectedId && detail.status === 'loading' && <p>Loading...</p>}
                    {selectedId && detail.status === 'error' && <p className="help-error" role="alert">We couldn't load that message.</p>}

                    {message && (
                        <>
                            <h3>{message.subject}</h3>
                            <p className="help-when">From {message.sender_label} · {formatHelpDate(message.created_at)}</p>
                            <p className="help-text">{message.body}</p>

                            <div className="help-field">
                                <label htmlFor="status-select">Status</label>
                                <select
                                    id="status-select"
                                    value={message.status}
                                    disabled={!canReply || busy}
                                    onChange={(e) => changeStatus(e.target.value)}
                                >
                                    {STATUSES.map((s) => <option key={s} value={s}>{adminStatusLabel(s)}</option>)}
                                </select>
                            </div>

                            {feedback.text && (
                                <p className={feedback.kind === 'error' ? 'help-error' : 'help-notice'} role={feedback.kind === 'error' ? 'alert' : 'status'}>
                                    {feedback.text}
                                </p>
                            )}

                            {message.admin_reply && (
                                <div className="help-reply">
                                    <p className="help-when">Reply sent {formatHelpDate(message.replied_at)}</p>
                                    <p className="help-text">{message.admin_reply}</p>
                                </div>
                            )}

                            {canReply && (
                                <form onSubmit={submitReply} noValidate>
                                    <div className="help-field">
                                        <label htmlFor="reply-text">{message.admin_reply ? 'Send another reply' : 'Reply to the reader'}</label>
                                        <textarea id="reply-text" rows={5} value={replyText} onChange={(e) => setReplyText(e.target.value)} />
                                        <p className="help-count">{charactersLeft(replyText, REPLY_MAX)} characters left</p>
                                    </div>
                                    <button type="submit" disabled={busy}>Send reply</button>
                                </form>
                            )}

                            <h4>Internal notes <span className="help-when">(only admins see these)</span></h4>
                            {detail.notes.length === 0 && <p className="help-note">No notes yet.</p>}
                            {detail.notes.length > 0 && (
                                <ul className="help-list">
                                    {detail.notes.map((n) => (
                                        <li key={n.id} className="help-item">
                                            <p className="help-when">{n.author_label} ·  {formatHelpDate(n.created_at)}</p>
                                            <p className="help-text">{n.body}</p>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            {canNote && (
                                <form onSubmit={submitNote} noValidate>
                                    <div className="help-field">
                                        <label htmlFor="note-text">Add a note</label>
                                        <textarea id="note-text" rows={3} value={noteText} onChange={(e) => setNoteText(e.target.value)} />
                                        <p className="help-count">{charactersLeft(noteText, NOTE_MAX)} characters left</p>
                                    </div>
                                    <button type="submit" disabled={busy}>Save note</button>
                                </form>
                            )}
                        </>
                    )}
                </section>
            </div>
        </main>
    )
}