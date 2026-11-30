export const USERNAME_MIN = 3
export const USERNAME_MAX = 30
export const PASSWORD_MIN = 8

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