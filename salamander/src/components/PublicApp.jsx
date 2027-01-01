import  { useLayoutEffect } from 'react'
import { Routes, Route, Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import LandingPage from './LandingPage'
import Brand from './Brand'
import Login from './Login'
import ForgotPassword from './ForgotPassword'
import Signup from './Signup'
import BookPage from './BookPage'
import { applyTheme, getCachedTheme, LANDING_THEME } from '../theme/themes'

function PublicApp({ onStudy }) {
    const navigate = useNavigate()
    const { search } = useLocation()

    useLayoutEffect(() => {
        applyTheme(LANDING_THEME)
        return () => { applyTheme(getCachedTheme()) }
    }, [])

    return (
        <div>
            <nav className="app-nav">
                <Brand to="/" />
                <Link to={{ pathname: '/login', search }}>Log in</Link>
                <Link to={{ pathname: '/signup', search }}>Sign up</Link>
            </nav>

            <Routes>
                <Route path="/" element={<LandingPage onStudy={onStudy} />} />
                <Route path="/login" element={<Login onSuccess={() => {}} switchToSignup={() => navigate({ pathname: '/signup', search })} />} />
                <Route path="/signup" element={<Signup onSuccess={() => {}} switchToLogin={() => navigate({ pathname: '/login', search })} />} />
                <Route path="/forgot-password" element={<ForgotPassword />} />
                <Route path="/book/:id" element={<BookPage userId={null} showWhy={false} canCompare={false} canFlag={false} />} />
                <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>

            <footer className="public-footer">
                <p>Salamander is also part of a university research study. Taking part is voluntary.</p>
                <button type="button" onClick={onStudy}>Take part in the study</button>
            </footer>
        </div>
    )
}

export default PublicApp