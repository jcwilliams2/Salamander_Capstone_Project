import {
  ADMIN_PATH,
  isAdminPath,
  interpretAdminResponse,
  fetchAdminMe,
  hasPermission,
  showAdminLink,
  ADMIN_AREAS,
  adminAreasFor,
} from './src/lib/adminAccess.js'

let mismatches = 0
let checks = 0
function check(label, ok) {
  checks += 1
  if (!ok) {
    mismatches += 1
    console.log(`FAIL: ${label}`)
  }
}

const adminBody = { user_id: 'u1', email: 'a@x.com', role: 'admin', permissions: ['overview.read', 'catalog.edit'] }
const viewerBody = { user_id: 'u2', email: 'v@x.com', role: 'viewer', permissions: ['overview.read'] }

// Paths
check('admin path constant', ADMIN_PATH === '/admin')
check('/admin is an admin path', isAdminPath('/admin'))
check('/admin/help is an admin path', isAdminPath('/admin/help'))
check('/administrator is not', !isAdminPath('/administrator'))
check('/ is not', !isAdminPath('/'))
check('/settings is not', !isAdminPath('/settings'))
check('empty path is not', !isAdminPath(''))
check('null path is not', !isAdminPath(null))
check('undefined path is not', !isAdminPath(undefined))

// Server answers
const ok = interpretAdminResponse(200, adminBody)
check('200 with a role is admin', ok.state === 'admin')
check('admin keeps role', ok.me.role === 'admin')
check('admin keeps email', ok.me.email === 'a@x.com')
check('admin keeps permissions', ok.me.permissions.length === 2)
check('viewer 200 is admin state', interpretAdminResponse(200, viewerBody).state === 'admin')
check('401 is signin', interpretAdminResponse(401, { detail: 'x' }).state === 'signin')
check('403 is denied', interpretAdminResponse(403, { detail: 'x' }).state === 'denied')
check('denied has no me', interpretAdminResponse(403, {}).me === null)
check('500 is error', interpretAdminResponse(500, {}).state === 'error')
check('404 is error', interpretAdminResponse(404, {}).state === 'error')
check('200 with no body fails closed', interpretAdminResponse(200, null).state === 'error')
check('200 with unknown role fails closed', interpretAdminResponse(200, { role: 'owner', permissions: [] }).state === 'error')
check('200 with no role fails closed', interpretAdminResponse(200, { permissions: [] }).state === 'error')
check('200 without permissions list fails closed', interpretAdminResponse(200, { role: 'admin' }).state === 'error')
check('200 with permissions not a list fails closed', interpretAdminResponse(200, { role: 'admin', permissions: 'all' }).state === 'error')
check('error has no me', interpretAdminResponse(500, {}).me === null)
check('missing email becomes empty string', interpretAdminResponse(200, { role: 'editor', permissions: [] }).me.email === '')

// Permissions and nav link
check('admin has catalog.edit', hasPermission(ok.me, 'catalog.edit'))
check('viewer lacks catalog.edit', !hasPermission(interpretAdminResponse(200, viewerBody).me, 'catalog.edit'))
check('null me has nothing', !hasPermission(null, 'overview.read'))
check('me without list has nothing', !hasPermission({}, 'overview.read'))
check('link shows for admin', showAdminLink('admin', ok.me))
check('link shows for viewer (overview.read)', showAdminLink('admin', interpretAdminResponse(200, viewerBody).me))
check('link hidden when denied', !showAdminLink('denied', null))
check('link hidden when signin', !showAdminLink('signin', null))
check('link hidden on error', !showAdminLink('error', null))
check('link hidden while loading', !showAdminLink('loading', null))
check('link hidden without overview.read', !showAdminLink('admin', { role: 'admin', permissions: [] }))

// Landing page areas
const fullMe = { role: 'admin', permissions: ['overview.read', 'catalog.edit', 'reports.review', 'help.read'] }
check('admin sees all four areas', adminAreasFor(fullMe).length === 4)
check('viewer sees only the overview', adminAreasFor(interpretAdminResponse(200, viewerBody).me).map((a) => a.key).join() === 'overview')
check('editor sees all four areas', adminAreasFor({ role: 'editor', permissions: ['overview.read', 'catalog.edit', 'reports.review', 'help.read'] }).length === 4)
check('a viewer with help.read sees overview and help', adminAreasFor({ role: 'viewer', permissions: ['overview.read', 'help.read'] }).map((a) => a.key).sort().join() === 'help,overview')
check('help area is ready and links to /admin/help', ADMIN_AREAS.some((a) => a.key === 'help' && a.ready === true && a.to === '/admin/help'))
check('catalog area is ready and links to /admin/catalog', ADMIN_AREAS.some((a) => a.key === 'catalog' && a.ready === true && a.to === '/admin/catalog'))
check('overview area is ready and links to /admin/overview', ADMIN_AREAS.some((a) => a.key === 'overview' && a.ready === true && a.to === '/admin/overview'))
check('areas not built yet are not ready', ADMIN_AREAS.filter((a) => !['help', 'catalog', 'overview'].includes(a.key)).every((a) => a.ready === false))
check('null me sees no areas', adminAreasFor(null).length === 0)
check('me without permissions sees no areas', adminAreasFor({ role: 'admin', permissions: [] }).length === 0)
check('every area has a link under /admin', ADMIN_AREAS.every((a) => isAdminPath(a.to)))
check('area keys are unique', new Set(ADMIN_AREAS.map((a) => a.key)).size === ADMIN_AREAS.length)
check('every area names a permission', ADMIN_AREAS.every((a) => typeof a.permission === 'string' && a.permission.length > 0))

// fetchAdminMe with a fake fetch
let seen = null
const fakeFetch = (status, body, boom) => async (url, opts) => {
  seen = { url, opts }
  if (boom) throw new Error('network down')
  return { status, json: async () => { if (body === undefined) throw new Error('no json'); return body } }
}

const noToken = await fetchAdminMe('https://api.test', null, fakeFetch(200, adminBody))
check('no token is signin without calling the server', noToken.state === 'signin' && seen === null)
const empty = await fetchAdminMe('https://api.test', '', fakeFetch(200, adminBody))
check('empty token is signin', empty.state === 'signin')

const good = await fetchAdminMe('https://api.test', 'tok123', fakeFetch(200, adminBody))
check('good response is admin', good.state === 'admin')
check('calls /admin/me', seen.url === 'https://api.test/admin/me')
check('sends bearer token', seen.opts.headers.Authorization === 'Bearer tok123')
check('sends no user id', !JSON.stringify(seen.opts).includes('user_id'))
check('403 from server is denied', (await fetchAdminMe('https://api.test', 't', fakeFetch(403, { detail: 'no' }))).state === 'denied')
check('401 from server is signin', (await fetchAdminMe('https://api.test', 't', fakeFetch(401, { detail: 'no' }))).state === 'signin')
check('network failure is error', (await fetchAdminMe('https://api.test', 't', fakeFetch(0, {}, true))).state === 'error')
check('unreadable body on 200 is error', (await fetchAdminMe('https://api.test', 't', fakeFetch(200, undefined))).state === 'error')
check('unreadable body on 403 is still denied', (await fetchAdminMe('https://api.test', 't', fakeFetch(403, undefined))).state === 'denied')

console.log(mismatches === 0 ? `PASS: 0 mismatches (${checks} checks)` : `FAIL: ${mismatches} mismatches (${checks} checks)`)
process.exit(mismatches === 0 ? 0 : 1)