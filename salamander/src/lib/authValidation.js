export const USERNAME_MIN = 3
export const USERNAME_MAX = 30
export const PASSWORD_MIN = 8
export const RECOVERY_PATH = '/reset-password'
export const RECOVERY_REQUEST_MESSAGE = 'If an account exists for that email, we have sent a link to reset the password. Check your inbox, and your spam folder if it does not arrive.'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const USERNAME_PATTERN = /^[A-Za-z0-9._-]+$/

export function validateEmail(email) {
    const value = String(email ?? '').trim()
    if (!value) return 'Enter your email address.'
    if (!EMAIL_PATTERN.test(value)) return 'Enter a valid email address, like name@example.com.'
    return ''
}

export function validateUsername(username) {
    const value = String(username ?? '')
    if (!value) return 'Choose a username.'
    if (value.length < USERNAME_MIN) return `Username must be at least ${USERNAME_MIN} characters.`
    if (value.length > USERNAME_MAX) return `Username must be ${USERNAME_MAX} characters or fewer.`
    if (!USERNAME_PATTERN.test(value)) return 'Use only letters, numbers, dots, dashes, and underscores.'
    return ''
}

export function validateNewPassword(password) {
    const value = String(password ?? '')
    if (!value) return 'Choose a password.'
    if (value.length < PASSWORD_MIN) return `Password must be at least ${PASSWORD_MIN} characters.`
    if (!/[a-z]/.test(value) || !/[A-Z]/.test(value) || !/[0-9]/.test(value) || !/[^A-Za-z0-9]/.test(value)) {
        return 'Include a lowercase letter, an uppercase letter, a number, and a symbol.'
    }
    return ''
}

function onlyProblems(candidate) {
    return Object.fromEntries(Object.entries(candidate).filter(([, message]) => message))
}

export function isEmailIdentifier(identifier) {
    return String(identifier ?? '').includes('@')
}

export function validateIdentifier(identifier) {
    const value = String(identifier ?? '').trim()
    if (!value) return 'Enter your email or username.'
    if (isEmailIdentifier(value)) return validateEmail(value)
    return ''
}

export function validateLogin({ identifier, password }) {
    return onlyProblems({
        identifier: validateIdentifier(identifier),
        password: String(password ?? '') ? '' : 'Enter your password.',
    })
}

export function validateSignup({ username, email, password }) {
    return onlyProblems({
        username: validateUsername(username),
        email: validateEmail(email),
        password: validateNewPassword(password),
    })
}

export function friendlyLoginReason(code) {
    switch (code) {
        case 'invalid':
            return 'Invalid email, useername, or password.'
        case 'captcha':
            return 'The captcha check expired. Please complete it again and retry.'
        case 'unconfirmed':
            return 'Please confirm your email first. Check your inbox for the confirmation link.'
        case 'rate_limited':
            return 'Too many attempts. Please wait a few minutes and try again.'
        default:
            return "We couldn't log you in. Please try again."
    }
}

export function friendlyAuthError(message, mode = 'login') {
    const text = String(message ?? '').toLowerCase()
    if (text.includes('already registered') || text.includes('already been registered')) {
        return 'An account with this email already exists. Try logging in instead.'
    }
    if (text.includes('weak') || text.includes('should contain at least one')) {
        return 'That password is too weak. Use at least 8 characters with a lowercase letter, an uppercase letter, a number, and a symbol.'
    }
    if (text.includes('captcha')) {
        return 'The captcha check expired. Please complete it again and retry.'
    }
    if (text.includes('rate limit') || text.includes('too many')) {
        return 'Too many attempts. Please wait a few minutes and try again.'
    }
    if (text.includes('email not confirmed')) {
        return 'Please confirm your email first. Check your inbox for the confirmation link.'
    }
    if (text.includes('invalid login') || text.includes('invalid credentials')) {
        return 'Invalid email or password.'
    }
    if (text.includes('network') || text.includes('failed to fetch')) {
        return "We couldn't reach the server. Check your connection and try again."
    }
    return mode === 'signup'
        ? "We couldn't create your account. Please try again."
        : "We couldn't log you in. Please try again."
}

export function displayName(user) {
    if (!user || user.is_anonymous) return ''
    const username = String(user.user_metadata?.username ?? '').trim()
    return username || String(user.email ?? '').trim()
}

export function validateEmailChange({ newEmail, currentEmail }) {
    const problem = validateEmail(newEmail)
    if (problem) return { newEmail: problem }
    if (String(newEmail).trim().toLowerCase() === String(currentEmail ?? '').trim().toLowerCase()) {
        return { newEmail: 'That is already your email address.' }
    }
    return {}
}

export function validatePasswordChange({ current, next, confirm }) {
    return onlyProblems({
        current: String(current ?? '') ? '' : 'Enter your current password.',
        next: validateNewPassword(next) || (next === current ? 'Choose a password that is different from your current one.' : ''),
        confirm: next !== confirm ? 'The two passwords do not match.' : '',
    })
}

export function friendlyAccountError(error, kind = 'email') {
    const code = String(error?.code ?? '')
    const text = String(error?.message ?? '').toLowerCase()
    if (code === 'email_exists' || text.includes('already been registered') || text.includes('already registered')) {
        return 'That email address is already in use.'
    }
    if (code === 'email_address_invalid') return 'Please use a different email address.'
    if (code === 'same_password') return 'Choose a password that is different from your current one.'
    if (code === 'weak_password') return 'That password is too weak. Try a longer one with a mix of characters.'
    if (code === 'reauthentication_needed' || text.includes('reauthenticat')) {
        return 'For security, please log out, log back in, and try again.'
    }
    if (code === 'invalid_credentials' || text.includes('current password')) {
        return 'Your current password is incorrect.'
    }
    if (code.includes('rate_limit') || text.includes('rate limit') || text.includes('too many')) {
        return 'Too many attempts. Please wait a few minutes and try again.'
    }
    if (text.includes('network') || text.includes('failed to fetch')) {
        return "We couldn't reach the server. Check your connection and try again."
    }
    return kind === 'password'
        ? "We couldn't change your password. Please try again."
        : "We couldn't change your email. Please try again."
}

export function recoveryRedirectUrl(origin) {
    return `${String(origin ?? '').replace(/\/+$/, '')}${RECOVERY_PATH}`
}

export function isRecoveryPath(pathname) {
    return String(pathname ?? '').replace(/\/+$/, '') === RECOVERY_PATH
}

export function recoveryLinkProblem(hash) {
    const text = String(hash ?? '').toLowerCase()
    if (!text.includes('error')) return ''
    if (text.includes('otp_expired') || text.includes('expired')) {
        return 'This reset link has expired. Request a new link to try again.'
    }
    return 'This reset link is not valid. Request a new link to try again.'
}

export function validateRecoveryRequest({ email }) {
    return onlyProblems({ email: validateEmail(email) })
}

export function validateRecoveryReset({ next, confirm }) {
    return onlyProblems({
        next: validateNewPassword(next),
        confirm: next !== confirm ? 'The two passwords do not match.' : '',
    })
}

export function friendlyRecoveryError(error, kind = 'request') {
    const code = String(error?.code ?? '')
    const text = String(error?.message ?? '').toLowerCase()
    if (code === 'weak_password' || text.includes('weak') || text.includes('should contain at least one')) {
        return 'That password is too weak. Use at least 8 characters with a lowercase letter, an uppercase letter, a number, and a symbol.'
    }
    if (code === 'same_password' || text.includes('different from the old')) {
        return 'Choose a password that is different from your old one.'
    }
    if (code === 'session_not_found' || code === 'reauthentication_needed' || text.includes('session missing') || text.includes('reauthenticat')) {
        return 'This reset link has expired. Request a new link to try again.'
    }
    if (code.includes('rate_limit') || text.includes('rate limit') || text.includes('too many')) {
        return 'Too many attempts. Please wait a few minutes and try again.'
    }
    if (text.includes('captcha')) {
        return 'The captcha check expired. Please complete it again and retry.'
    }
    if (text.includes('network') || text.includes('failed to fetch')) {
        return "We couldn't reach the server. Check your connection and try again."
    }
    return kind === 'reset'
        ? "We couldn't reset your password. Please try again."
        : "We couldn't send a reset link. Please try again."
}