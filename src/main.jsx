import { StrictMode, useState, useEffect, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

const OfficeApp = lazy(() => import('./office/OfficeApp.jsx'))
const LoginPage = lazy(() => import('./components/LoginPage.jsx'))
const SignupPage = lazy(() => import('./components/SignupPage.jsx'))

function getRedirectPathForUser(user) {
  if (['admin', 'staff', 'OFFICE_STAFF', 'HOSPITAL_STAFF', 'OFFICE_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'].includes(user?.role)) {
    return '/office'
  }
  return '/'
}

function RootRouter() {
  const [pathname, setPathname] = useState(() => window.location.pathname || '/')

  useEffect(() => {
    const syncPath = () => setPathname(window.location.pathname || '/')
    window.addEventListener('popstate', syncPath)
    return () => window.removeEventListener('popstate', syncPath)
  }, [])

  const navigateRoot = (targetPath) => {
    window.history.pushState({}, '', targetPath)
    const [cleanPath, hashPart] = targetPath.split('#')
    setPathname(cleanPath || '/')
    if (hashPart !== undefined) {
      window.location.hash = hashPart
    }
  }

  const lowerPath = pathname.toLowerCase()

  if (lowerPath.startsWith('/office')) {
    return (
      <Suspense fallback={<div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f8fafc', color: '#475569' }}>Loading Office Management Panel...</div>}>
        <OfficeApp onNavigateRoot={navigateRoot} />
      </Suspense>
    )
  }

  if (lowerPath === '/login' || lowerPath === '/signin') {
    return (
      <Suspense fallback={<div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-primary)', color: 'var(--text-secondary)' }}>Loading Sign In Page...</div>}>
        <LoginPage
          onAuthSuccess={(user) => navigateRoot(getRedirectPathForUser(user))}
          onNavigateHome={() => navigateRoot('/')}
          onSwitchToSignup={() => navigateRoot('/signup')}
        />
      </Suspense>
    )
  }

  if (lowerPath === '/signup' || lowerPath === '/register') {
    return (
      <Suspense fallback={<div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-primary)', color: 'var(--text-secondary)' }}>Loading Sign Up Page...</div>}>
        <SignupPage
          onAuthSuccess={(user) => navigateRoot(getRedirectPathForUser(user))}
          onNavigateHome={() => navigateRoot('/')}
          onSwitchToLogin={() => navigateRoot('/login')}
        />
      </Suspense>
    )
  }

  return (
    <App
      onNavigateToOffice={() => navigateRoot('/office/login')}
      onNavigate={navigateRoot}
    />
  )
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <RootRouter />
  </StrictMode>,
)
