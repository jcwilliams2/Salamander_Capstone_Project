import {
    displayName,
    validateEmailChange,
    validatePasswordChange,
    friendlyAccountError,
    PASSWORD_MIN,
} from './src/lib/authValidation.js'

let mismatches = 0
let checks = 0
function check(label, ok) {
    checks += 1
    if (!ok) {
        mismatches += 1
        console.log(`FAIL: ${label}`)
    }
}

// --- what the nav bar shows
check('username is shown when present', displayName({ email: 'a@b.co', user_metadata: { username: 'reader_1' } }) === 'reader_1')
check('username is trimmed', displayName({ email: 'a@b.co', user_metadata: { username: '  reader_1 ' } }) === 'reader_1')
check('email is the fallback without a username', displayName({ email: 'a@b.co', user_metadata: {} }) === 'a@b.co')
check('email is the fallback without metadata', displayName({ email: 'a@b.co' }) === 'a@b.co')
check('blank username falls back to email', displayName({ email: 'a@b.co', user_metadata: { username: '   ' } }) === 'a@b.co')
check('anonymous study participants show nothing', displayName({ is_anonymous: true, email: '', user_metadata: {} }) === '')
check('anonymous wins even if a username exists', displayName({ is_anonymous: true, user_metadata: { username: 'x' } }) === '')
check('null user shows nothing', displayName(null) === '')
check('the email is not shown when a username exists', !displayName({ email: 'a@b.co', user_metadata: { username: 'reader_1' } }).includes('@'))

// --- changing email
check('a new valid email passes', Object.keys(validateEmailChange({ newEmail: 'new@example.com', currentEmail: 'old@example.com' })).length === 0)
check('empty new email fails', validateEmailChange({ newEmail: '', currentEmail: 'old@example.com' }).newEmail !== undefined)
check('malformed new email fails', validateEmailChange({ newEmail: 'nope', currentEmail: 'old@example.com' }).newEmail !== undefined)
check('same email fails', validateEmailChange({ newEmail: 'old@example.com', currentEmail: 'old@example.com' }).newEmail !== undefined)
check('same email in different case fails', validateEmailChange({ newEmail: ' OLD@example.com ', currentEmail: 'old@example.com' }).newEmail !== undefined)

// --- changing password
const good = { current: 'Oldpassword1!', next: 'Newpassword1!', confirm: 'Newpassword1!' }
check('a valid change passes', Object.keys(validatePasswordChange(good)).length === 0)
check('missing current password fails', validatePasswordChange({ ...good, current: '' }).current !== undefined)
check('short new password fails', validatePasswordChange({ ...good, next: 'Aa1!'.padEnd(PASSWORD_MIN - 1, 'x'), confirm: 'Aa1!'.padEnd(PASSWORD_MIN - 1, 'x') }).next !== undefined)
check('empty new password fails', validatePasswordChange({ ...good, next: '', confirm: '' }).next !== undefined)
check('mismatched confirmation fails', validatePasswordChange({ ...good, confirm: 'different123' }).confirm !== undefined)
check('same as current fails', validatePasswordChange({ current: 'Samepassword1!', next: 'Samepassword1!', confirm: 'Samepassword1!' }).next !== undefined)
check('empty form reports the current and new password fields', Object.keys(validatePasswordChange({})).sort().join() === 'current,next')

// --- friendly errors
check('email_exists code is friendly', friendlyAccountError({ code: 'email_exists' }).includes('already in use'))
check('already-registered message is friendly', friendlyAccountError({ message: 'A user with this email address has already been registered' }).includes('already in use'))
check('invalid email domain is friendly', friendlyAccountError({ code: 'email_address_invalid' }).includes('different email'))
check('same_password is friendly', friendlyAccountError({ code: 'same_password' }, 'password').includes('different'))
check('weak_password is friendly', friendlyAccountError({ code: 'weak_password' }, 'password').includes('too weak'))
check('reauthentication asks for a fresh login', friendlyAccountError({ code: 'reauthentication_needed' }, 'password').includes('log back in'))
check('wrong current password is friendly', friendlyAccountError({ code: 'invalid_credentials' }, 'password').includes('current password'))
check('rate limit code is friendly', friendlyAccountError({ code: 'over_email_send_rate_limit' }).includes('Too many'))
check('network error is friendly', friendlyAccountError({ message: 'Failed to fetch' }).includes('connection'))
check('unknown email error uses email wording', friendlyAccountError({ message: 'weird' }, 'email').includes('your email'))
check('unknown password error uses password wording', friendlyAccountError({ message: 'weird' }, 'password').includes('your password'))
check('unknown errors hide raw text', !friendlyAccountError({ message: 'pq: constraint xyz' }, 'email').includes('pq'))
check('null error does not throw', friendlyAccountError(null, 'password') !== '')

console.log(`${mismatches === 0 ? 'PASS' : 'FAIL'}: ${mismatches} mismatches (${checks} checks)`)
process.exit(mismatches === 0 ? 0 : 1)