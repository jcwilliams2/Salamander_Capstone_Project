import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { API } from '../lib/api'
import { hasPermission } from '../lib/adminAccess'
import {
  AUTHOR_MAX,
  COVER_MAX,
  DESCRIPTION_MAX,
  TITLE_MAX,
  buildEdit,
  canSave,
  changedLabels,
  cleanQuery,
  fetchCatalogBook,
  fetchCatalogList,
  formFromBook,
  resultsSummary,
  saveCatalogBook,
  savedMessage,
  totalPages,
} from '../lib/catalogAdmin'
import { charactersLeft } from '../lib/helpMessages'
import { NoAccess } from './AdminPage'

export default function AdminCatalog({ admin, session }) {
  const token = session?.access_token
  const canEdit = admin.state === 'admin' && hasPermission(admin.me, 'catalog.edit')

  const [query, setQuery] = useState('')
  const [submitted, setSubmitted] = useState('')
  const [page, setPage] = useState(1)
  const [list, setList] = useState({ status: 'loading', items: [], total: 0 })
  const [listKey, setListKey] = useState(0)
  const [selectedId, setSelectedId] = useState(null)
  const [detail, setDetail] = useState({ status: 'idle', book: null })
  const [form, setForm] = useState(formFromBook(null))
  const [fieldErrors, setFieldErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState({ kind: '', text: '' })

  useEffect(() => {
    if (!token || !canEdit) return
    let cancelled = false
    fetchCatalogList(API, token, { q: submitted, page }).then((result) => {
      if (cancelled) return
      setList(
        result.ok && Array.isArray(result.data?.results)
          ? { status: 'ready', items: result.data.results, total: result.data.total ?? 0 }
          : { status: 'error', items: [], total: 0 },
      )
    })
    return () => {
      cancelled = true
    }
  }, [token, canEdit, submitted, page, listKey])

  useEffect(() => {
    if (!token || !canEdit || !selectedId) return
    let cancelled = false
    fetchCatalogBook(API, token, selectedId).then((result) => {
      if (cancelled) return
      if (result.ok && result.data?.id) {
        setDetail({ status: 'ready', book: result.data })
        setForm(formFromBook(result.data))
      } else {
        setDetail({ status: 'error', book: null })
      }
    })
    return () => {
      cancelled = true
    }
  }, [token, canEdit, selectedId])

  if (admin.state === 'loading') return <p>Loading...</p>
  if (!canEdit) {
    return <NoAccess message="The catalog tools are limited to admin and editor accounts. If you think you should have access, contact the person who runs Salamander." />
  }

  const book = detail.book
  const edit = book ? buildEdit(book, form) : null
  const pages = totalPages(list.total)

  function search(event) {
    event.preventDefault()
    setSubmitted(cleanQuery(query))
    setPage(1)
    setList({ status: 'loading', items: [], total: 0 })
  }

  function goToPage(next) {
    setPage(next)
    setList((l) => ({ ...l, status: 'loading' }))
  }

  function openBook(id) {
    setSelectedId(id)
    setDetail({ status: 'loading', book: null })
    setFieldErrors({})
    setFeedback({ kind: '', text: '' })
  }

  function closeBook() {
    setSelectedId(null)
    setDetail({ status: 'idle', book: null })
    setFieldErrors({})
    setFeedback({ kind: '', text: '' })
  }

  function setField(name, value) {
    setForm((f) => ({ ...f, [name]: value }))
    setFieldErrors((e) => ({ ...e, [name === 'tags' ? 'genre_tags' : name]: undefined }))
    setFeedback({ kind: '', text: '' })
  }

  function reset() {
    setForm(formFromBook(book))
    setFieldErrors({})
    setFeedback({ kind: '', text: '' })
  }

  async function save(event) {
    event.preventDefault()
    if (busy || !book) return
    if (Object.keys(edit.errors).length > 0) {
      setFieldErrors(edit.errors)
      setFeedback({ kind: 'error', text: 'Please fix the highlighted fields.' })
      return
    }
    if (edit.changed.length === 0) {
      setFeedback({ kind: 'ok', text: 'No changes to save.' })
      return
    }
    setBusy(true)
    setFeedback({ kind: '', text: '' })
    const result = await saveCatalogBook(API, token, selectedId, edit.changes)
    setBusy(false)
    if (!result.ok) {
      setFieldErrors(result.fieldErrors || {})
      setFeedback({ kind: 'error', text: result.error })
      return
    }
    if (result.data?.book) {
      setDetail({ status: 'ready', book: result.data.book })
      setForm(formFromBook(result.data.book))
    }
    setFieldErrors({})
    setFeedback({ kind: 'ok', text: savedMessage(result.data) })
    setListKey((k) => k + 1)
  }

  const fieldError = (name) =>
    fieldErrors[name] ? <p className="help-error" role="alert" id={`err-${name}`}>{fieldErrors[name]}</p> : null

  return (
    <main className="admin-page">
      <header className="admin-header">
        <p><Link to="/admin">Back to Admin</Link></p>
        <h1>Manage catalog</h1>
      </header>

      <div className="admin-help-layout">
        <section aria-labelledby="catalog-search-heading" className="admin-help-inbox">
          <h2 id="catalog-search-heading">Find a book</h2>
          <form onSubmit={search} role="search">
            <label htmlFor="catalog-q">Title, author, or ISBN</label>
            <input id="catalog-q" type="search" value={query} maxLength={100} onChange={(e) => setQuery(e.target.value)} />
            <button type="submit">Search</button>
          </form>

          {list.status === 'loading' && <p>Loading...</p>}
          {list.status === 'error' && <p className="help-error" role="alert">We couldn't load the catalog.</p>}
          {list.status === 'ready' && (
            <>
              <p className="help-note">{resultsSummary(list.total, submitted)}</p>
              {list.items.length > 0 && (
                <ul className="help-list">
                  {list.items.map((b) => (
                    <li key={b.id}>
                      <button
                        type="button"
                        className={`help-row${b.id === selectedId ? ' is-selected' : ''}`}
                        aria-current={b.id === selectedId ? 'true' : undefined}
                        onClick={() => openBook(b.id)}
                      >
                        <strong>{b.title}</strong>
                        <span className="help-when">{b.author} · {b.isbn}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {pages > 1 && (
                <div className="catalog-pager">
                  <button type="button" disabled={page <= 1} onClick={() => goToPage(page - 1)}>Previous</button>
                  <span className="help-when">Page {page} of {pages}</span>
                  <button type="button" disabled={page >= pages} onClick={() => goToPage(page + 1)}>Next</button>
                </div>
              )}
            </>
          )}
        </section>

        <section aria-labelledby="catalog-edit-heading" className="admin-help-detail">
          <div className="catalog-heading-row">
            <h2 id="catalog-edit-heading">Edit book</h2>
            {selectedId && <button type="button" onClick={closeBook}>Close</button>}
          </div>
          {!selectedId && <p className="help-note">Search for a book, then choose it to edit.</p>}
          {selectedId && detail.status === 'loading' && <p>Loading...</p>}
          {selectedId && detail.status === 'error' && <p className="help-error" role="alert">We couldn't load that book.</p>}

          {book && (
            <form onSubmit={save} noValidate>
              <p className="help-when">ISBN {book.isbn} (can't be changed) · source: {book.source_tier || 'unknown'}</p>
              {book.cover_url && <img className="catalog-cover" src={book.cover_url} alt={`Cover of ${book.title}`} />}

              <div className="help-field">
                <label htmlFor="cat-title">Title</label>
                <input id="cat-title" value={form.title} maxLength={TITLE_MAX + 50} onChange={(e) => setField('title', e.target.value)} />
                {fieldError('title')}
              </div>
              <div className="help-field">
                <label htmlFor="cat-author">Author</label>
                <input id="cat-author" value={form.author} maxLength={AUTHOR_MAX + 50} onChange={(e) => setField('author', e.target.value)} />
                {fieldError('author')}
              </div>
              <div className="help-field">
                <label htmlFor="cat-description">Description</label>
                <textarea id="cat-description" rows={8} value={form.description} onChange={(e) => setField('description', e.target.value)} />
                <p className="help-count">{charactersLeft(form.description, DESCRIPTION_MAX)} characters left</p>
                {fieldError('description')}
              </div>
              <div className="help-field">
                <label htmlFor="cat-tags">Genre tags (separate with commas)</label>
                <input id="cat-tags" value={form.tags} onChange={(e) => setField('tags', e.target.value)} />
                {fieldError('genre_tags')}
              </div>
              <div className="help-field">
                <label htmlFor="cat-cover">Cover link (https)</label>
                <input id="cat-cover" value={form.cover_url} maxLength={COVER_MAX + 50} onChange={(e) => setField('cover_url', e.target.value)} />
                {fieldError('cover_url')}
              </div>
              <div className="help-field">
                <label htmlFor="cat-pages">Pages</label>
                <input id="cat-pages" inputMode="numeric" value={form.page_count} onChange={(e) => setField('page_count', e.target.value)} />
                {fieldError('page_count')}
              </div>

              {edit.changed.length > 0 && (
                <p className="help-note">
                  Unsaved changes: {changedLabels(edit.changes).join(', ')}.
                  {edit.reembed && ' Saving will rebuild this book\'s search data, which can take a few seconds.'}
                </p>
              )}
              {feedback.text && (
                <p className={feedback.kind === 'error' ? 'help-error' : 'help-notice'} role={feedback.kind === 'error' ? 'alert' : 'status'}>
                  {feedback.text}
                </p>
              )}
              <div className="catalog-actions">
                <button type="submit" disabled={busy || !canSave(edit)}>{busy ? 'Saving...' : 'Save changes'}</button>
                <button type="button" onClick={reset} disabled={busy || !canSave(edit)}>Discard changes</button>
              </div>
              <p className="help-when">Every save is recorded in the admin audit log (which fields changed, not the text).</p>
            </form>
          )}
        </section>
      </div>
    </main>
  )
}