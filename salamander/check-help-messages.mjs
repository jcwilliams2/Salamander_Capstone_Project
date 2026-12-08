import {
  SUBJECT_MAX, BODY_MAX, REPLY_MAX, NOTE_MAX, MAX_OPEN_PER_USER, STATUSES,
  readerStatusLabel, adminStatusLabel, cleanText, cleanLine,
  validateHelpForm, validateReplyText, validateNoteText, charactersLeft,
  openCount, canSendMore, formatHelpDate, friendlyError, apiRequest,
  sendHelpMessage, fetchMyHelpMessages, fetchAdminHelpList, fetchAdminHelpMessage,
  sendAdminReply, sendAdminStatus, sendAdminNote,
} from './src/lib/helpMessages.js'

let mismatches = 0
let checks = 0
function check(label, ok) {
  checks += 1
  if (!ok) {
    mismatches += 1
    console.log(`FAIL: ${label}`)
  }
}

// limits match the server
check('subject limit matches server', SUBJECT_MAX === 100)
check('body limit matches server', BODY_MAX === 2000)
check('reply limit matches server', REPLY_MAX === 4000)
check('note limit matches server', NOTE_MAX === 2000)
check('open limit matches server', MAX_OPEN_PER_USER === 5)
check('statuses match server', STATUSES.join() === 'open,in_progress,answered,closed')

// labels
check('reader label: open', readerStatusLabel('open') === 'Sent')
check('reader label: in_progress', readerStatusLabel('in_progress') === 'Being looked at')
check('reader label: answered', readerStatusLabel('answered') === 'Answered')
check('reader label: closed', readerStatusLabel('closed') === 'Closed')
check('reader label: unknown', readerStatusLabel('zzz') === 'Unknown')
check('admin label: in_progress', adminStatusLabel('in_progress') === 'In progress')
check('admin label: open', adminStatusLabel('open') === 'Open')
check('admin label: unknown', adminStatusLabel(undefined) === 'Unknown')
check('every status has both labels', STATUSES.every((s) => readerStatusLabel(s) !== 'Unknown' && adminStatusLabel(s) !== 'Unknown'))

// cleaning
check('control characters removed', cleanText('a\u0000b\u0007c') === 'abc')
check('newlines kept', cleanText('a\nb') === 'a\nb')
check('windows line endings normalised', cleanText('a\r\nb') === 'a\nb')
check('text trimmed', cleanText('  hi  ') === 'hi')
check('non-string is empty', cleanText(42) === '' && cleanText(null) === '')
check('line collapses whitespace', cleanLine('  a \n  b\t c ') === 'a b c')

// form validation
const ok = validateHelpForm({ subject: '  Can\'t   log in ', body: ' Please help ' })
check('valid form has no errors', Object.keys(ok.errors).length === 0)
check('subject cleaned', ok.clean.subject === "Can't log in")
check('body cleaned', ok.clean.body === 'Please help')
check('empty subject rejected', 'subject' in validateHelpForm({ subject: '', body: 'x' }).errors)
check('blank subject rejected', 'subject' in validateHelpForm({ subject: '   ', body: 'x' }).errors)
check('empty body rejected', 'body' in validateHelpForm({ subject: 'x', body: '' }).errors)
check('both errors reported together', Object.keys(validateHelpForm({ subject: '', body: '' }).errors).length === 2)
check('subject at limit accepted', Object.keys(validateHelpForm({ subject: 'a'.repeat(SUBJECT_MAX), body: 'x' }).errors).length === 0)
check('subject over limit rejected', 'subject' in validateHelpForm({ subject: 'a'.repeat(SUBJECT_MAX + 1), body: 'x' }).errors)
check('body at limit accepted', Object.keys(validateHelpForm({ subject: 'x', body: 'b'.repeat(BODY_MAX) }).errors).length === 0)
check('body over limit rejected', 'body' in validateHelpForm({ subject: 'x', body: 'b'.repeat(BODY_MAX + 1) }).errors)
check('missing form is handled', Object.keys(validateHelpForm(undefined).errors).length === 2)
check('reply ok', validateReplyText(' Hello ').error === null && validateReplyText(' Hello ').text === 'Hello')
check('empty reply rejected', validateReplyText('  ').error !== null)
check('reply over limit rejected', validateReplyText('r'.repeat(REPLY_MAX + 1)).error !== null)
check('note ok', validateNoteText('Called them').error === null)
check('empty note rejected', validateNoteText('').error !== null)
check('note over limit rejected', validateNoteText('n'.repeat(NOTE_MAX + 1)).error !== null)
check('characters left counts down', charactersLeft('abc', 10) === 7)
check('characters left for non-string', charactersLeft(null, 10) === 10)
check('characters left can go negative', charactersLeft('abcd', 3) === -1)

// reader limit
const msg = (status) => ({ id: status + Math.random(), status })
check('no messages: count is 0', openCount([]) === 0)
check('bad input counts as 0', openCount(null) === 0)
check('open and in_progress count', openCount([msg('open'), msg('in_progress'), msg('answered'), msg('closed')]) === 2)
check('under the limit may send', canSendMore(Array.from({ length: 4 }, () => msg('open'))))
check('at the limit may not send', !canSendMore(Array.from({ length: 5 }, () => msg('open'))))
check('answered messages free a slot', canSendMore([...Array.from({ length: 4 }, () => msg('open')), msg('answered'), msg('closed')]))

// dates
check('empty date is blank', formatHelpDate('') === '')
check('bad date is blank', formatHelpDate('not a date') === '')
const when = formatHelpDate('2026-12-07T03:41:13+00:00', 'en-US', 'UTC')
check('date shows month and year', when.includes('Dec') && when.includes('2026'))

// friendly errors
check('401 asks to log in again', friendlyError(401, null).message === 'Please log in again.')
check('403 message', friendlyError(403, {}).message.includes("don't have access"))
check('404 message', friendlyError(404, {}).message.includes('could not be found'))
check('429 shows the server text', friendlyError(429, { detail: 'Too many open.' }).message === 'Too many open.')
check('422 string detail shown', friendlyError(422, { detail: 'Choose a valid status.' }).message === 'Choose a valid status.')
const fe = friendlyError(422, { detail: { subject: 'Please add a short subject.', body: 'Please write your message.' } })
check('422 field errors mapped', fe.fields.subject === 'Please add a short subject.' && fe.fields.body === 'Please write your message.')
check('422 field error also gives a message', fe.message === 'Please add a short subject.')
check('422 FastAPI list detail falls back', friendlyError(422, { detail: [{ msg: 'x' }] }).message === "That didn't work. Please try again.")
check('500 message', friendlyError(500, null).message.includes('our side'))
check('unknown status falls back', friendlyError(418, null).message === "That didn't work. Please try again.")
check('server detail text is never an object in message', typeof friendlyError(422, { detail: { a: 'x' } }).message === 'string')

// server calls with a fake fetch
let seen = null
const fakeFetch = (status, body, boom) => async (url, opts) => {
  seen = { url, opts }
  if (boom) throw new Error('offline')
  return { status, json: async () => { if (body === undefined) throw new Error('no json'); return body } }
}
const API = 'https://api.test'

const none = await apiRequest(API, null, 'GET', '/help-messages/mine', undefined, fakeFetch(200, []))
check('no token is refused without calling the server', none.ok === false && none.status === 401)
seen = null
await apiRequest(API, '', 'GET', '/x', undefined, fakeFetch(200, []))
check('empty token never reaches the network', seen === null)

const sent = await sendHelpMessage(API, 'tok', { subject: 'S', body: 'B', user_id: 'sneaky' }, fakeFetch(200, { id: '1' }))
check('send succeeds', sent.ok && sent.data.id === '1')
check('send posts to /help-messages', seen.url === 'https://api.test/help-messages' && seen.opts.method === 'POST')
check('send carries the token', seen.opts.headers.Authorization === 'Bearer tok')
check('send sets JSON content type', seen.opts.headers['Content-Type'] === 'application/json')
check('send body has only subject and body', Object.keys(JSON.parse(seen.opts.body)).sort().join() === 'body,subject')
check('send never includes a user id', !seen.opts.body.includes('user_id') && !seen.opts.body.includes('sneaky'))

await fetchMyHelpMessages(API, 'tok', fakeFetch(200, []))
check('mine is a GET with no body', seen.url === 'https://api.test/help-messages/mine' && seen.opts.method === 'GET' && seen.opts.body === undefined)
check('GET has no content type', !('Content-Type' in seen.opts.headers))

await fetchAdminHelpList(API, 'tok', 'all', fakeFetch(200, []))
check('list with all has no filter', seen.url === 'https://api.test/admin/help')
await fetchAdminHelpList(API, 'tok', 'open', fakeFetch(200, []))
check('list filters by status', seen.url === 'https://api.test/admin/help?status=open')
await fetchAdminHelpList(API, 'tok', undefined, fakeFetch(200, []))
check('list with no filter', seen.url === 'https://api.test/admin/help')
await fetchAdminHelpList(API, 'tok', 'a&b', fakeFetch(200, []))
check('filter is URL-encoded', seen.url === 'https://api.test/admin/help?status=a%26b')
await fetchAdminHelpMessage(API, 'tok', 'abc-123', fakeFetch(200, {}))
check('detail url', seen.url === 'https://api.test/admin/help/abc-123')
await fetchAdminHelpMessage(API, 'tok', '../x', fakeFetch(200, {}))
check('id is URL-encoded', seen.url === 'https://api.test/admin/help/..%2Fx')

await sendAdminReply(API, 'tok', 'm1', 'Hi', fakeFetch(200, {}))
check('reply url and body', seen.url === 'https://api.test/admin/help/m1/reply' && seen.opts.body === '{"reply":"Hi"}')
await sendAdminStatus(API, 'tok', 'm1', 'closed', fakeFetch(200, {}))
check('status url and body', seen.url === 'https://api.test/admin/help/m1/status' && seen.opts.body === '{"status":"closed"}')
await sendAdminNote(API, 'tok', 'm1', 'Note', fakeFetch(200, {}))
check('note url and body', seen.url === 'https://api.test/admin/help/m1/notes' && seen.opts.body === '{"note":"Note"}')

const bad = await sendHelpMessage(API, 'tok', { subject: '', body: '' }, fakeFetch(422, { detail: { subject: 'Please add a short subject.' } }))
check('422 is not ok', bad.ok === false && bad.status === 422)
check('422 carries field errors', bad.fieldErrors.subject === 'Please add a short subject.')
const limit = await sendHelpMessage(API, 'tok', { subject: 'a', body: 'b' }, fakeFetch(429, { detail: 'You already have 5 open messages.' }))
check('429 shows the server text', limit.error === 'You already have 5 open messages.')
check('403 from server', (await fetchAdminHelpList(API, 'tok', 'all', fakeFetch(403, { detail: 'x' }))).error.includes("don't have access"))
check('401 from server', (await fetchMyHelpMessages(API, 'tok', fakeFetch(401, { detail: 'x' }))).error === 'Please log in again.')
const down = await fetchMyHelpMessages(API, 'tok', fakeFetch(0, {}, true))
check('network failure is friendly', down.ok === false && down.status === 0 && down.error.includes("couldn't reach"))
check('unreadable error body is handled', (await fetchMyHelpMessages(API, 'tok', fakeFetch(500, undefined))).error.includes('our side'))
check('unreadable success body gives null data', (await fetchMyHelpMessages(API, 'tok', fakeFetch(200, undefined))).data === null)

console.log(mismatches === 0 ? `PASS: 0 mismatches (${checks} checks)` : `FAIL: ${mismatches} mismatches (${checks} checks)`)
process.exit(mismatches === 0 ? 0 : 1)