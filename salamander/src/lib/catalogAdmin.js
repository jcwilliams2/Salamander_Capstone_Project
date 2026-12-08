import { apiRequest, cleanLine, cleanText } from './helpMessages.js'

export const TITLE_MAX = 300
export const AUTHOR_MAX = 300
export const DESCRIPTION_MIN = 50
export const DESCRIPTION_MAX = 10000
export const TAGS_MAX = 12
export const TAG_MAX = 40
export const COVER_MAX = 500
export const PAGES_MAX = 10000
export const PAGE_SIZE = 25
export const QUERY_MAX = 100

export const EDITABLE = ['title', 'author', 'description', 'genre_tags', 'cover_url', 'page_count']
export const EMBED_FIELDS = ['title', 'description']

export const FIELD_LABELS = {
  title: 'Title',
  author: 'Author',
  description: 'Description',
  genre_tags: 'Genre tags',
  cover_url: 'Cover link',
  page_count: 'Pages',
}

const FORM_TO_FIELD = {
    title: 'title',
    author: 'author',
    description: 'description',
    tags: 'genre_tags',
    cover_url: 'cover_url',
    page_count: 'page_count',
}

export function cleanTags(value) {
  const parts = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : []
  const out = []
  for (const raw of parts) {
    if (typeof raw !== 'string') continue
    const tag = cleanLine(raw).toLowerCase()
    if (tag && !out.includes(tag)) out.push(tag)
  }
  return out
}

export function tagsToText(tags) {
  return Array.isArray(tags) ? tags.join(', ') : ''
}

export function formFromBook(book) {
  return {
    title: book?.title ?? '',
    author: book?.author ?? '',
    description: book?.description ?? '',
    tags: tagsToText(book?.genre_tags),
    cover_url: book?.cover_url ?? '',
    page_count: book?.page_count == null ? '' : String(book.page_count),
  }
}

export function validateCatalogForm(form) {
  const f = form || {}
  const clean = {}
  const errors = {}

  const title = cleanLine(f.title)
  if (!title) errors.title = "The title can't be empty."
  else if (title.length > TITLE_MAX) errors.title = `The title must be ${TITLE_MAX} characters or fewer.`
  else clean.title = title

  const author = cleanLine(f.author)
  if (!author) errors.author = "The author can't be empty."
  else if (author.length > AUTHOR_MAX) errors.author = `The author must be ${AUTHOR_MAX} characters or fewer.`
  else clean.author = author

  const description = cleanText(f.description).replace(/[ \t]+/g, ' ')
  if (description.length < DESCRIPTION_MIN) errors.description = `The description needs at least ${DESCRIPTION_MIN} characters.`
  else if (description.length > DESCRIPTION_MAX) errors.description = `The description must be ${DESCRIPTION_MAX} characters or fewer.`
  else clean.description = description

  const tags = cleanTags(f.tags)
  if (tags.some((t) => t.length > TAG_MAX)) errors.genre_tags = `Each tag must be ${TAG_MAX} characters or fewer.`
  else if (tags.length > TAGS_MAX) errors.genre_tags = `Use ${TAGS_MAX} tags or fewer.`
  else clean.genre_tags = tags

  const cover = typeof f.cover_url === 'string' ? f.cover_url.trim() : ''
  if (!cover) clean.cover_url = null
  else if (cover.length > COVER_MAX) errors.cover_url = `The cover link must be ${COVER_MAX} characters or fewer.`
  else if (!cover.startsWith('https://') || /\s/.test(cover)) errors.cover_url = 'The cover link must start with https:// and have no spaces.'
  else clean.cover_url = cover

  const pagesText = typeof f.page_count === 'string' ? f.page_count.trim() : ''
  if (!pagesText) clean.page_count = null
  else if (!/^\d+$/.test(pagesText)) errors.page_count = 'Pages must be a whole number.'
  else {
    const pages = Number(pagesText)
    if (pages < 1 || pages > PAGES_MAX) errors.page_count = `Pages must be between 1 and ${PAGES_MAX}.`
    else clean.page_count = pages
  }

  return { clean, errors }
}

function same(a, b) {
  if (Array.isArray(a) || Array.isArray(b)) return JSON.stringify(a ?? []) === JSON.stringify(b ?? [])
  return (a ?? null) === (b ?? null)
}

export function diffChanges(book, clean) {
  const changes = {}
  for (const key of EDITABLE) {
    if (key in clean && !same(clean[key], book?.[key])) changes[key] = clean[key]
  }
  return changes
}

export function willReembed(changes) {
  return EMBED_FIELDS.some((f) => f in (changes || {}))
}

export function buildEdit(book, form) {
  const original = formFromBook(book)
  const touched = Object.keys(FORM_TO_FIELD)
    .filter((key) => (form?.[key] ?? '') !== original[key])
    .map((key) => FORM_TO_FIELD[key])
  const { clean, errors: allErrors } = validateCatalogForm(form)
  const errors = {}
  for (const field of touched) if (field in allErrors) errors[field] = allErrors[field]
  const changes = {}
  for (const [field, value] of Object.entries(diffChanges(book, clean))) {
    if (touched.includes(field)) changes[field] = value
  }
  return { changes, errors, reembed: willReembed(changes), changed: Object.keys(changes), touched }
}

export function canSave(edit) {
  return !!edit && (edit.changed.length > 0 || Object.keys(edit.errors).length > 0)
}

export function changedLabels(changes) {
  return EDITABLE.filter((k) => k in (changes || {})).map((k) => FIELD_LABELS[k])
}

export function cleanQuery(value) {
  return cleanLine(typeof value === 'string' ? value : '').slice(0, QUERY_MAX)
}

export function totalPages(total, pageSize = PAGE_SIZE) {
  const n = Number(total)
  if (!Number.isFinite(n) || n <= 0) return 1
  return Math.max(1, Math.ceil(n / pageSize))
}

export function resultsSummary(total, query) {
  const n = Number.isFinite(Number(total)) ? Number(total) : 0
  const books = `${n} ${n === 1 ? 'book' : 'books'}`
  return query ? `${books} match "${query}"` : `${books} in the catalog`
}

export function savedMessage(data) {
  if (!data || !Array.isArray(data.changed) || data.changed.length === 0) return 'No changes to save.'
  return data.re_embedded ? 'Saved. Search data was rebuilt for this book.' : 'Saved.'
}

export function catalogError(status, data) {
  const detail = data && typeof data === 'object' ? data.detail : null
  if (status === 401) return { message: 'Please log in again.', fields: {} }
  if (status === 403) return { message: "You don't have access to do that.", fields: {} }
  if (status === 404) return { message: 'That book could not be found.', fields: {} }
  if (status === 422 && detail && typeof detail === 'object' && !Array.isArray(detail)) {
    const fields = {}
    for (const [key, value] of Object.entries(detail)) if (typeof value === 'string') fields[key] = value
    const first = Object.values(fields)[0]
    if (first) return { message: first, fields }
  }
  if (status === 502 && typeof detail === 'string') return { message: detail, fields: {} }
  if (status >= 500) return { message: 'Something went wrong on our side. Please try again.', fields: {} }
  return { message: "That didn't work. Please try again.", fields: {} }
}

async function request(apiBase, token, method, path, body, fetchImpl) {
  const result = await apiRequest(apiBase, token, method, path, body, fetchImpl)
  if (result.ok || result.status === 0) return result
  const e = catalogError(result.status, result.data)
  return { ...result, error: e.message, fieldErrors: e.fields }
}

export const fetchCatalogList = (apiBase, token, { q = '', page = 1 } = {}, f) => {
  const params = new URLSearchParams({ page: String(page), page_size: String(PAGE_SIZE) })
  const term = cleanQuery(q)
  if (term) params.set('q', term)
  return request(apiBase, token, 'GET', `/admin/catalog?${params.toString()}`, undefined, f)
}

export const fetchCatalogBook = (apiBase, token, id, f) =>
  request(apiBase, token, 'GET', `/admin/catalog/${encodeURIComponent(id)}`, undefined, f)

export const saveCatalogBook = (apiBase, token, id, changes, f) =>
  request(apiBase, token, 'PATCH', `/admin/catalog/${encodeURIComponent(id)}`, changes, f)