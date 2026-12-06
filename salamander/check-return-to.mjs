import { safeNext, nextFromSearch, withNext } from './src/lib/returnTo.js'

let failures = 0, total = 0
function check(label, ok) { total++; if (!ok) { failures++; console.log(`FAIL: ${label}`) } }

check('a book path is allowed', safeNext('/book/abc-123') === '/book/abc-123')
check('a path with a query is allowed', safeNext('/catalog?q=dune') === '/catalog?q=dune')
check('a full URL is rejected', safeNext('https://evil.example/x') === null)
check('a protocol-relative URL is rejected', safeNext('//evil.example') === null)
check('a backslash trick is rejected', safeNext('/\\evil.example') === null)
check('a path without a leading slash is rejected', safeNext('book/1') === null)
check('control characters are rejected', safeNext('/book/1\n/x') === null)
check('the login page is rejected (no redirect loop)', safeNext('/login') === null && safeNext('/login?next=/book/1') === null)
check('the signup page is rejected (no redirect loop)', safeNext('/signup') === null)
check('a very long value is rejected', safeNext('/' + 'a'.repeat(400)) === null)
check('null and numbers are rejected', safeNext(null) === null && safeNext(5) === null && safeNext(undefined) === null)
check('next is read from a search string', nextFromSearch('?next=%2Fbook%2F42') === '/book/42')
check('a missing next gives null', nextFromSearch('') === null && nextFromSearch('?x=1') === null && nextFromSearch(undefined) === null)
check('an unsafe next in the search gives null', nextFromSearch('?next=https%3A%2F%2Fevil.example') === null)
check('withNext builds an encoded link', withNext('/signup', '/book/42') === '/signup?next=%2Fbook%2F42')
check('withNext leaves the path alone for an unsafe next', withNext('/signup', '//evil') === '/signup' && withNext('/login', null) === '/login')
check('withNext round-trips through nextFromSearch', nextFromSearch(withNext('/login', '/book/a b?x=1&y=2').split('?')[1] ? '?' + withNext('/login', '/book/a b?x=1&y=2').split('?')[1] : '') === '/book/a b?x=1&y=2')

console.log(`${failures === 0 ? 'PASS' : 'FAIL'}: ${failures} mismatches (${total} checks)`)
process.exit(failures === 0 ? 0 : 1)