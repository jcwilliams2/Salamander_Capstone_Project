import {
    validateEmail,
    validateUsername,
    validateNewPassword,
    validateLogin,
    validateSignup,
    friendlyAuthError,
    friendlyLoginReason,
    isEmailIdentifier,
    validateIdentifier,
    USERNAME_MIN,
    USERNAME_MAX,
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

// --- email
check('valid email passes', validateEmail('reader@example.com') === '')
check('email with surrounding spaces passes', validateEmail('  reader@example.com ') === '')
check('empty email fails', validateEmail('') !== '')
check('whitespace-only email fails', validateEmail('   ') !== '')
check('missing @ fails', validateEmail('reader.example.com') !== '')
check('missing domain dot fails', validateEmail('reader@example') !== '')
check('space inside email fails', validateEmail('rea der@example.com') !== '')
check('null email fails without throwing', validateEmail(null) !== '')

// --- username
check('normal username passes', validateUsername('jerlisa_w') === '')
check('minimum length passes', validateUsername('a'.repeat(USERNAME_MIN)) === '')
check('maximum length passes', validateUsername('a'.repeat(USERNAME_MAX)) === '')
check('too short fails', validateUsername('a'.repeat(USERNAME_MIN - 1)) !== '')
check('too long fails', validateUsername('a'.repeat(USERNAME_MAX + 1)) !== '')
check('empty username fails', validateUsername('') !== '')
check('space inside username fails', validateUsername('two words') !== '')
check('symbol in username fails', validateUsername('bad$name') !== '')
check('dots, dashes, underscores allowed', validateUsername('a.b-c_d') === '')

// --- password
const STRONG = 'Aa1!'
check('minimum length password passes', validateNewPassword(STRONG + 'x'.repeat(PASSWORD_MIN - STRONG.length)) === '')
check('short password fails', validateNewPassword(STRONG + 'x'.repeat(PASSWORD_MIN - STRONG.length - 1)) !== '')
check('password without a lowercase letter fails', validateNewPassword('ABCDEFG1!') !== '')
check('password without an uppercase letter fails', validateNewPassword('abcdefg1!') !== '')
check('password without a number fails', validateNewPassword('Abcdefgh!') !== '')
check('password without a symbol fails', validateNewPassword('Abcdefg12') !== '')
check('password with all four kinds passes', validateNewPassword('Abcdefg1!') === '')
check('a weak password message names the rules', validateNewPassword('abcdefgh').includes('symbol'))
check('empty password fails', validateNewPassword('') !== '')

// --- whole forms
check('valid login with an email has no problems', Object.keys(validateLogin({ identifier: 'a@b.co', password: 'x' })).length === 0)
check('valid login with a username has no problems', Object.keys(validateLogin({ identifier: 'reader_1', password: 'x' })).length === 0)
check('login with nothing reports both fields', Object.keys(validateLogin({ identifier: '', password: '' })).sort().join() === 'identifier,password')
check('login does not enforce the signup password length', validateLogin({ identifier: 'a@b.co', password: 'abc' }).password === undefined)
check('login with a malformed email is rejected', validateLogin({ identifier: 'a@b', password: 'x' }).identifier !== undefined)
check('login does not apply signup username rules', validateIdentifier('Old User Name') === '')
check('valid signup has no problems', Object.keys(validateSignup({ username: 'reader1', email: 'a@b.co', password: 'Longenough1!' })).length === 0)
check('signup with nothing reports all three fields', Object.keys(validateSignup({})).sort().join() === 'email,password,username')
check('signup reports only the bad field', Object.keys(validateSignup({ username: 'reader1', email: 'nope', password: 'Longenough1!' })).join() === 'email')

// --- email or username
check('identifier with @ is an email', isEmailIdentifier('a@b.co') === true)
check('identifier without @ is a username', isEmailIdentifier('reader_1') === false)
check('null identifier is not an email', isEmailIdentifier(null) === false)
check('usernames can never contain @', validateUsername('bad@name') !== '')

// --- login reasons from the backend
check('invalid reason is friendly', friendlyLoginReason('invalid').includes('Invalid'))
check('captcha reason is friendly', friendlyLoginReason('captcha').includes('captcha'))
check('unconfirmed reason is friendly', friendlyLoginReason('unconfirmed').includes('confirm'))
check('rate limited reason is friendly', friendlyLoginReason('rate_limited').includes('Too many'))
check('unknown reason falls back', friendlyLoginReason('???').includes('log you in'))

// --- friendly errors
check('weak_password message is friendly', friendlyAuthError('Password should contain at least one character of each: abc, ABC, 123', 'signup').includes('too weak'))
check('weak password text from Supabase is friendly', friendlyAuthError('Password is known to be weak and easy to guess', 'signup').includes('too weak'))
check('already-registered message maps to login hint', friendlyAuthError('User already registered', 'signup').includes('logging in'))
check('captcha error is friendly', friendlyAuthError('captcha verification process failed').toLowerCase().includes('captcha'))
check('rate limit error is friendly', friendlyAuthError('email rate limit exceeded').includes('Too many'))
check('invalid credentials is friendly', friendlyAuthError('Invalid login credentials') === 'Invalid email or password.')
check('unconfirmed email is friendly', friendlyAuthError('Email not confirmed').includes('confirm'))
check('network error is friendly', friendlyAuthError('Failed to fetch').includes('connection'))
check('unknown signup error hides raw text', !friendlyAuthError('pq: duplicate key value violates', 'signup').includes('pq'))
check('unknown login error uses login wording', friendlyAuthError('weird', 'login').includes('log you in'))
check('empty error does not throw', friendlyAuthError(undefined, 'signup') !== '')

console.log(`${mismatches === 0 ? 'PASS' : 'FAIL'}: ${mismatches} mismatches (${checks} checks)`)
process.exit(mismatches === 0 ? 0 : 1)