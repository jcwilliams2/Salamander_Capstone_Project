import { useState, useRef } from 'react'
import { Link } from 'react-router-dom'
import HCaptcha from '@hcaptcha/react-hcaptcha'
import { supabase } from '../lib/supabaseClient'
import { 
    validateRecoveryRequest, 
    friendlyRecoveryError,
    recoveryRedirectUrl,
    RECOVERY_REQUEST_MESSAGE,
} from '../lib/authValidation'
import AuthField from './AuthField'

function ForgotPassword() {
    const [email, setEmail] = useState('')
    const [captchaToken, setCaptchaToken] = useState(null)
    const [fieldErrors, setFieldErrors] = useState({})
    const [formError, setFormError] = useState('')
    const [sent, setSent] = useState(false)
    const [submitting, setSubmitting] = useState(false)
    const captcha = useRef(null)

    async function handleSubmit(e) {
        e.preventDefault()
        setFormError('')

        const problems = validateRecoveryRequest({ email })
        setFieldErrors(problems)
        if (Object.keys(problems).length > 0) return

        if (!captchaToken) {
            setFormError('Please complete the captcha check below.')
            return
        }

        setSubmitting(true)
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
            redirectTo: recoveryRedirectUrl(window.location.origin),
            captchaToken,
        })
        captcha.current?.resetCaptcha()
        setCaptchaToken(null)
        setSubmitting(false)

        if (error) {
            setFormError(friendlyRecoveryError(error, 'request'))
            return
        }
        setSent(true)
    }

    if (sent) {
        return (
            <div className="auth-page">
                <div className="auth-card">
                    <h2>Check your email</h2>
                    <p className="form-success" role="status">{RECOVERY_REQUEST_MESSAGE}</p>
                    <p className="auto-switch">
                        <Link to="/login">Back to log in</Link>
                    </p>
                </div>
            </div>
        )
    }

    return (
        <div className="auth-page">
            <form className="auth-card" onSubmit={handleSubmit} noValidate>
                <h2>Reset your password</h2>
                <p className="auth-subtitle">Enter the email address for your account and we will send you a link to choose a new password.</p>
                {formError && <p className="form-error" role="alert">{formError}</p>}
                <AuthField
                    id="forgot-email"
                    label="Email"
                    type="email"
                    value={email}
                    onChange={setEmail}
                    error={fieldErrors.email}
                    autoComplete="email"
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
                    {submitting ? 'Sending...' : 'Send reset link'}
                </button>
                <p className="auth-switch">
                    <Link to="/login">Back to log in</Link>
                </p>
            </form>
        </div>
    )
}

export default ForgotPassword