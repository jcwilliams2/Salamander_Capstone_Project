const BLOCKED = ['/login', '/signup']

export function safeNext(value) {
    if (typeof value !== 'string' || value.length > 300) return null
    if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return null
    if ([...value].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)) return null
    const path = value.split(/[?#]/)[0]
    if (BLOCKED.includes(path)) return null
    return value
}

export function nextFromSearch(search) {
    return safeNext(new URLSearchParams(search || '').get('next'))
}

export function withNext(path, next) {
    const safe = safeNext(next)
    return safe ? `${path}?next=${encodeURIComponent(safe)}` : path
}