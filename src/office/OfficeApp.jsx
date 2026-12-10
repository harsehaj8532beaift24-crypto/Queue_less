import React, { useState, useEffect, useCallback, Suspense, lazy } from 'react';
import './office.css';
import { officeApi, getSocket } from '../api/client';
import { OfficeLayout } from './components/OfficeLayout';
import { OfficeLoginPage } from './pages/OfficeLoginPage';
import { OfficeDashboardPage } from './pages/OfficeDashboardPage';
import { OfficeQueuePage } from './pages/OfficeQueuePage';
import { OfficeServicesPage } from './pages/OfficeServicesPage';
import { OfficeStaffPage } from './pages/OfficeStaffPage';
import { OfficeUsersPage } from './pages/OfficeUsersPage';
import { OfficeCountersPage } from './pages/OfficeCountersPage';
import { OfficeAnalyticsPage } from './pages/OfficeAnalyticsPage';
import { OfficeHistoryPage } from './pages/OfficeHistoryPage';
import { OfficeSettingsPage } from './pages/OfficeSettingsPage';
import { OfficeVoiceCallsPage } from './pages/OfficeVoiceCallsPage';

const QRScannerView = lazy(() => import('../components/QRScannerView').then((m) => ({ default: m.QRScannerView })));

const OFFICE_ROUTES = [
  '/office/login',
  '/office/dashboard',
  '/office/queue',
  '/office/voice-calls',
  '/office/verify',
  '/office/services',
  '/office/staff',
  '/office/users',
  '/office/counters',
  '/office/analytics',
  '/office/history',
  '/office/settings',
];

function normalizeRoleClient(role) {
  const map = {
    customer: 'CUSTOMER',
    CUSTOMER: 'CUSTOMER',
    staff: 'OFFICE_STAFF',
    OFFICE_STAFF: 'OFFICE_STAFF',
    HOSPITAL_STAFF: 'HOSPITAL_STAFF',
    admin: 'OFFICE_ADMIN',
    OFFICE_ADMIN: 'OFFICE_ADMIN',
    HOSPITAL_ADMIN: 'HOSPITAL_ADMIN',
    super_admin: 'SUPER_ADMIN',
    SUPER_ADMIN: 'SUPER_ADMIN',
  };
  return map[role] || 'CUSTOMER';
}

export function OfficeApp({ onNavigateRoot }) {
  const [pathname, setPathname] = useState(() => window.location.pathname || '/office/dashboard');
  const [user, setUser] = useState(() => {
    try {
      const raw = localStorage.getItem('queueless_office_user');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [offices, setOffices] = useState([]);
  const [selectedOfficeId, setSelectedOfficeId] = useState('');
  const [verifyingSession, setVerifyingSession] = useState(true);
  const [isSocketConnected, setIsSocketConnected] = useState(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  const navigate = useCallback((targetPath) => {
    if (!targetPath.startsWith('/office')) {
      if (onNavigateRoot) {
        onNavigateRoot(targetPath);
        return;
      }
      window.history.pushState({}, '', targetPath);
      window.dispatchEvent(new PopStateEvent('popstate'));
      return;
    }
    window.history.pushState({}, '', targetPath);
    setPathname(targetPath);
  }, [onNavigateRoot]);

  // Listen to browser Back/Forward navigation
  useEffect(() => {
    const onPop = () => {
      setPathname(window.location.pathname || '/office/dashboard');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const loadOfficeContext = useCallback(async () => {
    const token = localStorage.getItem('queueless_office_token');
    if (!token) {
      setUser(null);
      setVerifyingSession(false);
      return;
    }
    try {
      const res = await officeApi.getMe();
      if (res.success && res.data?.user) {
        const fetchedUser = res.data.user;
        setUser(fetchedUser);
        localStorage.setItem('queueless_office_user', JSON.stringify(fetchedUser));
        const list = res.data.accessibleOffices || [];
        setOffices(list);

        const assignedId = fetchedUser.assignedOffice?._id || fetchedUser.assignedOffice || '';
        setSelectedOfficeId((prev) => {
          if (prev && list.some((o) => o._id === prev)) return prev;
          return assignedId || list[0]?._id || '';
        });
      }
    } catch {
      localStorage.removeItem('queueless_office_token');
      localStorage.removeItem('queueless_office_user');
      setUser(null);
    } finally {
      setVerifyingSession(false);
    }
  }, []);

  useEffect(() => {
    loadOfficeContext();
  }, [loadOfficeContext]);

  // Real-time Socket.IO room subscription for selected office
  useEffect(() => {
    if (!user) return;
    let socket;
    try {
      socket = getSocket();
      const role = normalizeRoleClient(user.role);

      const joinRooms = () => {
        setIsSocketConnected(true);
        if (selectedOfficeId) {
          socket.emit('join_office', selectedOfficeId);
          socket.emit('join_business', selectedOfficeId);
        }
        if (role === 'SUPER_ADMIN') {
          socket.emit('join_super_admin');
        }
      };

      if (socket.connected) joinRooms();

      const onConnect = () => joinRooms();
      const onDisconnect = () => setIsSocketConnected(false);
      const onUpdate = () => setRefreshTrigger((n) => n + 1);

      socket.on('connect', onConnect);
      socket.on('disconnect', onDisconnect);
      socket.on('office_queue_updated', onUpdate);
      socket.on('business_queue_updated', onUpdate);
      socket.on('queue_updated', onUpdate);
      socket.on('queue:updated', onUpdate);
      socket.on('token_status_changed', onUpdate);
      socket.on('token:created', onUpdate);
      socket.on('token:called', onUpdate);
      socket.on('token:serving', onUpdate);
      socket.on('token:completed', onUpdate);
      socket.on('token:skipped', onUpdate);
      socket.on('token:cancelled', onUpdate);
      socket.on('voiceCall:initiated', onUpdate);
      socket.on('voiceCall:ringing', onUpdate);
      socket.on('voiceCall:answered', onUpdate);
      socket.on('voiceCall:completed', onUpdate);
      socket.on('voiceCall:failed', onUpdate);
      socket.on('voiceCall:noAnswer', onUpdate);
      socket.on('voiceCall:arrivalConfirmed', onUpdate);
      socket.on('voiceCall:runningLate', onUpdate);
      socket.on('voiceCall:cancellationRequested', onUpdate);
      socket.on('voiceCall:updated', onUpdate);

      return () => {
        if (selectedOfficeId) {
          socket.emit('leave_office', selectedOfficeId);
        }
        socket.off('connect', onConnect);
        socket.off('disconnect', onDisconnect);
        socket.off('office_queue_updated', onUpdate);
        socket.off('business_queue_updated', onUpdate);
        socket.off('queue_updated', onUpdate);
        socket.off('queue:updated', onUpdate);
        socket.off('token_status_changed', onUpdate);
        socket.off('token:created', onUpdate);
        socket.off('token:called', onUpdate);
        socket.off('token:serving', onUpdate);
        socket.off('token:completed', onUpdate);
        socket.off('token:skipped', onUpdate);
        socket.off('token:cancelled', onUpdate);
        socket.off('voiceCall:initiated', onUpdate);
        socket.off('voiceCall:ringing', onUpdate);
        socket.off('voiceCall:answered', onUpdate);
        socket.off('voiceCall:completed', onUpdate);
        socket.off('voiceCall:failed', onUpdate);
        socket.off('voiceCall:noAnswer', onUpdate);
        socket.off('voiceCall:arrivalConfirmed', onUpdate);
        socket.off('voiceCall:runningLate', onUpdate);
        socket.off('voiceCall:cancellationRequested', onUpdate);
        socket.off('voiceCall:updated', onUpdate);
      };
    } catch {
      // Non-fatal if socket unavailable
    }
  }, [user, selectedOfficeId]);

  const handleLoginSuccess = async (loggedInUser) => {
    setUser(loggedInUser);
    await loadOfficeContext();
    navigate('/office/dashboard');
  };

  const handleLogout = () => {
    localStorage.removeItem('queueless_office_token');
    localStorage.removeItem('queueless_office_user');
    setUser(null);
    setOffices([]);
    setSelectedOfficeId('');
    navigate('/office/login');
  };

  // Force light theme inside Office Panel for clean enterprise consistency
  useEffect(() => {
    const prevTheme = document.documentElement.getAttribute('data-theme');
    document.documentElement.setAttribute('data-theme', 'light');
    return () => {
      if (prevTheme) document.documentElement.setAttribute('data-theme', prevTheme);
    };
  }, []);

  if (verifyingSession) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f8fafc', color: '#475569' }}>
        Verifying Office Portal session...
      </div>
    );
  }

  const role = user ? normalizeRoleClient(user.role) : null;
  const isAuthorizedOfficeUser = role && ['OFFICE_STAFF', 'HOSPITAL_STAFF', 'OFFICE_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'].includes(role);

  // Route protection: unauthenticated or CUSTOMER role goes to /office/login
  if (!user || !isAuthorizedOfficeUser || pathname === '/office/login' || pathname === '/office' || pathname === '/office/') {
    if (user && isAuthorizedOfficeUser && (pathname === '/office' || pathname === '/office/')) {
      navigate('/office/dashboard');
    } else if (!user || !isAuthorizedOfficeUser) {
      if (pathname !== '/office/login') {
        window.history.replaceState({}, '', '/office/login');
      }
      return (
        <OfficeLoginPage
          onLoginSuccess={handleLoginSuccess}
          onNavigateHome={() => navigate('/')}
        />
      );
    } else if (pathname === '/office/login') {
      return (
        <OfficeLoginPage
          onLoginSuccess={handleLoginSuccess}
          onNavigateHome={() => navigate('/')}
        />
      );
    }
  }

  const resolvedPath = OFFICE_ROUTES.includes(pathname) ? pathname : '/office/dashboard';

  // Role-based page access guard
  const adminOnlyPaths = ['/office/staff', '/office/users', '/office/analytics', '/office/settings'];
  const isStaffOnly = role === 'OFFICE_STAFF' || role === 'HOSPITAL_STAFF';
  const effectivePath = isStaffOnly && adminOnlyPaths.includes(resolvedPath)
    ? '/office/dashboard'
    : resolvedPath;

  return (
    <OfficeLayout
      currentPath={effectivePath}
      onNavigate={navigate}
      user={user}
      role={role}
      offices={offices}
      selectedOfficeId={selectedOfficeId}
      onSelectOffice={(id) => setSelectedOfficeId(id)}
      isSocketConnected={isSocketConnected}
      onLogout={handleLogout}
    >
      {effectivePath === '/office/dashboard' && (
        <OfficeDashboardPage
          officeId={selectedOfficeId}
          role={role}
          onNavigate={navigate}
          refreshTrigger={refreshTrigger}
        />
      )}
      {effectivePath === '/office/queue' && (
        <OfficeQueuePage
          officeId={selectedOfficeId}
          user={user}
          refreshTrigger={refreshTrigger}
        />
      )}
      {effectivePath === '/office/voice-calls' && (
        <OfficeVoiceCallsPage
          officeId={selectedOfficeId}
          role={role}
          user={user}
          refreshTrigger={refreshTrigger}
        />
      )}
      {effectivePath === '/office/verify' && (
        <div className="office-card" style={{ padding: '1.5rem', maxWidth: '760px' }}>
          <Suspense fallback={<div style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>Loading QR Pass Scanner...</div>}>
            <QRScannerView
              venue={offices.find((o) => o._id === selectedOfficeId) || offices[0] || null}
              onTokenAction={() => setRefreshTrigger((n) => n + 1)}
            />
          </Suspense>
        </div>
      )}
      {effectivePath === '/office/services' && (
        <OfficeServicesPage
          officeId={selectedOfficeId}
          role={role}
          refreshTrigger={refreshTrigger}
        />
      )}
      {effectivePath === '/office/staff' && (
        <OfficeStaffPage
          officeId={selectedOfficeId}
          role={role}
          refreshTrigger={refreshTrigger}
        />
      )}
      {effectivePath === '/office/users' && (
        <OfficeUsersPage
          officeId={selectedOfficeId}
          role={role}
          currentUser={user}
          offices={offices}
          refreshTrigger={refreshTrigger}
        />
      )}
      {effectivePath === '/office/counters' && (
        <OfficeCountersPage
          officeId={selectedOfficeId}
          role={role}
          refreshTrigger={refreshTrigger}
        />
      )}
      {effectivePath === '/office/analytics' && (
        <OfficeAnalyticsPage
          officeId={selectedOfficeId}
          refreshTrigger={refreshTrigger}
        />
      )}
      {effectivePath === '/office/history' && (
        <OfficeHistoryPage
          officeId={selectedOfficeId}
          refreshTrigger={refreshTrigger}
        />
      )}
      {effectivePath === '/office/settings' && (
        <OfficeSettingsPage
          officeId={selectedOfficeId}
          role={role}
          onOfficesChanged={loadOfficeContext}
          onSelectOffice={(id) => setSelectedOfficeId(id)}
        />
      )}
    </OfficeLayout>
  );
}

export default OfficeApp;
