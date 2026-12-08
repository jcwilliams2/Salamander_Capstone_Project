import {
  TITLE_MAX, AUTHOR_MAX, DESCRIPTION_MIN, DESCRIPTION_MAX, TAGS_MAX, TAG_MAX, COVER_MAX, PAGES_MAX,
  PAGE_SIZE, QUERY_MAX, EDITABLE, EMBED_FIELDS,
  cleanTags, tagsToText, formFromBook, validateCatalogForm, diffChanges, willReembed, buildEdit, canSave,
  changedLabels, cleanQuery, totalPages, resultsSummary, savedMessage, catalogError,
  fetchCatalogList, fetchCatalogBook, saveCatalogBook,
} from './src/lib/catalogAdmin.js'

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
check('title limit matches server', TITLE_MAX === 300)
check('author limit matches server', AUTHOR_MAX === 300)
check('description minimum matches server', DESCRIPTION_MIN === 50)
check('description limit matches server', DESCRIPTION_MAX === 10000)
check('tag count matches server', TAGS_MAX === 12)
check('tag length matches server', TAG_MAX === 40)
check('cover limit matches server', COVER_MAX === 500)
check('pages limit matches server', PAGES_MAX === 10000)
check('page size matches server default', PAGE_SIZE === 25)
check('query limit matches server', QUERY_MAX === 100)
check('editable fields match server', EDITABLE.join() === 'title,author,description,genre_tags,cover_url,page_count')
check('embedding fields match server', EMBED_FIELDS.join() === 'title,description')

const LONG = 'x'.repeat(60)
const book = {
  id: '11111111-1111-4111-8111-000000000001', title: 'Dune', author: 'Frank Herbert', isbn: '9780441172719',
  genre_tags: ['fantasy', 'science fiction'], description: 'D'.repeat(80), cover_url: 'https://c.test/d.jpg',
  page_count: 535,
}

// tags
check('tags split, lowercased, deduplicated', cleanTags(' Fantasy, SCIENCE  Fiction,fantasy, ').join('|') === 'fantasy|science fiction')
check('tags from a list', cleanTags(['A', 'a', ' b ']).join('|') === 'a|b')
check('tags ignore non-text', cleanTags(['a', 5, null]).join('|') === 'a')
check('tags from nothing', cleanTags(undefined).length === 0)
check('tags to text', tagsToText(['a', 'b']) === 'a, b')
check('tags to text when missing', tagsToText(null) === '')

// form from book
const form = formFromBook(book)
check('form shows tags as text', form.tags === 'fantasy, science fiction')
check('form shows pages as text', form.page_count === '535')
check('form handles missing cover and pages', formFromBook({ title: 't' }).cover_url === '' && formFromBook({ title: 't' }).page_count === '')
check('form handles a missing book', formFromBook(undefined).title === '')

// validation
const good = validateCatalogForm(form)
check('an unchanged form is valid', Object.keys(good.errors).length === 0)
check('title collapsed', validateCatalogForm({ ...form, title: '  A   B ' }).clean.title === 'A B')
check('empty title rejected', 'title' in validateCatalogForm({ ...form, title: ' ' }).errors)
check('title over limit rejected', 'title' in validateCatalogForm({ ...form, title: 't'.repeat(TITLE_MAX + 1) }).errors)
check('title at limit accepted', !('title' in validateCatalogForm({ ...form, title: 't'.repeat(TITLE_MAX) }).errors))
check('empty author rejected', 'author' in validateCatalogForm({ ...form, author: '' }).errors)
check('author over limit rejected', 'author' in validateCatalogForm({ ...form, author: 'a'.repeat(AUTHOR_MAX + 1) }).errors)
check('short description rejected', 'description' in validateCatalogForm({ ...form, description: 'too short' }).errors)
check('description at minimum accepted', !('description' in validateCatalogForm({ ...form, description: 'd'.repeat(DESCRIPTION_MIN) }).errors))
check('description over limit rejected', 'description' in validateCatalogForm({ ...form, description: 'd'.repeat(DESCRIPTION_MAX + 1) }).errors)
check('description keeps line breaks', validateCatalogForm({ ...form, description: LONG + '\n' + LONG }).clean.description.includes('\n'))
check('description collapses repeated spaces', !validateCatalogForm({ ...form, description: 'a   b ' + LONG }).clean.description.includes('  '))
check('description drops control characters', !validateCatalogForm({ ...form, description: LONG + '\u0000' }).clean.description.includes('\u0000'))
check('too many tags rejected', 'genre_tags' in validateCatalogForm({ ...form, tags: Array.from({ length: TAGS_MAX + 1 }, (_, i) => `t${i}`).join(',') }).errors)
check('max tags accepted', !('genre_tags' in validateCatalogForm({ ...form, tags: Array.from({ length: TAGS_MAX }, (_, i) => `t${i}`).join(',') }).errors))
check('long tag rejected', 'genre_tags' in validateCatalogForm({ ...form, tags: 't'.repeat(TAG_MAX + 1) }).errors)
check('empty tags allowed', validateCatalogForm({ ...form, tags: '' }).clean.genre_tags.length === 0)
check('https cover accepted', !('cover_url' in validateCatalogForm({ ...form, cover_url: 'https://a.test/x.jpg' }).errors))
check('http cover rejected', 'cover_url' in validateCatalogForm({ ...form, cover_url: 'http://a.test/x.jpg' }).errors)
check('javascript cover rejected', 'cover_url' in validateCatalogForm({ ...form, cover_url: 'javascript:alert(1)' }).errors)
check('cover with space rejected', 'cover_url' in validateCatalogForm({ ...form, cover_url: 'https://a.test/a b.jpg' }).errors)
check('cover over limit rejected', 'cover_url' in validateCatalogForm({ ...form, cover_url: 'https://a.test/' + 'x'.repeat(COVER_MAX) }).errors)
check('blank cover clears it', validateCatalogForm({ ...form, cover_url: '  ' }).clean.cover_url === null)
check('pages parsed', validateCatalogForm({ ...form, page_count: '320' }).clean.page_count === 320)
check('blank pages clears it', validateCatalogForm({ ...form, page_count: '' }).clean.page_count === null)
check('zero pages rejected', 'page_count' in validateCatalogForm({ ...form, page_count: '0' }).errors)
check('negative pages rejected', 'page_count' in validateCatalogForm({ ...form, page_count: '-3' }).errors)
check('decimal pages rejected', 'page_count' in validateCatalogForm({ ...form, page_count: '3.5' }).errors)
check('text pages rejected', 'page_count' in validateCatalogForm({ ...form, page_count: 'abc' }).errors)
check('pages over limit rejected', 'page_count' in validateCatalogForm({ ...form, page_count: String(PAGES_MAX + 1) }).errors)
check('pages at limit accepted', !('page_count' in validateCatalogForm({ ...form, page_count: String(PAGES_MAX) }).errors))
check('several errors reported together', Object.keys(validateCatalogForm({ ...form, title: '', page_count: '0' }).errors).length === 2)
check('missing form is handled', Object.keys(validateCatalogForm(undefined).errors).length >= 3)

// what changed
check('no change for an untouched form', buildEdit(book, form).changed.length === 0)
check('whitespace-only edits are not changes', buildEdit(book, { ...form, title: '  Dune ' }).changed.length === 0)
check('tag order and case noise is not a change', buildEdit(book, { ...form, tags: 'Fantasy,  science fiction' }).changed.length === 0)
check('empty cover on a book with no cover is not a change', buildEdit({ ...book, cover_url: null }, { ...form, cover_url: '' }).changed.length === 0)
const e1 = buildEdit(book, { ...form, page_count: '600', author: 'F. Herbert' })
check('only changed fields are listed', e1.changed.join() === 'author,page_count')
check('author and pages do not re-embed', e1.reembed === false)
check('changes carry new values', e1.changes.page_count === 600 && e1.changes.author === 'F. Herbert')
check('unchanged fields are not sent', !('title' in e1.changes) && !('description' in e1.changes))
check('title change re-embeds', buildEdit(book, { ...form, title: 'Dune Messiah' }).reembed === true)
check('description change re-embeds', buildEdit(book, { ...form, description: 'E'.repeat(80) }).reembed === true)
check('tags change does not re-embed', buildEdit(book, { ...form, tags: 'fantasy' }).reembed === false)
check('clearing the cover is a change', buildEdit(book, { ...form, cover_url: '' }).changes.cover_url === null)
check('clearing the pages is a change', buildEdit(book, { ...form, page_count: '' }).changes.page_count === null)
check('errors are reported with changes', 'title' in buildEdit(book, { ...form, title: '' }).errors)
check('willReembed handles nothing', willReembed(undefined) === false && willReembed({}) === false)
check('diffChanges ignores fields not in clean', Object.keys(diffChanges(book, {})).length === 0)
check('changed labels are readable', changedLabels({ page_count: 1, title: 'x' }).join() === 'Title,Pages')

// only touched fields are checked
const oldBook = { ...book, cover_url: 'http://old.test/c.jpg', description: 'short old text' }
const oldForm = formFromBook(oldBook)
const quiet = buildEdit(oldBook, { ...oldForm, page_count: '600' })
check('an old http cover does not block a pages edit', Object.keys(quiet.errors).length === 0)
check('an old short description does not block a pages edit', !('description' in quiet.errors))
check('only the touched field is sent', quiet.changed.join() === 'page_count')
check('an untouched invalid form can be saved from nothing', canSave(buildEdit(oldBook, oldForm)) === false)
const noisy = buildEdit({ ...book, title: 'Two  spaces' }, formFromBook({ ...book, title: 'Two  spaces' }))
check('untouched messy stored text is not a change', noisy.changed.length === 0 && noisy.touched.length === 0)
const onlyBad = buildEdit(book, { ...form, title: '', cover_url: 'http://x.com' })
check('bad-only edits report errors on both fields', 'title' in onlyBad.errors && 'cover_url' in onlyBad.errors)
check('bad-only edits send nothing', onlyBad.changed.length === 0)
check('bad-only edits still enable Save so the errors can be shown', canSave(onlyBad) === true)
check('valid edits enable Save', canSave(buildEdit(book, { ...form, page_count: '600' })) === true)
check('an untouched form disables Save', canSave(buildEdit(book, form)) === false)
check('a whitespace-only edit does not enable Save', canSave(buildEdit(book, { ...form, title: ' Dune ' })) === false)
check('a touched tags field is tracked as genre_tags', buildEdit(book, { ...form, tags: 'a' }).touched.join() === 'genre_tags')
check('canSave handles nothing', canSave(null) === false)
check('a bad edit next to a good one reports the error and keeps the change',
  (() => { const e = buildEdit(book, { ...form, page_count: '600', cover_url: 'http://x.com' }); return 'cover_url' in e.errors && e.changed.join() === 'page_count' })())

// search and paging
check('query trimmed and collapsed', cleanQuery('  war   peace ') === 'war peace')
check('query capped', cleanQuery('q'.repeat(500)).length === QUERY_MAX)
check('non-string query is empty', cleanQuery(null) === '')
check('one page for few results', totalPages(10) === 1 && totalPages(25) === 1)
check('pages round up', totalPages(26) === 2 && totalPages(100) === 4)
check('no results is one page', totalPages(0) === 1 && totalPages(undefined) === 1)
check('summary with query', resultsSummary(3, 'dune') === '3 books match "dune"')
check('summary singular', resultsSummary(1, '') === '1 book in the catalog')
check('summary handles junk', resultsSummary(undefined, '') === '0 books in the catalog')
check('saved message plain', savedMessage({ changed: ['author'], re_embedded: false }) === 'Saved.')
check('saved message when re-embedded', savedMessage({ changed: ['title'], re_embedded: true }).includes('rebuilt'))
check('saved message when nothing changed', savedMessage({ changed: [] }) === 'No changes to save.')
check('saved message for junk', savedMessage(null) === 'No changes to save.')

// server errors
check('401 message', catalogError(401, null).message === 'Please log in again.')
check('403 message', catalogError(403, null).message.includes("don't have access"))
check('404 names the book', catalogError(404, null).message === 'That book could not be found.')
const fe = catalogError(422, { detail: { title: "The title can't be empty.", page_count: 'Pages must be a whole number.' } })
check('422 carries field errors', fe.fields.title === "The title can't be empty." && fe.fields.page_count !== undefined)
check('422 message is the first field error', fe.message === "The title can't be empty.")
check('502 shows the server text', catalogError(502, { detail: 'We could not update the search data.' }).message === 'We could not update the search data.')
check('500 is friendly', catalogError(500, null).message.includes('our side'))
check('other errors are friendly', catalogError(418, null).message.includes("didn't work"))

// calls
let seen = null
const fakeFetch = (status, body, boom) => async (url, opts) => {
  seen = { url, opts }
  if (boom) throw new Error('offline')
  return { status, json: async () => { if (body === undefined) throw new Error('no json'); return body } }
}
const API = 'https://api.test'
const list = await fetchCatalogList(API, 'tok', { q: ' dune ', page: 2 }, fakeFetch(200, { results: [], total: 0 }))
check('list is a GET with the right path', seen.opts.method === 'GET' && seen.url.startsWith(`${API}/admin/catalog?`))
check('list sends page and size', seen.url.includes('page=2') && seen.url.includes(`page_size=${PAGE_SIZE}`))
check('list sends the cleaned query', seen.url.includes('q=dune') && !seen.url.includes('%20dune'))
check('list sends the bearer token', seen.opts.headers.Authorization === 'Bearer tok')
check('list success is ok', list.ok === true)
await fetchCatalogList(API, 'tok', { q: '   ' }, fakeFetch(200, {}))
check('blank query is not sent', !seen.url.includes('q='))
await fetchCatalogList(API, 'tok', undefined, fakeFetch(200, {}))
check('list works with no options', seen.url.includes('page=1'))
await fetchCatalogBook(API, 'tok', 'a/b c', fakeFetch(200, {}))
check('book id is encoded in the path', seen.url === `${API}/admin/catalog/a%2Fb%20c`)
const saved = await saveCatalogBook(API, 'tok', 'id1', { page_count: 5 }, fakeFetch(200, { changed: ['page_count'], re_embedded: false }))
check('save is a PATCH', seen.opts.method === 'PATCH' && seen.url === `${API}/admin/catalog/id1`)
check('save sends only the changes as JSON', seen.opts.body === '{"page_count":5}' && seen.opts.headers['Content-Type'] === 'application/json')
check('save success is ok', saved.ok === true && saved.data.changed[0] === 'page_count')
const bad = await saveCatalogBook(API, 'tok', 'id1', { title: '' }, fakeFetch(422, { detail: { title: "The title can't be empty." } }))
check('422 from save has field errors', bad.ok === false && bad.fieldErrors.title === "The title can't be empty.")
check('404 from save uses book wording', (await saveCatalogBook(API, 'tok', 'x', {}, fakeFetch(404, { detail: 'x' }))).error === 'That book could not be found.')
check('502 from save shows the server text', (await saveCatalogBook(API, 'tok', 'x', {}, fakeFetch(502, { detail: 'Try again.' }))).error === 'Try again.')
check('401 from list', (await fetchCatalogList(API, 'tok', {}, fakeFetch(401, { detail: 'x' }))).error === 'Please log in again.')
check('403 from list', (await fetchCatalogList(API, 'tok', {}, fakeFetch(403, { detail: 'x' }))).error.includes("don't have access"))
check('no token is a 401 without calling the server', (await fetchCatalogList(API, '', {}, fakeFetch(200, {}))).status === 401)
const down = await saveCatalogBook(API, 'tok', 'x', {}, fakeFetch(0, {}, true))
check('network failure is friendly', down.ok === false && down.status === 0 && down.error.includes("couldn't reach"))

console.log(mismatches === 0 ? `PASS: 0 mismatches (${checks} checks)` : `FAIL: ${mismatches} mismatches (${checks} checks)`)
process.exit(mismatches === 0 ? 0 : 1)