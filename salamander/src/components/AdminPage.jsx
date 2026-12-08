import { Link } from 'react-router-dom'
import { displayName } from '../lib/authValidation'
import { adminAreasFor } from '../lib/adminAccess'

export function NoAccess({ message }) {
    return (
        <main className="admin-page admin-narrow">
            <div className="admin-panel">
                <h1>You don't have access to this area</h1>
                <p>{message}</p>
                <div>
                    <Link className="admin-button" to="/">Back to Salamander</Link>
                </div>
            </div>
        </main>
    )
}

export default function AdminPage({ admin, user }) {
    if (admin.state === 'loading') return <p>Loading...</p>

    if (admin.state === 'error') {
        return (
            <NoAccess message="We couldn't check your access just now. Please refresh the page and try again." />
        )
    }

    if (admin.state !== 'admin') {
        return (
            <NoAccess message="The admin tools are limited to admin accounts. If you think you should have access, contact the person who runs Salamander." />
        )
    }

    const areas = adminAreasFor(admin.me)

    return (
        <main className="admin-page">
            <header className="admin-header">
                <h1>Admin</h1>
                <p>
                    Signed in as <strong>{displayName(user) || admin.me.email}</strong> 
                    <span className="admin-role">Role: {admin.me.role}</span>
                </p>
            </header>

            <section aria-labelledby="admin-where">
                <h2 id="admin-where">Where to</h2>
                <div className="admin-cards">
                    {areas.map((area) => (
                        <div className="admin-card" key={area.key}>
                            <h3>{area.title}</h3>
                            <p>{area.text}</p>
                            <div>
                                {area.ready ? (
                                    <Link className="admin-button" to={area.to}>{area.cta}</Link>
                                ) : (
                                    <span className="admin-soon">Coming soon</span>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            </section>
        </main>
    )
}