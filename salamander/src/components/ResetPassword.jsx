import { useState, useLayoutEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import {
    validateRecoveryReset,
    friendlyRecoveryError,
    recoveryLinkProblem,
} from '../lib/authValidation'
import { applyTheme, getCachedTheme, LANDING_THEME } from '../theme/themes'
import Brand from './Brand'
import AuthField from './AuthField'

function ResetPassword({ session, onDone, onCancel }) {
    const navigate = useNavigate()
    const [next, setNext] = useState('')
    const [confirm, setConfirm] = useState('')
    const [fieldErrors, setFieldErrors] = useState({})
    const [formError, setFormError] = useState('')
    const [submitting, setSubmitting] = useState(false)
    const [finished, setFinished] = useState(false)
    const [linkProblem] = useState(() => recoveryLinkProblem(window.location.hash))

    useLayoutEffect(() => {
        applyTheme(LANDING_THEME)
        return () => { applyTheme(getCachedTheme()) }
    }, [])

    async function handleSubmit(e) {
        e.preventDefault()
        setFormError('')

        const problems = validateRecoveryReset({ next, confirm })
        setFieldErrors(problems)
        if (Object.keys(problems).length > 0) return

        setSubmitting(true)
        const { error } = await supabase.auth.updateUser({ password: next })
        setSubmitting(false)

        if (error) {
            setFormError(friendlyRecoveryError(error, 'reset'))
            return
        }

        await supabase.auth.signOut({ scope: 'others' })
        setNext('')
        setConfirm('')
        setFinished(true)
    }

    let body
    if (!session) {
        body = (
            <div className="auth-card">
                <h2>Reset link problem</h2>
                <p className="form-error" role="alert">
                    {linkProblem || 'This reset link has expired or was already used. Request a new link to try again.'}
                </p>
                <p className="auth-switch">
                    <Link to="/forgot-password" onClick={onCancel}>Request a new link</Link>
                </p>
            </div>
        )
    } else if (finished) {
        body = (
            <div className="auth-card">
                <h2>Password updated</h2>
                <p className="form-success" role="status">Your password has been changed and you are logged in.</p>
                <button type="button" className="auth-submit" onClick={onDone}>Continue to Salamander</button>
            </div>
        )
    } else {
        body = (
            <form className="auth-card" onSubmit={handleSubmit} noValidate>
                <h2>Choose a new password</h2>
                <p className="auth-subtitle">Pick a password you have not used with Salamander before.</p>
                {formError && <p className="form-error" role="alert">{formError}</p>}
                <AuthField
                    id="reset-new-password"
                    label="New password"
                    type="password"
                    value={next}
                    onChange={setNext}
                    error={fieldErrors.next}
                    hint="At least 8 characters, with a lowercase letter, an uppercase letter, a number, and a symbol."
                    autoComplete="new-password"
                />
                <AuthField
                    id="reset-confirm-password"
                    label="Confirm new password"
                    type="password"
                    value={confirm}
                    onChange={setConfirm}
                    error={fieldErrors.confirm}
                    autoComplete="new-password"
                />
                <button type="submit" className="auth-submit" disabled={submitting}>
                    {submitting ? 'Saving...' : 'Save new password'}
                </button>
                <p className="auth-switch">
                    <button type="button" className="link-button" onClick={() => { onCancel(); navigate('/') }}>Cancel</button>
                </p>
            </form>
        )
    }

    return (
        <div>
            <nav className="app-nav">
                <Brand to="/" />
            </nav>
            <div className="auth-page">{body}</div>
        </div>
    )
}

export default ResetPassword