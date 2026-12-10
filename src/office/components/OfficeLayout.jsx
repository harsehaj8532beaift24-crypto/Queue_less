import React, { useState } from 'react';
import {
  LayoutDashboard,
  ListOrdered,
  Layers,
  Users,
  UserCog,
  Monitor,
  BarChart3,
  History,
  Settings,
  LogOut,
  Menu,
  X,
  Building2,
  ArrowLeft,
  Radio,
  QrCode,
  PhoneCall,
} from 'lucide-react';

const NAV_ITEMS = [
  { path: '/office/dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['OFFICE_STAFF', 'HOSPITAL_STAFF', 'OFFICE_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'] },
  { path: '/office/queue', label: 'Live Queue', icon: ListOrdered, roles: ['OFFICE_STAFF', 'HOSPITAL_STAFF', 'OFFICE_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'] },
  { path: '/office/voice-calls', label: 'AI Customer Calls', icon: PhoneCall, roles: ['OFFICE_STAFF', 'HOSPITAL_STAFF', 'OFFICE_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'] },
  { path: '/office/verify', label: 'Verify QR Pass', icon: QrCode, roles: ['OFFICE_STAFF', 'HOSPITAL_STAFF', 'OFFICE_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'] },
  { path: '/office/services', label: 'Departments & Services', icon: Layers, roles: ['OFFICE_STAFF', 'HOSPITAL_STAFF', 'OFFICE_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'] },
  { path: '/office/counters', label: 'Counters', icon: Monitor, roles: ['OFFICE_STAFF', 'HOSPITAL_STAFF', 'OFFICE_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'] },
  { path: '/office/staff', label: 'Doctors & Staff', icon: Users, roles: ['OFFICE_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'] },
  { path: '/office/users', label: 'Manage Users', icon: UserCog, roles: ['OFFICE_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'] },
  { path: '/office/analytics', label: 'Analytics', icon: BarChart3, roles: ['OFFICE_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'] },
  { path: '/office/history', label: 'History & Audit', icon: History, roles: ['OFFICE_STAFF', 'HOSPITAL_STAFF', 'OFFICE_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'] },
  { path: '/office/settings', label: 'Office Settings', icon: Settings, roles: ['OFFICE_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'] },
];

export function OfficeLayout({
  currentPath,
  onNavigate,
  user,
  role,
  offices = [],
  selectedOfficeId,
  onSelectOffice,
  isSocketConnected,
  onLogout,
  children,
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const visibleNavItems = NAV_ITEMS.filter((item) => item.roles.includes(role));
  const currentOffice = offices.find((o) => o._id === selectedOfficeId) || offices[0];
  const currentNav = NAV_ITEMS.find((i) => i.path === currentPath);

  const handleNavClick = (path) => {
    setDrawerOpen(false);
    onNavigate(path);
  };

  return (
    <div className="office-shell">
      {/* Mobile Backdrop */}
      <div
        className={`office-drawer-backdrop ${drawerOpen ? 'open' : ''}`}
        onClick={() => setDrawerOpen(false)}
        aria-hidden="true"
      />

      {/* Dedicated Sidebar */}
      <aside className={`office-sidebar ${drawerOpen ? 'open' : ''}`} aria-label="Office Panel Navigation">
        <div className="office-sidebar-brand">
          <div className="office-sidebar-logo">
            <Building2 size={18} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: '1rem', color: '#0f172a', lineHeight: 1.2 }}>
              QueueLess
            </div>
            <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 500 }}>
              Office Operations Panel
            </div>
          </div>
          <button
            type="button"
            className="office-mobile-menu-btn btn-secondary"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close navigation menu"
            style={{ width: '30px', height: '30px', minHeight: '30px', padding: 0 }}
          >
            <X size={16} />
          </button>
        </div>

        <nav className="office-nav">
          <div className="office-nav-section">Operations</div>
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentPath === item.path;
            return (
              <button
                key={item.path}
                type="button"
                onClick={() => handleNavClick(item.path)}
                className={`office-nav-item ${isActive ? 'active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
              >
                <Icon size={17} />
                <span>{item.label}</span>
              </button>
            );
          })}

          <div className="office-nav-section" style={{ marginTop: '0.75rem' }}>Customer Portal</div>
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="office-nav-item"
            style={{ textDecoration: 'none' }}
          >
            <ArrowLeft size={17} />
            <span>Back to Public App</span>
          </a>
        </nav>

        <div className="office-sidebar-footer">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', marginBottom: '0.65rem' }}>
            <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#0f172a' }}>
              {user?.name}
            </span>
            <span style={{ fontSize: '0.73rem', color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {user?.email}
            </span>
            <div>
              <span className="badge badge-indigo" style={{ fontSize: '0.68rem', marginTop: '0.25rem' }}>
                {role}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="btn-secondary"
            style={{ width: '100%', height: '34px', minHeight: '34px', fontSize: '0.8rem' }}
          >
            <LogOut size={14} />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="office-main">
        <header className="office-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <button
              type="button"
              className="office-mobile-menu-btn btn-secondary"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={drawerOpen}
              style={{ width: '36px', height: '36px', minHeight: '36px', padding: 0 }}
            >
              <Menu size={18} />
            </button>
            <div>
              <h1 style={{ fontSize: '1.1rem', fontWeight: 700, margin: 0, color: '#0f172a' }}>
                {currentNav?.label || 'Office Portal'}
              </h1>
              {currentOffice && (
                <p style={{ fontSize: '0.76rem', color: '#64748b', margin: 0 }}>
                  {currentOffice.name} {currentOffice.officeCode ? `• ${currentOffice.officeCode}` : ''}
                </p>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            {/* Office Selector: editable for SUPER_ADMIN, locked badge for OFFICE_ADMIN / OFFICE_STAFF */}
            {role === 'SUPER_ADMIN' && offices.length > 0 ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <label htmlFor="super-office-select" style={{ margin: 0, fontSize: '0.76rem', fontWeight: 600, color: '#475569' }}>
                  Active Office:
                </label>
                <select
                  id="super-office-select"
                  value={selectedOfficeId || ''}
                  onChange={(e) => onSelectOffice(e.target.value)}
                  style={{ width: 'auto', minWidth: '220px', height: '34px', fontSize: '0.82rem', padding: '0 0.65rem' }}
                >
                  {offices.map((off) => (
                    <option key={off._id} value={off._id}>
                      {off.name} ({off.status || (off.isActive ? 'ACTIVE' : 'INACTIVE')})
                    </option>
                  ))}
                </select>
              </div>
            ) : currentOffice ? (
              <span className="badge badge-indigo" style={{ fontSize: '0.75rem', padding: '0.3rem 0.65rem' }}>
                <Building2 size={13} />
                {currentOffice.name}
              </span>
            ) : null}

            {/* Live Socket Status */}
            <span
              className={`badge ${isSocketConnected ? 'badge-emerald' : 'badge-amber'}`}
              style={{ fontSize: '0.74rem', padding: '0.3rem 0.65rem' }}
            >
              <Radio size={12} />
              {isSocketConnected ? 'Real-Time Sync' : 'Connecting...'}
            </span>
          </div>
        </header>

        <main className="office-content">{children}</main>
      </div>
    </div>
  );
}
