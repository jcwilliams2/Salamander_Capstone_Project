import {
  formatCount, usageLine, levelLabel, glanceItems, sourceLabel, runStatus, durationText, relativeTime,
  runSummary, bestsellerNote, sectionReady, fetchOverview, overviewError,
} from './src/lib/overviewAdmin.js'

let mismatches = 0
let checks = 0
function check(label, ok) {
  checks += 1
  if (!ok) {
    mismatches += 1
    console.log(`FAIL: ${label}`)
  }
}

const NOW = new Date('2026-12-08T12:00:00Z')

// ---- numbers -----------------------------------------------------------------------
check('small numbers stay plain', formatCount(42) === '42')
check('thousands get a comma', formatCount(5000) === '5,000')
check('big numbers get commas', formatCount(1234567) === '1,234,567')
check('zero is shown', formatCount(0) === '0')
check('junk becomes a dash', formatCount(null) === '-' && formatCount('x') === '-' && formatCount(undefined) === '-')

// ---- usage lines ---------------------------------------------------------------------
const nyt = { provider: 'nyt', label: 'New York Times Books', calls: 4, failures: 0, limit: 500, percent: 1, level: 'ok', week_calls: 8 }
check('a limited service shows calls, limit, percent', usageLine(nyt) === '4 of 500 calls today (1%)')
check('one call reads singular', usageLine({ ...nyt, calls: 1, limit: 1000, percent: 0 }) === '1 of 1,000 calls today (0%)')
check('an unlimited service shows calls only', usageLine({ ...nyt, limit: null, percent: null, level: 'untracked', calls: 12 }) === '12 calls today (no daily limit tracked)')
check('one unlimited call reads singular', usageLine({ ...nyt, limit: null, percent: null, level: 'untracked', calls: 1 }) === '1 call today (no daily limit tracked)')
check('zero calls reads naturally', usageLine({ ...nyt, calls: 0, percent: 0 }) === '0 of 500 calls today (0%)')
check('a missing service is handled', usageLine(null) === 'No data')
check('level labels', levelLabel('ok') === 'Within limit' && levelLabel('warn') === 'Nearing limit'
  && levelLabel('over') === 'Over the limit' && levelLabel('untracked') === 'No limit tracked')
check('unknown level is safe', levelLabel('mystery') === 'Unknown')

// ---- the at-a-glance cards ----------------------------------------------------------------
const glance = { available: true, books: 756, books_without_embedding: 0, help_open: 0, reports_open: 1 }
const items = glanceItems(glance)
check('four cards in a fixed order', items.map((i) => i.key).join() === 'books,help_open,reports_open,books_without_embedding')
check('books shows a formatted count', items[0].value === '756')
check('no open help is not flagged', items[1].attention === false)
check('open help is flagged and links to the inbox', glanceItems({ ...glance, help_open: 3 })[1].attention === true
  && glanceItems({ ...glance, help_open: 3 })[1].to === '/admin/help')
check('open reports are flagged', items[2].attention === true)
check('reports do not link anywhere yet', items[2].to === null)
check('a missing search data count is not flagged', items[3].attention === false)
check('books missing search data are flagged', glanceItems({ ...glance, books_without_embedding: 2 })[3].attention === true)
check('singular wording for one', glanceItems({ ...glance, help_open: 1 })[1].hint === '1 message waiting')
check('plural wording for many', glanceItems({ ...glance, help_open: 4 })[1].hint === '4 messages waiting')
check('nothing waiting reads clearly', items[1].hint === 'Nothing waiting')
check('an unavailable glance gives no cards', glanceItems({ available: false }).length === 0 && glanceItems(null).length === 0)

// ---- run log --------------------------------------------------------------------------------
check('source names are friendly', sourceLabel('nyt_refresh') === 'Bestseller refresh (NYT)')
check('unknown sources are tidied', sourceLabel('some_new_job') === 'some new job')
check('a missing source is safe', sourceLabel(null) === 'Unknown job')
check('success label', runStatus({ ok: true }) === 'Succeeded')
check('failure label', runStatus({ ok: false }) === 'Failed')
check('unknown outcome label', runStatus({}) === 'Unknown')
check('seconds', durationText(12) === '12 s')
check('minutes and seconds', durationText(90) === '1 min 30 s')
check('whole minutes', durationText(120) === '2 min')
check('zero seconds', durationText(0) === '0 s')
check('no duration is a dash', durationText(null) === '-' && durationText(undefined) === '-')
check('just now', relativeTime('2026-12-08T11:59:40Z', NOW) === 'just now')
check('minutes ago', relativeTime('2026-12-08T11:15:00Z', NOW) === '45 minutes ago')
check('one hour ago', relativeTime('2026-12-08T11:00:00Z', NOW) === '1 hour ago')
check('hours ago', relativeTime('2026-12-08T06:00:00Z', NOW) === '6 hours ago')
check('yesterday', relativeTime('2026-12-07T10:00:00Z', NOW) === 'yesterday')
check('days ago', relativeTime('2026-12-03T12:00:00Z', NOW) === '5 days ago')
check('long ago shows the date', relativeTime('2026-09-01T12:00:00Z', NOW) === 'Sep 1, 2026')
check('a future time is just now', relativeTime('2026-12-09T12:00:00Z', NOW) === 'just now')
check('a bad time is a dash', relativeTime('soon', NOW) === '-' && relativeTime(null, NOW) === '-')
const run = { source: 'nyt_refresh', ok: true, summary: { fetched: ['a', 'b', 'c', 'd'], failed: [], ingest: { added: 3, already_in_catalog: 12, no_metadata: 1, errors: 0 } } }
check('a refresh run summary', runSummary(run) === '4 lists fetched, 0 failed. 3 books added, 12 already in the catalog.')
check('a failed list is counted', runSummary({ source: 'nyt_refresh', summary: { fetched: ['a'], failed: ['b', 'c'], ingest: null } }) === '1 list fetched, 2 failed.')
check('an empty summary says nothing', runSummary({ source: 'nyt_refresh', summary: {} }) === '')
check('an unknown job has no summary text', runSummary({ source: 'other', summary: { x: 1 } }) === '')
check('a missing run is safe', runSummary(null) === '')

// ---- bestseller freshness -------------------------------------------------------------------------
const fresh = { available: true, latest_published: '2026-12-13', last_fetched_at: '2026-12-06T07:23:00Z', status: 'fresh', days_old: 0 }
check('fresh list message', bestsellerNote(fresh, NOW).tone === 'ok' && bestsellerNote(fresh, NOW).text.startsWith('Up to date.'))
check('fresh message names the list date and fetch time', bestsellerNote(fresh, NOW).text.includes('Dec 13, 2026') && bestsellerNote(fresh, NOW).text.includes('2 days ago'))
const stale = { available: true, latest_published: '2026-11-01', last_fetched_at: '2026-11-05T00:00:00Z', status: 'stale', days_old: 37 }
check('stale list is a warning', bestsellerNote(stale, NOW).tone === 'warn' && bestsellerNote(stale, NOW).text.includes('37 days old'))
check('stale message points at the weekly refresh', bestsellerNote(stale, NOW).text.includes('weekly refresh'))
check('no lists says so', bestsellerNote({ available: true, status: 'none' }, NOW).text === 'No bestseller lists have been saved yet.')
check('unavailable section gives a calm message', bestsellerNote({ available: false }, NOW).tone === 'muted')
check('null section is safe', bestsellerNote(null, NOW).tone === 'muted')

// ---- sections -----------------------------------------------------------------------------------------
check('an available section is ready', sectionReady({ available: true }))
check('an unavailable section is not', !sectionReady({ available: false }))
check('a missing section is not', !sectionReady(undefined) && !sectionReady(null))

// ---- server errors ---------------------------------------------------------------------------------------
check('401 asks to log in again', overviewError(401).includes('log in again'))
check('403 says no access', overviewError(403).includes("don't have access"))
check('500 is plain', overviewError(500).includes('our side'))
check('anything else is plain', overviewError(418).includes('try again'))

// ---- the server call ------------------------------------------------------------------------------------------
let seen = null
const fakeFetch = (status, body, boom) => async (url, opts) => {
  seen = { url, opts }
  if (boom) throw new Error('offline')
  return { status, json: async () => { if (body === undefined) throw new Error('no json'); return body } }
}
const payload = { generated_at: '2026-12-08T12:00:00Z', glance: { available: true, books: 1 }, usage: { available: true, providers: [] }, runs: { available: true, runs: [] }, bestsellers: { available: true, status: 'none' } }
const good = await fetchOverview('https://api.test', 'tok', fakeFetch(200, payload))
check('a good response comes through', good.ok && good.data.glance.books === 1)
check('calls /admin/overview', seen.url === 'https://api.test/admin/overview')
check('uses GET with the bearer token', seen.opts.method === 'GET' && seen.opts.headers.Authorization === 'Bearer tok')
check('sends no user id', !JSON.stringify(seen.opts).includes('user_id'))
check('no token is a login error without calling', (await (async () => { seen = null; const r = await fetchOverview('https://api.test', '', fakeFetch(200, payload)); return !r.ok && seen === null && r.error.includes('log in again') })()))
const denied = await fetchOverview('https://api.test', 't', fakeFetch(403, { detail: 'no' }))
check('403 gives a plain message', !denied.ok && denied.error.includes("don't have access"))
const broken = await fetchOverview('https://api.test', 't', fakeFetch(500, { detail: 'x' }))
check('500 gives a plain message', !broken.ok && broken.error.includes('our side'))
const offline = await fetchOverview('https://api.test', 't', fakeFetch(0, {}, true))
check('offline gives the connection message', !offline.ok && offline.error.includes('reach Salamander'))
check('a 200 without sections is treated as an error', !(await fetchOverview('https://api.test', 't', fakeFetch(200, { hello: 1 }))).ok)
check('a 200 with a junk body is treated as an error', !(await fetchOverview('https://api.test', 't', fakeFetch(200, undefined))).ok)

console.log(mismatches === 0 ? `PASS: 0 mismatches (${checks} checks)` : `FAIL: ${mismatches} mismatches (${checks} checks)`)
process.exit(mismatches === 0 ? 0 : 1)