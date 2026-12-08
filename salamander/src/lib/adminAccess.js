export const ADMIN_PATH = '/admin'

const KNOWN_ROLES = ['admin', 'editor', 'viewer']

export function isAdminPath(pathname) {
    if (typeof pathname !== 'string') return false
    return pathname === ADMIN_PATH || pathname.startsWith(ADMIN_PATH + '/')
}

export function interpretAdminResponse(status, body) {
    if (
        status === 200 &&
        body &&
        KNOWN_ROLES.includes(body.role) &&
        Array.isArray(body.permissions)
    ) {
        return {
            state: 'admin',
            me: { email: body.email || '', role: body.role, permissions: body.permissions },
        }
    }
    if (status === 401) return { state: 'signin', me: null }
    if (status === 403) return { state: 'denied', me: null }
    return { state: 'error', me: null }
}

export async function fetchAdminMe(apiBase, token, fetchImpl = fetch) {
    if (!token) return { state: 'signin', me: null }
    try {
        const res = await fetchImpl(`${apiBase}/admin/me`, {
            headers: { Authorization: `Bearer ${token}` },
        })
        let body = null
        try {
            body = await res.json()
        } catch {
            body = null
        }
        return interpretAdminResponse(res.status, body)
    } catch {
        return { state: 'error', me: null }
    }
}

export function hasPermission(me, permission) {
    return !!me && Array.isArray(me.permissions) && me.permissions.includes(permission)
}

export function showAdminLink(state, me) {
    return state === 'admin' && hasPermission(me, 'overview.read')
}

export const ADMIN_AREAS = [
    {
        key: 'help',
        title: 'Help messages',
        text: 'Questions readers have sent. Reply, add internal notes, and change a message\'s status.',
        permission: 'help.read',
        to: '/admin/help',
        cta: 'Open inbox',
        ready: true,
    },
    {
        key: 'catalog',
        title: 'Manage catalog',
        text: 'Search the catalog and edit a book\'s title, author, description, tags, cover, or page count. A new title or description rebuilds its search data.',
        permission: 'catalog.edit',
        to: '/admin/catalog',
        cta: 'Open catalog tools',
        ready: true,
    },
    {
        key: 'overview',
        title: 'System overview',
        text: 'Catalog and inbox counts, API usage against each daily limit, bestseller freshness, and recent ingestion runs.',
        permission: 'overview.read',
        to: '/admin/overview',
        cta: 'Open overview',
        ready: true,
    },
    {
        key: 'reports',
        title: 'Reader reports',
        text: 'Page-count corrections readers have flagged, waiting for review.',
        permission: 'reports.review',
        to: '/admin/reports',
        cta: 'Review reports',
        ready: false,
    },
]

export function adminAreasFor(me) {
    return ADMIN_AREAS.filter((area) => hasPermission(me, area.permission))
}