import { useState, useRef } from 'react'
import { Link } from 'react-router-dom'
import HCaptcha from '@hcaptcha/react-hcaptcha'
import { supabase } from '../lib/supabaseClient'
import { API } from '../lib/api'
import { validateLogin, friendlyAuthError, friendlyLoginReason, isEmailIdentifier } from '../lib/authValidation'
import AuthField from './AuthField'

async function loginWithEmail(email, password, captchaToken) {
    const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
        options: { captchaToken },
    })
    if (error) return { error: friendlyAuthError(error.message, 'login') }
    return { data }
}

async function loginWithUsername(username, password, captchaToken) {
    try {
        const response = await fetch(`${API}/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifier: username, password, captcha_token: captchaToken }),
        })
        const body = await response.json().catch(() => ({}))
        if (!response.ok) return { error: friendlyLoginReason(body?.detail) }

        const { data, error } = await supabase.auth.setSession({
            access_token: body.access_token,
            refresh_token: body.refresh_token,
        })
        if (error) return { error: friendlyLoginReason('other') }
        return { data }
    } catch {
        return { error: friendlyAuthError('Failed to fetch', 'login') }
    }
}

function Login({ onSuccess, switchToSignup }) {
    const [identifier, setIdentifier] = useState('')
    const [password, setPassword] = useState('')
    const [captchaToken, setCaptchaToken] = useState(null)
    const [fieldErrors, setFieldErrors] = useState({})
    const [formError, setFormError] = useState('')
    const [submitting, setSubmitting] = useState(false)
    const captcha = useRef(null)

    async function handleLogin(e) {
        e.preventDefault()
        setFormError('')

        const problems = validateLogin({ identifier, password })
        setFieldErrors(problems)
        if (Object.keys(problems).length > 0) return

        if (!captchaToken) {
            setFormError('Please complete the captcha check below.')
            return
        }

        setSubmitting(true)
        const result = isEmailIdentifier(identifier)
            ? await loginWithEmail(identifier.trim(), password, captchaToken)
            : await loginWithUsername(identifier.trim(), password, captchaToken)
        captcha.current?.resetCaptcha()
        setCaptchaToken(null)
        setSubmitting(false)

        if (result.error) {
            setFormError(result.error)
            return
        }

        onSuccess(result.data)
    }

    return (
        <div className="auth-page">
            <form className="auth-card" onSubmit={handleLogin} noValidate>
                <h2>Log in</h2>
                <p className="auth-subtitle">Welcome back. Pick up where you left off.</p>
                {formError && <p className="form-error" role="alert">{formError}</p>}
                <AuthField
                    id="login-identifier"
                    label="Email or username"
                    value={identifier}
                    onChange={setIdentifier}
                    error={fieldErrors.identifier}
                    autoComplete="username"
                />
                <AuthField
                    id="login-password"
                    label="Password"
                    type="password"
                    value={password}
                    onChange={setPassword}
                    error={fieldErrors.password}
                    autoComplete="current-password"
                />
                <div className="auth-captcha">
                    <HCaptcha
                        ref={captcha}
                        sitekey={import.meta.env.VITE_HCAPTCHA_SITEKEY}
                        onVerify={setCaptchaToken}
                        onExpire={() => setCaptchaToken(null)}
                    />
                </div>
                <button type="submit" className="auth-submit" disabled={submitting}>
                    {submitting ? 'Logging in...' : 'Log in'}
                </button>
                <p className="auth-switch">
                    <Link to="/forgot-password">Forgot your password?</Link>
                </p>
                <p className="auth-switch">
                    Don't have an account?{' '}
                    <button type="button" className="link-button" onClick={switchToSignup}>Sign up</button>
                </p>
            </form>
        </div>
    )
}

export default Login