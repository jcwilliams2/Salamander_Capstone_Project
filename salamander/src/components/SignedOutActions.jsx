import { Link } from 'react-router-dom'
import { withNext } from '../lib/returnTo'

function SignedOutActions({ bookId }) {
    const next = `/book/${bookId}`
    return (
        <div style={{ marginBottom: '16px', padding: '12px', maxWidth: 360, boxSizing: 'border-box',
                background: 'var(--surface-alt)', border: '1px solid var(--border)', borderRadius: 8 }}>
            <p style={{ margin: '0 0 10px' }}>Sign up or log in to rate this book and add it to your library.</p>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <Link to={withNext('/signup', next)}>Sign up</Link>
                <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>or</span>
                <Link to={withNext('/login', next)}>Login in</Link>
            </div>
        </div>
    )
}

export default SignedOutActions