import { useState, useRef } from 'react'
import HCaptcha from '@hcaptcha/react-hcaptcha'
import { supabase } from '../lib/supabaseClient'
import { validateSignup, friendlyAuthError, PASSWORD_MIN } from '../lib/authValidation'
import AuthField from './AuthField'

function Signup ({ onSuccess, switchToLogin }) {
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [username, setUsername] = useState('')
    const [captchaToken, setCaptchaToken] = useState(null)
    const [fieldErrors, setFieldErrors] = useState({})
    const [formError, setFormError] = useState('')
    const [submitting, setSubmitting] = useState(false)
    const [checkEmail, setCheckEmail] = useState(false)
    const captcha = useRef(null)

    async function handleSignup(e) {
        e.preventDefault()
        setFormError('')

        const problems = validateSignup({ username, email, password })
        setFieldErrors(problems)
        if (Object.keys(problems).length > 0) return

        if (!captchaToken) {
            setFormError('Please complete the captcha check below.')
            return
        }

        setSubmitting(true)
        const cleanUsername = username.trim()

        const { data: existing } = await supabase
            .from('profiles')
            .select('username')
            .eq('username', cleanUsername)
            .maybeSingle()

        if (existing) {
            setFieldErrors({ username: 'That username is already taken.' })
            setSubmitting(false)
            return
        }

        const { data, error } = await supabase.auth.signUp({ 
            email: email.trim(), 
            password,
            options: { data: { username: cleanUsername }, captchaToken },
        })
        captcha.current?.resetCaptcha()
        setCaptchaToken(null)
        setSubmitting(false)

        if (error) {
            setFormError(friendlyAuthError(error.message, 'signup'))
            return
        }

        if (!data?.session) {
            setCheckEmail(true)
            return
        }
        
        onSuccess(data)
    }

    if (checkEmail) {
        return (
            <div className="auth-page">
                <div className="auth-card">
                    <h2>Check your email</h2>
                    <p className="auth-subtitle" role="status">
                        We sent a confirmation link to <strong>{email.trim()}</strong>. 
                        Open it to finish creating your account, then log in.
                    </p>
                    <button type="button" className="auth-submit" onClick={switchToLogin}>Go to log in</button>
                </div>
            </div>
        )
    }

    return (
        <div className="auth-page">
            <form className="auth-card" onSubmit={handleSignup} noValidate>
                <h2>Create your account</h2>
                <p className="auth-subtitle">Rate books, build your library, and get recommendations that explain themselves.</p>
                {formError && <p className="form-error" role="alert">{formError}</p>}
                <AuthField
                    id="signup-username"
                    label="Username"
                    value={username}
                    onChange={setUsername}
                    error={fieldErrors.username}
                    autoComplete="username"
                />
                <AuthField
                    id="signup-email"
                    label="Email"
                    type="email"
                    value={email}
                    onChange={setEmail}
                    error={fieldErrors.email}
                    autoComplete="email"
                />
                <AuthField
                    id="signup-password"
                    label="Password"
                    type="password"
                    value={password}
                    onChange={setPassword}
                    error={fieldErrors.password}
                    hint={`At least ${PASSWORD_MIN} characters, with a lowercase letter, an uppercase letter, a number, and a symbol.`}
                    autoComplete="new-password"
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
                    {submitting ? 'Creating account...' : 'Sign up'}
                </button>
                <p className="auth-switch">
                    Already have an account?{' '}
                    <button type="button" className="link-button" onClick={switchToLogin}>Log in</button>
                </p>
            </form>
        </div>
    )
}

export default Signup