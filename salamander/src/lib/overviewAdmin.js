import { apiRequest } from './helpMessages.js'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const SECTIONS = ['glance', 'usage', 'runs', 'bestsellers']

export function formatCount(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '-'
  return Math.trunc(value).toLocaleString('en-US')
}

function toDate(value) {
  if (!value) return null
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? null : d
}

function dateText(value) {
  const d = toDate(value)
  if (!d) return '-'
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`
}

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`
}

export function relativeTime(value, now = new Date()) {
  const d = toDate(value)
  if (!d) return '-'
  const seconds = Math.floor((now.getTime() - d.getTime()) / 1000)
  if (seconds < 60) return 'just now'
  if (seconds < 3600) return `${plural(Math.floor(seconds / 60), 'minute', 'minutes')} ago`
  if (seconds < 86400) return `${plural(Math.floor(seconds / 3600), 'hour', 'hours')} ago`
  const days = Math.floor(seconds / 86400)
  if (days === 1) return 'yesterday'
  if (days < 30) return `${days} days ago`
  return dateText(value)
}

export function durationText(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return '-'
  if (seconds < 60) return `${Math.floor(seconds)} s`
  const minutes = Math.floor(seconds / 60)
  const rest = Math.floor(seconds % 60)
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`
}

export function usageLine(provider) {
  if (!provider) return 'No data'
  const calls = formatCount(provider.calls)
  if (provider.limit == null) return `${calls} ${provider.calls === 1 ? 'call' : 'calls'} today (no daily limit tracked)`
  const percent = provider.percent == null ? 0 : provider.percent
  return `${calls} of ${formatCount(provider.limit)} calls today (${percent}%)`
}

const LEVELS = { ok: 'Within limit', warn: 'Nearing limit', over: 'Over the limit', untracked: 'No limit tracked' }

export function levelLabel(level) {
  return LEVELS[level] || 'Unknown'
}

export function glanceItems(glance) {
  if (!glance || glance.available !== true) return []
  const help = Number(glance.help_open) || 0
  const reports = Number(glance.reports_open) || 0
  const missing = Number(glance.books_without_embedding) || 0
  return [
    { key: 'books', label: 'Books in the catalog', value: formatCount(glance.books), hint: 'Total books', attention: false, to: null },
    {
      key: 'help_open',
      label: 'Open help messages',
      value: formatCount(help),
      hint: help === 0 ? 'Nothing waiting' : `${plural(help, 'message', 'messages')} waiting`,
      attention: help > 0,
      to: '/admin/help',
    },
    {
      key: 'reports_open',
      label: 'Open reader reports',
      value: formatCount(reports),
      hint: reports === 0 ? 'Nothing waiting' : `${plural(reports, 'report', 'reports')} waiting`,
      attention: reports > 0,
      to: null,
    },
    {
      key: 'books_without_embedding',
      label: 'Books missing search data',
      value: formatCount(missing),
      hint: missing === 0 ? 'Every book has search data' : `${plural(missing, 'book needs', 'books need')} search data rebuilt`,
      attention: missing > 0,
      to: null,
    },
  ]
}

const SOURCES = { nyt_refresh: 'Bestseller refresh (NYT)' }

export function sourceLabel(source) {
  if (typeof source !== 'string' || !source) return 'Unknown job'
  return SOURCES[source] || source.replace(/_/g, ' ')
}

export function runStatus(run) {
  if (run && run.ok === true) return 'Succeeded'
  if (run && run.ok === false) return 'Failed'
  return 'Unknown'
}

export function runSummary(run) {
  const s = run && run.summary
  if (!run || run.source !== 'nyt_refresh' || !s || !Array.isArray(s.fetched) || !Array.isArray(s.failed)) return ''
  let text = `${plural(s.fetched.length, 'list', 'lists')} fetched, ${s.failed.length} failed.`
  const ingest = s.ingest
  if (ingest && typeof ingest === 'object') {
    const parts = []
    if (typeof ingest.added === 'number') parts.push(`${plural(ingest.added, 'book', 'books')} added`)
    if (typeof ingest.already_in_catalog === 'number') parts.push(`${ingest.already_in_catalog} already in the catalog`)
    if (parts.length) text += ` ${parts.join(', ')}.`
  }
  return text
}

export function bestsellerNote(section, now = new Date()) {
  if (!section || section.available !== true) {
    return { tone: 'muted', text: "Bestseller status couldn't load." }
  }
  if (section.status === 'fresh') {
    return {
      tone: 'ok',
      text: `Up to date. The newest list is dated ${dateText(section.latest_published)}, fetched ${relativeTime(section.last_fetched_at, now)}.`,
    }
  }
  if (section.status === 'stale') {
    return {
      tone: 'warn',
      text: `Out of date. The newest list is ${section.days_old} days old, so the weekly refresh may not be running.`,
    }
  }
  return { tone: 'warn', text: 'No bestseller lists have been saved yet.' }
}

export function sectionReady(section) {
  return !!section && section.available === true
}

export function overviewError(status) {
  if (status === 401) return 'Please log in again.'
  if (status === 403) return "You don't have access to the system overview."
  if (status >= 500) return 'Something went wrong on our side. Please try again.'
  return "That didn't work. Please try again."
}

export async function fetchOverview(apiBase, token, fetchImpl) {
  if (!token) return { ok: false, status: 401, data: null, error: overviewError(401) }
  const result = await apiRequest(apiBase, token, 'GET', '/admin/overview', undefined, fetchImpl)
  if (!result.ok) {
    return { ...result, error: result.status === 0 ? result.error : overviewError(result.status) }
  }
  const data = result.data
  const shaped = data && typeof data === 'object' && SECTIONS.some((k) => data[k] && typeof data[k] === 'object')
  if (!shaped) return { ok: false, status: result.status, data: null, error: overviewError(500) }
  return result
}