function AuthField({ id, label, type = 'text', value, onChange, error, autoComplete, hint }) {
    const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined
    return (
        <div className="auth-field">
            <label htmlFor={id}>{label}</label>
            <input
                id={id}
                type={type}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                autoComplete={autoComplete}
                aria-invalid={error ? 'true' : undefined}
                aria-describedby={describedBy}
            />
            {error ? (
                <p id={`${id}-error`} className="field-error" role="alert">{error}</p>
            ) : hint ? (
                <p id={`${id}-hint`} className="field-hint">{hint}</p>
            ) : null}
        </div>
    )
}

export default AuthField