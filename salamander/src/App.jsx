import { API } from './lib/api'
import { useState, useEffect, useRef } from 'react'
import { supabase } from './lib/supabaseClient'
import { EXPLORE_LEVELS } from './lib/exploreLevels'
import PublicApp from './components/PublicApp'
import ReturnTo from './components/ReturnTo'
import Onboarding from './components/Onboarding'
import { Routes, Route, NavLink, Navigate, useNavigate, useLocation } from 'react-router-dom'
import WantToReadPage from './components/WantToReadPage'
import CatalogPage from './components/CatalogPage'
import BookCardGrid from './components/BookCardGrid'
import DiversityPicks from './components/DiversityPicks'
import ExplorationControl from './components/ExplorationControl'
import ReadingDashboard from './components/ReadingDashboard'
import LibraryPage from './components/LibraryPage'
import BookPage from './components/BookPage'
import ComparePage from './components/ComparePage'
import StudyEntry from './components/StudyEntry'
import SurveyPage from './components/SurveyPage'
import StudyProgress from './components/StudyProgress'
import DigestBanner from './components/DigestBanner'
import SettingsPage from './components/SettingsPage'
import AdminPage from './components/AdminPage'
import AdminHelp from './components/AdminHelp'
import AdminCatalog from './components/AdminCatalog'
import AdminOverview from './components/AdminOverview'
import { useAdminMe } from './lib/useAdminMe'
import { showAdminLink } from './lib/adminAccess'
import ResetPassword from './components/ResetPassword'
import LandingPage from './components/LandingPage'
import Brand from './components/Brand'
import SavedTheme from './components/SavedTheme'
import { applyTheme, DEFAULT_THEME } from './theme/themes'
import { displayName, isRecoveryPath } from './lib/authValidation'

const navStyle = ({ isActive }) => ({ fontWeight: isActive ? 'bold' : 'normal'})

function App() {
  const [session, setSession] = useState(null)
  const [sessionChecked, setSessionChecked] = useState(false)
  const [recovering, setRecovering] = useState(() => isRecoveryPath(window.location.pathname))
  const [studyMode, setStudyMode] = useState(() => new URLSearchParams(window.location.search).has('study'))
  const [onboardingComplete, setOnboardingComplete] = useState(false)
  const [onboardingChecked, setOnboardingChecked] = useState(false)
  const [recommendations, setRecommendations] = useState([])
  const [explore, setExplore] = useState(0)
  const [arm, setArm] = useState(null)
  const [armChecked, setArmChecked] = useState(false)
  const requestId = useRef(0)
  const navigate = useNavigate()
  const pathname = useLocation().pathname
  const onHome = pathname === '/'
  const onSurvey = pathname === '/survey'
  const userId = session?.user.id
  const isAnonymous = Boolean(session?.user.is_anonymous)
  const armReady = !isAnonymous || armChecked
  const admin = useAdminMe(isAnonymous ? null : session)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setSessionChecked(true)
    })
    
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
      setSession(session)
      if (!session) {
        setOnboardingComplete(false)
        setOnboardingChecked(false)
        setRecommendations([])
        setExplore(0)
        setArm(null)
        setArmChecked(false)
      }
    })

    return () => listener.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!session) return

    fetch(`${API}/user-onboarding-status/${session.user.id}`)
      .then((res) => res.json())
      .then((data) => {
        setOnboardingComplete(data.onboarding_completed)
      })
      .catch((err) => console.error('Failed to check onboarding status', err))
      .finally(() => setOnboardingChecked(true))
  }, [session])

  useEffect(() => {
    if (!userId || !isAnonymous) return

    fetch(`${API}/study/arm/${userId}`)
      .then(async (res) => {
        const data = await res.json().catch(() => null)
        if (!res.ok || !data?.arm) throw new Error(`Unexpected response (${res.status})`)
        const index = EXPLORE_LEVELS.findIndex((l) => l.value === data.explore)
      setArm(data.arm)
      setExplore(index >= 0 ? index: 0)
      })
      .catch((err) => console.error('Failed to get study arm', err))
      .finally(() => setArmChecked(true))
  }, [userId, isAnonymous])

  useEffect(() => {
    if (!session || !armReady || !onboardingComplete || !onHome) return

    const mine = ++requestId.current
    fetch(`${API}/recommendations/personalized/${session.user.id}?explore=${EXPLORE_LEVELS[explore].value}`)
      .then(async (res) => {
        const data = await res.json().catch(() => null)
        if (!res.ok || !Array.isArray(data?.recommendations)) {
          throw new Error(`Unexpected response (${res.status})`)
        }
        if (mine === requestId.current) setRecommendations(data.recommendations)
      })
      .catch((err) => console.error('Failed to load recommendations', err))
      // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, armReady, onboardingComplete, onHome])

  useEffect(() => {
    if (!session || !isAnonymous || !armReady || !onboardingComplete || !onSurvey) return
    if (recommendations.length > 0) return

    const mine = ++requestId.current
    fetch(`${API}/recommendations/personalized/${session.user.id}?explore=${EXPLORE_LEVELS[explore].value}`)
      .then(async (res) => {
        const data = await res.json().catch(() => null)
        if (!res.ok || !Array.isArray(data?.recommendations)) {
          throw new Error(`Unexpected response (${res.status})`)
        }
        if (mine === requestId.current) setRecommendations(data.recommendations)
      })
      .catch((err) => console.error('Failed to load recommendations for survey', err))
    //eslint-disabled-next-line react-hooks/exhaustive-deps
  }, [session, isAnonymous, armReady, onboardingComplete, onSurvey])

  useEffect(() => {
    if (isAnonymous) applyTheme(DEFAULT_THEME)
  }, [isAnonymous])

  function handleOnboardingComplete(recs) {
    setRecommendations(recs)
    setOnboardingComplete(true)
  }

  function handleExploreChange(index) {
    setExplore(index)
    const mine = ++requestId.current
    fetch(`${API}/recommendations/personalized/${session.user.id}?explore=${EXPLORE_LEVELS[index].value}`)
      .then(async (res) => {
        const data = await res.json().catch(() => null)
        if (!res.ok || !Array.isArray(data?.recommendations)) {
          throw new Error(`Unexpected response (${res.status})`)
        }
        if (mine === requestId.current) setRecommendations(data.recommendations)
      })
      .catch((err) => console.error('Failed to update recommendations', err))
  }

  function handleRecommendationStatusChange(book, status) {
    if (status === 'want_to_read') {
      setRecommendations((prev) => prev.filter((b) => b.id !== book.id))
    }
  }
  
  if (!sessionChecked) {
    return <p>Loading...</p>
  }

  if (recovering) {
    return (
      <ResetPassword
        session={session}
        onCancel={() => { setRecovering(false); supabase.auth.signOut() }}
        onDone={() => { setRecovering(false); navigate('/welcome', { replace: true }) }}
      />
    )
  }

  if (!session) {
    if (studyMode) {
      return <StudyEntry onStarted={() => {}} onLogin={() => setStudyMode(false)} />
    }
    return <PublicApp onStudy={() => setStudyMode(true)} />
  }

  if (!armReady) {
    return <p>Loading...</p>
  }

  if (isAnonymous && !arm) {
    return <p>We couldn't start your session. Please refresh the page and try again.</p>
  }

  if (!onboardingChecked) {
    return <p>Loading...</p>
  }

  if (!onboardingComplete) {
    return <Onboarding userId={session.user.id} onComplete={handleOnboardingComplete} required={isAnonymous} />
  }

  return (
      <div>
        {!isAnonymous && <SavedTheme userId={session.user.id} />}
        <nav className="app-nav">
          <Brand to="/welcome" />
          <NavLink to="/" end style={navStyle}>Recommendations</NavLink>
          <NavLink to="/catalog" style={navStyle}>Catalog</NavLink>
          {!isAnonymous && <NavLink to="/library" style={navStyle}>Library</NavLink>}
          <NavLink to="/want-to-read" style={navStyle}>Want to Read</NavLink>
          <NavLink to="/history" style={navStyle}>Reading History</NavLink>
          {showAdminLink(admin.state, admin.me) && <NavLink to="/admin" style={navStyle}>Admin</NavLink>}
          {isAnonymous && <NavLink to="/survey" style={navStyle}>Finish & take survey</NavLink>}
          {displayName(session.user) && (
            <span className="nav-email" title={session.user.email}>{displayName(session.user)}</span>
          )}
          {!isAnonymous && (
            <NavLink to="/settings" style={navStyle} aria-label="Settings" title="Settings">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
                style={{ display: 'block' }}>
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
            </NavLink>
          )}
          {!session.user.is_anonymous && <button onClick={() => supabase.auth.signOut()}>Log out</button>}
        </nav>

        {!isAnonymous && <DigestBanner userId={session.user.id} />}
        
        <Routes>
          <Route
            path="/"
            element={
              <div>
                <h2>Your Recommendations</h2>
                {recommendations.some((b) => b.id) && (!isAnonymous || arm === 'B') && (
                  <ExplorationControl level={explore} onChange={handleExploreChange} />
                )}
                {isAnonymous && (
                  <p style={{ maxWidth: '640px', margin: '0 auto 16px', textAlign: 'center' }}>
                    Browse your recommendations and mark at least 10 books using the vote buttons. When you're
                    done, choose "Finish & take survey" in the menu.
                  </p>
                )}
                <BookCardGrid books={recommendations} userId={session.user.id} onStatusChange={handleRecommendationStatusChange} />
                <DiversityPicks userId={session.user.id} />
              </div>
            }
          />
          <Route path="/welcome" element={<LandingPage signedIn />} />
          <Route path="/catalog" element={<CatalogPage userId={session.user.id} showWhy={!isAnonymous} />} />
          <Route path="/want-to-read" element={<WantToReadPage userId={session.user.id} />} />
          {!isAnonymous && <Route path="/library" element={<LibraryPage userId={session.user.id} />} />}
          {!isAnonymous && <Route path="/settings" element={<SettingsPage userId={session.user.id} user={session.user} token={session.access_token} />} />}
          <Route path="/book/:id" element={<BookPage userId={session.user.id} showWhy={!isAnonymous} canCompare={!isAnonymous} canFlag={!isAnonymous} />} />
          {!isAnonymous && <Route path="/compare" element={<ComparePage />} />}
          <Route path="/history" element={<ReadingDashboard userId={session.user.id} showGoal={!isAnonymous} />} />
          <Route path="/survey" element={<SurveyPage userId={session.user.id} recommendations={recommendations} />} />
          <Route path="/login" element={<ReturnTo />} />
          <Route path="/signup" element={<ReturnTo />} />
          <Route path="/admin" element={<AdminPage admin={admin} user={session.user} />} />
          <Route path="/admin/help" element={<AdminHelp admin={admin} session={session} />} />
          <Route path="/admin/catalog" element={<AdminCatalog admin={admin} session={session} />} />
          <Route path="/admin/overview" element={<AdminOverview admin={admin} session={session} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>

        {isAnonymous && !onSurvey && <StudyProgress userId={session.user.id} />}
      </div>
    )
}

export default App
