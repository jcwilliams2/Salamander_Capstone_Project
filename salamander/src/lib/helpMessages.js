export const SUBJECT_MAX = 100
export const BODY_MAX = 2000
export const REPLY_MAX = 4000
export const NOTE_MAX = 2000
export const MAX_OPEN_PER_USER = 5

export const STATUSES = ['open', 'in_progress', 'answered', 'closed']
export const OPEN_STATUSES = ['open', 'in_progress']

const READER_LABELS = { open: 'Sent', in_progress: 'Being looked at', answered: 'Answered', closed: 'Closed' }
const ADMIN_LABELS = { open: 'Open', in_progress: 'In progress', answered: 'Answered', closed: 'Closed' }

export function readerStatusLabel(status) {
  return READER_LABELS[status] || 'Unknown'
}

export function adminStatusLabel(status) {
  return ADMIN_LABELS[status] || 'Unknown'
}

function stripControl(text) {
  let out = ''
  for (const ch of text) {
    const code = ch.charCodeAt(0)
    if (code <= 8 || code === 11 || code === 12 || (code >= 14 && code <= 31) || code === 127) continue
    out += ch
  }
  return out
}

export function cleanText(value) {
  if (typeof value !== 'string') return ''
  return stripControl(value).replace(/\r\n?/g, '\n').trim()
}

export function cleanLine(value) {
  return cleanText(value).split(/\s+/).filter(Boolean).join(' ')
}

export function validateHelpForm(form) {
  const clean = { subject: cleanLine(form?.subject), body: cleanText(form?.body) }
  const errors = {}
  if (!clean.subject) errors.subject = 'Please add a short subject.'
  else if (clean.subject.length > SUBJECT_MAX) errors.subject = `Keep the subject under ${SUBJECT_MAX} characters.`
  if (!clean.body) errors.body = 'Please write your message.'
  else if (clean.body.length > BODY_MAX) errors.body = `Keep your message under ${BODY_MAX} characters.`
  return { clean, errors }
}

function validateLong(value, emptyMessage, limit) {
  const text = cleanText(value)
  if (!text) return { text: '', error: emptyMessage }
  if (text.length > limit) return { text: '', error: `Keep this under ${limit} characters.` }
  return { text, error: null }
}

export const validateReplyText = (value) => validateLong(value, 'Write a reply before sending.', REPLY_MAX)
export const validateNoteText = (value) => validateLong(value, 'Write a note before saving.', NOTE_MAX)

export function charactersLeft(value, max) {
  return max - (typeof value === 'string' ? value.length : 0)
}

export function openCount(messages) {
  return (Array.isArray(messages) ? messages : []).filter((m) => OPEN_STATUSES.includes(m?.status)).length
}

export function canSendMore(messages) {
  return openCount(messages) < MAX_OPEN_PER_USER
}

export function formatHelpDate(iso, locale = 'en-US', timeZone) {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(date)
}

export function friendlyError(status, data) {
  const detail = data && typeof data === 'object' ? data.detail : null
  if (status === 401) return { message: 'Please log in again.', fields: {} }
  if (status === 403) return { message: "You don't have access to do that.", fields: {} }
  if (status === 404) return { message: 'That message could not be found.', fields: {} }
  if ((status === 422 || status === 429) && typeof detail === 'string') return { message: detail, fields: {} }
  if (status === 422 && detail && typeof detail === 'object' && !Array.isArray(detail)) {
    const fields = {}
    for (const [key, value] of Object.entries(detail)) if (typeof value === 'string') fields[key] = value
    const first = Object.values(fields)[0]
    if (first) return { message: first, fields }
  }
  if (status >= 500) return { message: 'Something went wrong on our side. Please try again.', fields: {} }
  return { message: "That didn't work. Please try again.", fields: {} }
}

// ---- calls to the server ---------------------------------------------------------------

export async function apiRequest(apiBase, token, method, path, body, fetchImpl = fetch) {
  if (!token) {
    const e = friendlyError(401, null)
    return { ok: false, status: 401, data: null, error: e.message, fieldErrors: {} }
  }
  try {
    const hasBody = body !== undefined
    const res = await fetchImpl(`${apiBase}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(hasBody ? { 'Content-Type': 'application/json' } : {}) },
      body: hasBody ? JSON.stringify(body) : undefined,
    })
    let data = null
    try {
      data = await res.json()
    } catch {
      data = null
    }
    if (res.status >= 200 && res.status < 300) return { ok: true, status: res.status, data, error: null, fieldErrors: {} }
    const e = friendlyError(res.status, data)
    return { ok: false, status: res.status, data, error: e.message, fieldErrors: e.fields }
  } catch {
    return {
      ok: false,
      status: 0,
      data: null,
      error: "We couldn't reach Salamander. Check your connection and try again.",
      fieldErrors: {},
    }
  }
}

export const sendHelpMessage = (apiBase, token, form, f) =>
  apiRequest(apiBase, token, 'POST', '/help-messages', { subject: form.subject, body: form.body }, f)

export const fetchMyHelpMessages = (apiBase, token, f) =>
  apiRequest(apiBase, token, 'GET', '/help-messages/mine', undefined, f)

export const fetchAdminHelpList = (apiBase, token, status, f) =>
  apiRequest(
    apiBase,
    token,
    'GET',
    `/admin/help${status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : ''}`,
    undefined,
    f,
  )

export const fetchAdminHelpMessage = (apiBase, token, id, f) =>
  apiRequest(apiBase, token, 'GET', `/admin/help/${encodeURIComponent(id)}`, undefined, f)

export const sendAdminReply = (apiBase, token, id, reply, f) =>
  apiRequest(apiBase, token, 'POST', `/admin/help/${encodeURIComponent(id)}/reply`, { reply }, f)

export const sendAdminStatus = (apiBase, token, id, status, f) =>
  apiRequest(apiBase, token, 'POST', `/admin/help/${encodeURIComponent(id)}/status`, { status }, f)

export const sendAdminNote = (apiBase, token, id, note, f) =>
  apiRequest(apiBase, token, 'POST', `/admin/help/${encodeURIComponent(id)}/notes`, { note }, f)