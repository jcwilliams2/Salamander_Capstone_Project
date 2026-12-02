import { useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { validateEmailChange, validatePasswordChange, friendlyAccountError } from '../lib/authValidation'
import AuthField from './AuthField'

function ChangeEmailForm({ currentEmail }) {
    const [newEmail, setNewEmail] = useState('')
    const [fieldErrors, setFieldErrors] = useState({})
    const [formError, setFormError] = useState('')
    const [sentTo, setSentTo] = useState('')
    const [submitting, setSubmitting] = useState(false)

    async function handleSubmit(e) {
        e.preventDefault()
        setFormError('')
        setSentTo('')

        const problems = validateEmailChange({ newEmail, currentEmail })
        setFieldErrors(problems)
        if (Object.keys(problems).length > 0) return

        setSubmitting(true)
        const target = newEmail.trim()
        const { error } = await supabase.auth.updateUser({ email: target })
        setSubmitting(false)

        if (error) {
            setFormError(friendlyAccountError(error, 'email'))
            return
        }
        setSentTo(target)
        setNewEmail('')
    }

    return (
        <form className="account-form" onSubmit={handleSubmit} noValidate>
            <h4>Change email</h4>
            <p className="field-hint">Your current email is {currentEmail}.</p>
            {formError && <p className="form-error" role="alert">{formError}</p>}
            {sentTo && (
                <p className="form-success" role="status">
                    We sent a confirmation link to {sentTo}. Your email changes once you open it. You may 
                    also gt a message at your current address to approve the change.
                </p>
            )}
            <AuthField
                id="account-new-email"
                label="New email"
                type="email"
                value={newEmail}
                onChange={setNewEmail}
                error={fieldErrors.newEmail}
                autoComplete="email"
            />
            <button type="submit" disabled={submitting}>
                {submitting ? 'Sending...' : 'Change email'}
            </button>
        </form>
    )
}

function ChangePasswordForm() {
    const [current, setCurrent] = useState('')
    const [next, setNext] = useState('')
    const [confirm, setConfirm] = useState('')
    const [fieldErrors, setFieldErrors] = useState({})
    const [formError, setFormError] = useState('')
    const [done, setDone] = useState(false)
    const [submitting, setSubmitting] = useState(false)

    async function handleSubmit(e) {
        e.preventDefault()
        setFormError('')
        setDone(false)

        const problems = validatePasswordChange({ current, next, confirm })
        setFieldErrors(problems)
        if (Object.keys(problems).length > 0) return

        setSubmitting(true)
        const { error } = await supabase.auth.updateUser({ password: next, current_password: current })
        setSubmitting(false)

        if (error) {
            setFormError(friendlyAccountError(error, 'password'))
            return
        }
        setDone(true)
        setCurrent('')
        setNext('')
        setConfirm('')
    }

    return (
        <form className="account-form" onSubmit={handleSubmit} noValidate>
            <h4>Change password</h4>
            {formError && <p className="form-error" role="alert">{formError}</p>}
            {done && <p className="form-success" role="status">Your password has been changed.</p>}
            <AuthField
                id="account-current-password"
                label="Current password"
                type="password"
                value={current}
                onChange={setCurrent}
                error={fieldErrors.current}
                autoComplete="current-password"
            />
            <AuthField
                id="account-new-password"
                label="New password"
                type="password"
                value={next}
                onChange={setNext}
                error={fieldErrors.next}
                hint="At least 8 characters, with a lowercase letter, an uppercase letter, a number, and a symbol."
                autoComplete="new-password"
            />
            <AuthField
                id="account-confirm-password"
                label="Confirm new password"
                type="password"
                value={confirm}
                onChange={setConfirm}
                error={fieldErrors.confirm}
                autoComplete="new-password"
            />
            <button type="submit" disabled={submitting}>
                {submitting ? 'Saving...' : 'Change password'}
            </button>
        </form>
    )
}

function AccountSettings({ email }) {
    return (
        <>
            <ChangeEmailForm currentEmail={email} />
            <ChangePasswordForm />
        </>
    )
}

export default AccountSettings