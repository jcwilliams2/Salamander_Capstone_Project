const api = (process.env.STAGING_API || '').replace(/\/+$/, '')
const web = (process.env.STAGING_WEB || '').replace(/\/+$/, '')
const prodApi = (process.env.PROD_API || '').replace(/\/+$/, '')
const bypass = process.env.VERCEL_BYPASS || ''

let mismatches = 0
let checks = 0
function check(label, ok) {
    checks += 1
    if (!ok) {
        mismatches += 1
        console.log(`FAIL: ${label}`)
    }
}

if (!api || !web) {
    console.log('Set STAGING_API and STAGING_WEB first (see the top of this file).')
    process.exit(1)
}

async function get(url, headers = {}) {
    try {
        return await fetch(url, { headers, redirect: 'follow' })
    } catch {
        return null
    }
}

const webHeaders = bypass ? { 'x-vercel-protection-bypass': bypass } : {}

// --- the API
const health = await get(`${api}/health`)
check('API answers on /health', health !== null && health.status === 200)
const body = health && health.status === 200 ? await health.json().catch(() => ({})) : {}
check('/health reports status ok', body.status === 'ok')
check('/health reports the staging environment', body.environment === 'staging')
check('staging API is a different service from production', !prodApi || prodApi !== api)

const allowed = await get(`${api}/health`, { Origin: web })
const allowOrigin = allowed ? allowed.headers.get('access-control-allow-origin') : null
check('API allows the staging site origin (CORS)', allowOrigin === web || allowOrigin === '*')

const stranger = await get(`${api}/health`, { Origin: 'https://not-allowed.example' })
const strangerOrigin = stranger ? stranger.headers.get('access-control-allow-origin') : null
check('API does not allow an unknown origin', strangerOrigin !== 'https://not-allowed.example')

// --- the front end
const home = await get(`${web}/`, webHeaders)
check('staging site answers', home !== null && (home.status === 200 || home.status === 401))
check('staging site is not blocked by Vercel protection (or a bypass was given)', home !== null && home.status === 200)
const html = home && home.status === 200 ? await home.text() : ''
check('staging site serves the app shell', html.includes('id="root"'))

const deep = await get(`${web}/reset-password`, webHeaders)
check('deep links work on staging (single-page rewrite)', deep !== null && deep.status === 200)

console.log(`${mismatches === 0 ? 'PASS' : 'FAIL'}: ${mismatches} mismatches (${checks} checks)`)
process.exit(mismatches === 0 ? 0 : 1)