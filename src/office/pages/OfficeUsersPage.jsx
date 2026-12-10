import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  UserCog,
  UserPlus,
  Search,
  RefreshCw,
  Edit3,
  Trash2,
  Power,
  History,
  X,
  AlertCircle,
  CheckCircle2,
  Shield,
} from 'lucide-react';
import { officeApi } from '../../api/client';
import { StatusBadge } from '../components/StatusBadge';

const ROLE_OPTIONS = [
  { value: 'CUSTOMER', label: 'Customer' },
  { value: 'OFFICE_STAFF', label: 'Office Staff' },
  { value: 'HOSPITAL_STAFF', label: 'Hospital Staff' },
  { value: 'OFFICE_ADMIN', label: 'Office Admin' },
  { value: 'HOSPITAL_ADMIN', label: 'Hospital Admin' },
  { value: 'SUPER_ADMIN', label: 'Super Admin' },
];

const STATUS_OPTIONS = ['ACTIVE', 'INACTIVE', 'SUSPENDED'];

export function OfficeUsersPage({ officeId, role, currentUser, offices = [], refreshTrigger }) {
  const [users, setUsers] = useState([]);
  const [stats, setStats] = useState({
    total: 0,
    active: 0,
    inactive: 0,
    customers: 0,
    staffAndAdmins: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedbackMsg, setFeedbackMsg] = useState('');

  // Filters
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Form Modal (<dialog>)
  const formDialogRef = useRef(null);
  const [editingUser, setEditingUser] = useState(null);
  const [formState, setFormState] = useState({
    name: '',
    email: '',
    password: '',
    phone: '',
    role: 'CUSTOMER',
    accountStatus: 'ACTIVE',
    assignedOffice: officeId || '',
    assignedCounter: '',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Token History Modal (<dialog>)
  const historyDialogRef = useRef(null);
  const [historyData, setHistoryData] = useState(null);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Delete Confirmation Modal (<dialog>)
  const deleteDialogRef = useRef(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const isSuperAdmin = role === 'SUPER_ADMIN';

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await officeApi.getUsers({
        search: search.trim(),
        role: roleFilter,
        status: statusFilter,
        officeId: isSuperAdmin && officeId ? officeId : undefined,
      });
      if (res.success) {
        setUsers(res.data || []);
        if (res.stats) setStats(res.stats);
      }
    } catch (err) {
      setError(err.message || 'Failed to load user directory.');
    } finally {
      setLoading(false);
    }
  }, [search, roleFilter, statusFilter, officeId, isSuperAdmin]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadUsers();
    }, 180);
    return () => clearTimeout(timer);
  }, [loadUsers, refreshTrigger]);

  const openCreateModal = () => {
    setEditingUser(null);
    setFormError('');
    setFormState({
      name: '',
      email: '',
      password: '',
      phone: '',
      role: 'CUSTOMER',
      accountStatus: 'ACTIVE',
      assignedOffice: officeId || offices[0]?._id || '',
      assignedCounter: '',
    });
    if (formDialogRef.current && !formDialogRef.current.open) {
      formDialogRef.current.showModal();
    }
  };

  const openEditModal = (u) => {
    setEditingUser(u);
    setFormError('');
    setFormState({
      name: u.name || '',
      email: u.email || '',
      password: '',
      phone: u.phone || '',
      role: u.normalizedRole || u.role || 'CUSTOMER',
      accountStatus: u.accountStatus || 'ACTIVE',
      assignedOffice: u.assignedOffice?._id || u.assignedOffice || officeId || '',
      assignedCounter: u.assignedCounter || '',
    });
    if (formDialogRef.current && !formDialogRef.current.open) {
      formDialogRef.current.showModal();
    }
  };

  const closeFormModal = () => {
    if (formDialogRef.current?.open) {
      formDialogRef.current.close();
    }
  };

  const handleSaveUser = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      const payload = {
        name: formState.name.trim(),
        email: formState.email.trim(),
        phone: formState.phone.trim(),
        role: formState.role,
        accountStatus: formState.accountStatus,
        assignedCounter: formState.assignedCounter.trim(),
      };
      if (formState.role !== 'CUSTOMER' && formState.role !== 'SUPER_ADMIN') {
        payload.assignedOffice = formState.assignedOffice || null;
      }
      if (formState.password.trim()) {
        payload.password = formState.password;
      }

      if (editingUser) {
        const res = await officeApi.updateUser(editingUser._id, payload);
        if (res.success) {
          setFeedbackMsg(`Updated user ${res.data?.email || payload.email}.`);
          closeFormModal();
          await loadUsers();
        }
      } else {
        if (!formState.password || formState.password.length < 6) {
          throw new Error('Password must be at least 6 characters.');
        }
        const res = await officeApi.createUser(payload);
        if (res.success) {
          setFeedbackMsg(`Created user ${res.data?.email || payload.email}.`);
          closeFormModal();
          await loadUsers();
        }
      }
    } catch (err) {
      setFormError(err.message || 'Could not save user changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (u) => {
    const nextStatus = u.accountStatus === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    setError('');
    setFeedbackMsg('');
    try {
      const res = await officeApi.toggleUserStatus(u._id, nextStatus);
      if (res.success) {
        setFeedbackMsg(`${u.name} is now ${nextStatus}.`);
        await loadUsers();
      }
    } catch (err) {
      setError(err.message || 'Failed to update user status.');
    }
  };

  const openHistoryModal = async (u) => {
    setHistoryData({ user: u, tokens: [] });
    setLoadingHistory(true);
    if (historyDialogRef.current && !historyDialogRef.current.open) {
      historyDialogRef.current.showModal();
    }
    try {
      const res = await officeApi.getUserTokens(u._id);
      if (res.success && res.data) {
        setHistoryData(res.data);
      }
    } catch (err) {
      setError(err.message || 'Failed to load user token history.');
    } finally {
      setLoadingHistory(false);
    }
  };

  const openDeleteModal = (u) => {
    setDeleteTarget(u);
    if (deleteDialogRef.current && !deleteDialogRef.current.open) {
      deleteDialogRef.current.showModal();
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    try {
      const res = await officeApi.deleteUser(deleteTarget._id);
      if (res.success) {
        setFeedbackMsg(`Deleted account ${deleteTarget.email}.`);
        if (deleteDialogRef.current?.open) {
          deleteDialogRef.current.close();
        }
        setDeleteTarget(null);
        await loadUsers();
      }
    } catch (err) {
      setError(err.message || 'Failed to delete user.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h2 style={{ fontSize: '1.25rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <UserCog size={20} />
            <span>Manage Users</span>
          </h2>
          <p style={{ fontSize: '0.84rem', color: '#64748b', marginTop: '2px' }}>
            Real MongoDB user accounts, role assignments, account status toggles, and token booking history.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button type="button" onClick={loadUsers} className="btn-secondary" style={{ height: '36px', minHeight: '36px' }}>
            <RefreshCw size={14} />
            <span>Refresh</span>
          </button>
          <button type="button" onClick={openCreateModal} className="btn-primary" style={{ height: '36px', minHeight: '36px' }}>
            <UserPlus size={14} />
            <span>Add User</span>
          </button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <section className="office-kpi-grid" aria-label="User Directory Summary">
        <div className="office-kpi-card">
          <div className="office-kpi-label"><span>Total Users</span><UserCog size={15} color="#475569" /></div>
          <div className="office-kpi-value">{stats.total ?? 0}</div>
          <div className="office-kpi-sub">Visible in admin scope</div>
        </div>
        <div className="office-kpi-card">
          <div className="office-kpi-label"><span>Active Accounts</span><CheckCircle2 size={15} color="#059669" /></div>
          <div className="office-kpi-value">{stats.active ?? 0}</div>
          <div className="office-kpi-sub">Authorized to sign in</div>
        </div>
        <div className="office-kpi-card">
          <div className="office-kpi-label"><span>Inactive / Suspended</span><Power size={15} color="#dc2626" /></div>
          <div className="office-kpi-value">{stats.inactive ?? 0}</div>
          <div className="office-kpi-sub">Blocked from login</div>
        </div>
        <div className="office-kpi-card">
          <div className="office-kpi-label"><span>Customers</span><Shield size={15} color="#2563eb" /></div>
          <div className="office-kpi-value">{stats.customers ?? 0}</div>
          <div className="office-kpi-sub">{stats.staffAndAdmins ?? 0} staff & admins</div>
        </div>
      </section>

      {/* Banners */}
      {error && (
        <div role="alert" style={{ padding: '0.75rem 1rem', borderRadius: '8px', backgroundColor: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}
      {feedbackMsg && (
        <div role="status" style={{ padding: '0.75rem 1rem', borderRadius: '8px', backgroundColor: '#ecfdf5', border: '1px solid #a7f3d0', color: '#065f46', fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <CheckCircle2 size={16} />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {/* Search & Filters */}
      <section className="office-card" style={{ padding: '0.9rem 1.1rem', display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 240px', minWidth: '200px' }}>
          <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
          <input
            type="search"
            aria-label="Search users by name, email, or phone"
            placeholder="Search name, email, or phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="office-input"
            style={{ paddingLeft: '32px', height: '38px' }}
          />
        </div>

        <select
          aria-label="Filter users by role"
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="office-select"
          style={{ width: 'auto', minWidth: '150px', height: '38px' }}
        >
          <option value="ALL">All Roles</option>
          {ROLE_OPTIONS.map((r) => (
            <option key={r.value} value={r.value}>{r.label}</option>
          ))}
        </select>

        <select
          aria-label="Filter users by account status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="office-select"
          style={{ width: 'auto', minWidth: '140px', height: '38px' }}
        >
          <option value="ALL">All Statuses</option>
          {STATUS_OPTIONS.map((st) => (
            <option key={st} value={st}>{st}</option>
          ))}
        </select>
      </section>

      {/* Users Table */}
      <section className="office-card" style={{ overflow: 'hidden' }}>
        <div tabIndex={0} role="region" aria-labelledby="users-table-caption" className="table-wrapper">
          <table className="office-table office-table-responsive">
            <caption id="users-table-caption" className="visually-hidden">
              QueueLess managed user directory
            </caption>
            <thead>
              <tr>
                <th>User</th>
                <th>Email</th>
                <th>Phone</th>
                <th>Role</th>
                <th>Assigned Office</th>
                <th>Tokens</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && users.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: '2rem', color: '#64748b' }}>
                    Loading user directory...
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: '2rem', color: '#64748b' }}>
                    No users match the selected filters.
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const isSelf = currentUser?._id && String(currentUser._id) === String(u._id);
                  const activeStatus = u.accountStatus || 'ACTIVE';
                  return (
                    <tr key={u._id}>
                      <th scope="row">
                        <div>{u.name}</div>
                        <div style={{ fontSize: '0.72rem', fontWeight: 400, color: '#64748b' }}>
                          Joined {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '-'}
                        </div>
                      </th>
                      <td data-label="Email" style={{ fontSize: '0.82rem', color: '#334155' }}>{u.email}</td>
                      <td data-label="Phone" style={{ fontSize: '0.82rem', color: '#475569' }}>{u.phone || '—'}</td>
                      <td data-label="Role">
                        <span className="office-pill" style={{ backgroundColor: '#f1f5f9', color: '#0f172a', borderColor: '#cbd5e1' }}>
                          {u.normalizedRole || u.role}
                        </span>
                      </td>
                      <td data-label="Office" style={{ fontSize: '0.8rem', color: '#475569' }}>
                        {u.assignedOffice?.name || '—'}
                      </td>
                      <td data-label="Tokens" style={{ fontSize: '0.8rem' }}>
                        <strong>{u.tokenStats?.total ?? 0}</strong>{' '}
                        <span style={{ color: '#64748b' }}>({u.tokenStats?.active ?? 0} active)</span>
                      </td>
                      <td data-label="Status">
                        <StatusBadge status={activeStatus} />
                      </td>
                      <td data-label="Actions">
                        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            onClick={() => openHistoryModal(u)}
                            className="office-action-btn info"
                            title="View Token History"
                          >
                            <History size={13} />
                            <span>Tokens</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            className="office-action-btn"
                            title="Edit User"
                          >
                            <Edit3 size={13} />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            disabled={isSelf}
                            onClick={() => handleToggleStatus(u)}
                            className={`office-action-btn ${activeStatus === 'ACTIVE' ? 'warning' : 'success'}`}
                            title={isSelf ? 'Cannot deactivate your own active account' : activeStatus === 'ACTIVE' ? 'Deactivate User' : 'Activate User'}
                          >
                            <Power size={13} />
                            <span>{activeStatus === 'ACTIVE' ? 'Deactivate' : 'Activate'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={isSelf}
                            onClick={() => openDeleteModal(u)}
                            className="office-action-btn danger"
                            title={isSelf ? 'Cannot delete yourself' : 'Delete User'}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Native Create / Edit User Modal (<dialog>) */}
      <dialog ref={formDialogRef} className="office-dialog" aria-labelledby="user-form-dialog-title">
        <div className="office-dialog-header">
          <h2 id="user-form-dialog-title" style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
            {editingUser ? `Edit User — ${editingUser.name}` : 'Create New User Account'}
          </h2>
          <button type="button" onClick={closeFormModal} className="office-action-btn" aria-label="Close user modal">
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handleSaveUser} className="office-dialog-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          {formError && (
            <div role="alert" style={{ padding: '0.65rem 0.85rem', borderRadius: '6px', backgroundColor: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: '0.82rem' }}>
              {formError}
            </div>
          )}

          <div className="office-field-group">
            <label htmlFor="u-name">Full Name</label>
            <input
              id="u-name"
              type="text"
              required
              autoFocus
              value={formState.name}
              onChange={(e) => setFormState((s) => ({ ...s, name: e.target.value }))}
              className="office-input"
              placeholder="e.g. Priya Sharma"
            />
            <span className="office-field-error">Full name is required.</span>
          </div>

          <div className="office-field-group">
            <label htmlFor="u-email">Email Address</label>
            <input
              id="u-email"
              type="email"
              required
              value={formState.email}
              onChange={(e) => setFormState((s) => ({ ...s, email: e.target.value }))}
              className="office-input"
              placeholder="user@example.com"
            />
            <span className="office-field-error">Enter a valid email address.</span>
          </div>

          <div className="office-field-group">
            <label htmlFor="u-password">
              {editingUser ? 'New Password (leave blank to keep unchanged)' : 'Password (min 6 characters)'}
            </label>
            <input
              id="u-password"
              type="password"
              required={!editingUser}
              minLength={6}
              value={formState.password}
              onChange={(e) => setFormState((s) => ({ ...s, password: e.target.value }))}
              className="office-input"
              placeholder={editingUser ? 'Optional new password' : 'At least 6 characters'}
            />
            <span className="office-field-error">Password must be at least 6 characters.</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <div className="office-field-group">
              <label htmlFor="u-phone">Phone Number</label>
              <input
                id="u-phone"
                type="tel"
                value={formState.phone}
                onChange={(e) => setFormState((s) => ({ ...s, phone: e.target.value }))}
                className="office-input"
                placeholder="+91 9876543210"
              />
            </div>

            <div className="office-field-group">
              <label htmlFor="u-status">Account Status</label>
              <select
                id="u-status"
                value={formState.accountStatus}
                onChange={(e) => setFormState((s) => ({ ...s, accountStatus: e.target.value }))}
                className="office-select"
              >
                {STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <div className="office-field-group">
              <label htmlFor="u-role">Role</label>
              <select
                id="u-role"
                value={formState.role}
                onChange={(e) => setFormState((s) => ({ ...s, role: e.target.value }))}
                className="office-select"
              >
                {ROLE_OPTIONS.filter((r) => isSuperAdmin || r.value !== 'SUPER_ADMIN').map((r) => (
                  <option key={r.value} value={r.value}>{r.label}</option>
                ))}
              </select>
            </div>

            {isSuperAdmin && formState.role !== 'CUSTOMER' && formState.role !== 'SUPER_ADMIN' && (
              <div className="office-field-group">
                <label htmlFor="u-office">Assigned Office</label>
                <select
                  id="u-office"
                  value={formState.assignedOffice}
                  onChange={(e) => setFormState((s) => ({ ...s, assignedOffice: e.target.value }))}
                  className="office-select"
                >
                  <option value="">Select Office</option>
                  {offices.map((o) => (
                    <option key={o._id} value={o._id}>{o.name}</option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', paddingTop: '0.5rem', borderTop: '1px solid #e2e8f0' }}>
            <button type="button" onClick={closeFormModal} className="btn-secondary" style={{ height: '38px' }}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className="btn-primary" style={{ height: '38px' }}>
              {saving ? 'Saving...' : editingUser ? 'Save Changes' : 'Create User'}
            </button>
          </div>
        </form>
      </dialog>

      {/* Native User Token History Modal (<dialog>) */}
      <dialog ref={historyDialogRef} className="office-dialog" aria-labelledby="user-history-dialog-title">
        <div className="office-dialog-header">
          <h2 id="user-history-dialog-title" style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
            Token Booking History — {historyData?.user?.name || ''}
          </h2>
          <button
            type="button"
            onClick={() => historyDialogRef.current?.close()}
            className="office-action-btn"
            aria-label="Close token history modal"
          >
            <X size={15} />
          </button>
        </div>

        <div className="office-dialog-body">
          {loadingHistory ? (
            <p style={{ color: '#64748b', textAlign: 'center', padding: '1.5rem 0' }}>Loading token records...</p>
          ) : (historyData?.tokens || []).length === 0 ? (
            <p style={{ color: '#64748b', textAlign: 'center', padding: '1.5rem 0' }}>
              This user has not booked any tokens yet.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              {historyData.tokens.map((tok) => (
                <div
                  key={tok._id}
                  style={{
                    padding: '0.7rem 0.85rem',
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    backgroundColor: '#f8fafc',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '0.5rem',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontFamily: 'JetBrains Mono, monospace', fontSize: '0.86rem' }}>
                      {tok.tokenNumber}
                    </div>
                    <div style={{ fontSize: '0.76rem', color: '#475569' }}>
                      {tok.business?.name || 'Office'} • {tok.service?.name || 'Service'}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: '#64748b' }}>
                      Booked: {tok.joinedAt ? new Date(tok.joinedAt).toLocaleString() : tok.bookingDate}
                    </div>
                  </div>
                  <StatusBadge status={tok.status} />
                </div>
              ))}
            </div>
          )}
        </div>
      </dialog>

      {/* Native Confirm Delete Modal (<dialog>) */}
      <dialog ref={deleteDialogRef} className="office-dialog" aria-labelledby="delete-user-dialog-title">
        <div className="office-dialog-header">
          <h2 id="delete-user-dialog-title" style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
            Delete User Account?
          </h2>
          <button
            type="button"
            onClick={() => deleteDialogRef.current?.close()}
            className="office-action-btn"
            aria-label="Close confirmation dialog"
          >
            <X size={15} />
          </button>
        </div>
        <div className="office-dialog-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <p style={{ margin: 0, fontSize: '0.88rem', color: '#334155', lineHeight: 1.5 }}>
            Are you sure you want to permanently remove <strong>{deleteTarget?.name}</strong> ({deleteTarget?.email})?
            Historical queue records will retain anonymous audit metadata, while account login and OTP tokens will be revoked.
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
            <button
              type="button"
              autoFocus
              onClick={() => deleteDialogRef.current?.close()}
              className="btn-secondary"
              style={{ height: '38px' }}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={handleConfirmDelete}
              className="office-action-btn danger"
              style={{ height: '38px', padding: '0 1rem', fontSize: '0.85rem' }}
            >
              {deleting ? 'Deleting...' : 'Delete User'}
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
export default OfficeUsersPage;
