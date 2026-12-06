import {
    RECOVERY_PATH,
    RECOVERY_REQUEST_MESSAGE,
    recoveryRedirectUrl,
    isRecoveryPath,
    recoveryLinkProblem,
    validateRecoveryRequest,
    validateRecoveryReset,
    friendlyRecoveryError,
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

// --- where the emailed link sends people
check('recovery path is /reset-password', RECOVERY_PATH === '/reset-password')
check('redirect url joins origin and path', recoveryRedirectUrl('https://salamander-capstone-project.vercel.app') === 'https://salamander-capstone-project.vercel.app/reset-password')
check('redirect url ignores a trailing slash on the origin', recoveryRedirectUrl('http://localhost:5173/') === 'http://localhost:5173/reset-password')
check('redirect url works for localhost', recoveryRedirectUrl('http://localhost:5173') === 'http://localhost:5173/reset-password')
check('recovery path is recognised', isRecoveryPath('/reset-password') === true)
check('recovery path with trailing slash is recognised', isRecoveryPath('/reset-password/') === true)
check('other paths are not recovery', isRecoveryPath('/login') === false && isRecoveryPath('/') === false)
check('null path is not recovery', isRecoveryPath(null) === false)

// --- reading a failed link
check('expired link is reported', recoveryLinkProblem('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired').includes('expired'))
check('any other link error is reported', recoveryLinkProblem('#error=access_denied&error_code=something_else') !== '')
check('a normal hash has no problem', recoveryLinkProblem('#access_token=abc&type=recovery') === '')
check('empty hash has no problem', recoveryLinkProblem('') === '')
check('null hash has no problem', recoveryLinkProblem(null) === '')

// --- step 1: asking for a link
check('valid email passes the request form', Object.keys(validateRecoveryRequest({ email: 'reader@example.com' })).length === 0)
check('empty email fails the request form', validateRecoveryRequest({ email: '' }).email !== undefined)
check('malformed email fails the request form', validateRecoveryRequest({ email: 'nope' }).email !== undefined)
check('a username is not accepted for recovery', validateRecoveryRequest({ email: 'reader_1' }).email !== undefined)
check('request message does not reveal whether the account exists', !/not found|no account|does not exist/i.test(RECOVERY_REQUEST_MESSAGE))
check('request message tells people what to do next', RECOVERY_REQUEST_MESSAGE.toLowerCase().includes('inbox'))

// --- step 2: choosing the new password
const good = { next: 'Newpassword1!', confirm: 'Newpassword1!' }
check('valid reset has no problems', Object.keys(validateRecoveryReset(good)).length === 0)
check('empty reset reports the new password', validateRecoveryReset({ next: '', confirm: '' }).next !== undefined)
check('short password fails', validateRecoveryReset({ next: 'Aa1!'.padEnd(PASSWORD_MIN - 1, 'x'), confirm: 'Aa1!'.padEnd(PASSWORD_MIN - 1, 'x') }).next !== undefined)
check('password missing a character kind fails', validateRecoveryReset({ next: 'longenough1', confirm: 'longenough1' }).next !== undefined)
check('mismatched confirmation fails', validateRecoveryReset({ next: 'Newpassword1!', confirm: 'Newpassword2!' }).confirm !== undefined)
check('mismatch does not flag the new password', validateRecoveryReset({ next: 'Newpassword1!', confirm: 'Newpassword2!' }).next === undefined)
check('missing confirmation fails', validateRecoveryReset({ next: 'Newpassword1!', confirm: '' }).confirm !== undefined)
check('reset does not ask for a current password', validateRecoveryReset(good).current === undefined)
check('undefined fields do not throw', Object.keys(validateRecoveryReset({})).length > 0)

// --- friendly errors
check('weak password is friendly', friendlyRecoveryError({ code: 'weak_password' }, 'reset').includes('too weak'))
check('same password is friendly', friendlyRecoveryError({ code: 'same_password' }, 'reset').includes('different'))
check('expired session says to request a new link', friendlyRecoveryError({ code: 'session_not_found' }, 'reset').includes('new link'))
check('missing auth session says to request a new link', friendlyRecoveryError({ message: 'Auth session missing!' }, 'reset').includes('new link'))
check('reauthentication says to request a new link', friendlyRecoveryError({ code: 'reauthentication_needed' }, 'reset').includes('new link'))
check('send rate limit is friendly', friendlyRecoveryError({ code: 'over_email_send_rate_limit' }, 'request').includes('Too many'))
check('rate limit text is friendly', friendlyRecoveryError({ message: 'email rate limit exceeded' }, 'request').includes('Too many'))
check('captcha failure is friendly', friendlyRecoveryError({ message: 'captcha verification process failed' }, 'request').toLowerCase().includes('captcha'))
check('network failure is friendly', friendlyRecoveryError({ message: 'Failed to fetch' }, 'request').includes('connection'))
check('unknown request error hides raw text', !friendlyRecoveryError({ message: 'pq: boom' }, 'request').includes('pq'))
check('unknown request error uses request wording', friendlyRecoveryError({ message: 'x' }, 'request').includes('reset link'))
check('unknown reset error uses reset wording', friendlyRecoveryError({ message: 'x' }, 'reset').includes('reset your password'))
check('missing error does not throw', friendlyRecoveryError(undefined, 'reset') !== '')

console.log(`${mismatches === 0 ? 'PASS' : 'FAIL'}: ${mismatches} mismatches (${checks} checks)`)
process.exit(mismatches === 0 ? 0 : 1)