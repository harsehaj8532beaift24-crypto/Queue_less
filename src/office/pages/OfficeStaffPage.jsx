import React, { useState, useEffect, useCallback } from 'react';
import { UserPlus, RefreshCw, AlertCircle, Edit3, Trash2, History } from 'lucide-react';
import { officeApi } from '../../api/client';
import { StatusBadge } from '../components/StatusBadge';
import { OfficeModal } from '../components/OfficeModal';

export function OfficeStaffPage({ officeId, role, refreshTrigger }) {
  const [staffList, setStaffList] = useState([]);
  const [counters, setCounters] = useState([]);
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [deptModalStaff, setDeptModalStaff] = useState(null);
  const [editDepts, setEditDepts] = useState([]);
  const [editModalStaff, setEditModalStaff] = useState(null);
  const [editForm, setEditForm] = useState({
    name: '',
    phone: '',
    role: 'HOSPITAL_STAFF',
    specialization: '',
    isDoctor: false,
    assignedCounterId: '',
    status: 'ACTIVE',
  });
  const [historyModal, setHistoryModal] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    phone: '',
    assignedCounterId: '',
    assignedServices: [],
    role: 'HOSPITAL_STAFF',
    specialization: '',
    isDoctor: false,
  });

  const canManage = ['OFFICE_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'].includes(role);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [stRes, cntRes, svcRes] = await Promise.all([
        officeApi.getStaff(officeId),
        officeApi.getCounters(officeId),
        officeApi.getServices(officeId),
      ]);
      if (stRes.success) setStaffList(stRes.data || []);
      if (cntRes.success) setCounters(cntRes.data || []);
      if (svcRes.success) setServices(svcRes.data || []);
    } catch (err) {
      setError(err.message || 'Failed to load staff directory.');
    } finally {
      setLoading(false);
    }
  }, [officeId]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshTrigger]);

  const handleCreateStaff = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await officeApi.createStaff({
        officeId,
        ...form,
      });
      setModalOpen(false);
      setForm({
        name: '',
        email: '',
        password: '',
        phone: '',
        assignedCounterId: '',
        assignedServices: [],
        role: 'HOSPITAL_STAFF',
        specialization: '',
        isDoctor: false,
      });
      await loadData();
    } catch (err) {
      setError(err.message || 'Failed to add staff/doctor.');
    } finally {
      setSaving(false);
    }
  };

  const handleAssignCounter = async (staffId, counterId) => {
    try {
      await officeApi.updateStaff(staffId, { officeId, assignedCounterId: counterId || '' });
      await loadData();
    } catch (err) {
      setError(err.message || 'Failed to update counter assignment.');
    }
  };

  const handleStatusChange = async (staffId, nextStatus) => {
    try {
      await officeApi.updateStaff(staffId, { officeId, status: nextStatus });
      await loadData();
    } catch (err) {
      setError(err.message || 'Failed to update staff status.');
    }
  };

  const openDeptModal = (st) => {
    setDeptModalStaff(st);
    setEditDepts((st.assignedServices || []).map((s) => s._id || s));
  };

  const handleSaveDepartments = async (e) => {
    e.preventDefault();
    if (!deptModalStaff) return;
    setSaving(true);
    try {
      await officeApi.updateStaff(deptModalStaff._id, {
        officeId,
        assignedServices: editDepts,
      });
      setDeptModalStaff(null);
      await loadData();
    } catch (err) {
      setError(err.message || 'Failed to update department assignments.');
    } finally {
      setSaving(false);
    }
  };

  const toggleServiceSelection = (svcId) => {
    setForm((prev) => ({
      ...prev,
      assignedServices: prev.assignedServices.includes(svcId)
        ? prev.assignedServices.filter((id) => id !== svcId)
        : [...prev.assignedServices, svcId],
    }));
  };

  const toggleEditDept = (svcId) => {
    setEditDepts((prev) =>
      prev.includes(svcId) ? prev.filter((id) => id !== svcId) : [...prev, svcId]
    );
  };

  const openEditModal = (st) => {
    setEditModalStaff(st);
    setEditForm({
      name: st.name || '',
      phone: st.phone || '',
      role: st.role || 'HOSPITAL_STAFF',
      specialization: st.specialization || '',
      isDoctor: Boolean(st.isDoctor),
      assignedCounterId: st.assignedCounterId?._id || st.assignedCounterId || '',
      status: st.status || 'ACTIVE',
    });
  };

  const handleSaveEditStaff = async (e) => {
    e.preventDefault();
    if (!editModalStaff) return;
    setSaving(true);
    setError('');
    try {
      await officeApi.updateStaff(editModalStaff._id, {
        officeId,
        ...editForm,
      });
      setEditModalStaff(null);
      await loadData();
    } catch (err) {
      setError(err.message || 'Failed to update staff record.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteStaff = async (st) => {
    if (!window.confirm(`Remove or deactivate "${st.name}"? Historical tokens remain preserved.`)) return;
    setError('');
    try {
      await officeApi.deleteStaff(st._id, officeId);
      await loadData();
    } catch (err) {
      setError(err.message || 'Failed to remove staff member.');
    }
  };

  const openStaffHistory = async (st) => {
    setHistoryModal({ staff: st, tokens: [] });
    setHistoryLoading(true);
    try {
      const res = await officeApi.getStaffTokens(st._id, officeId);
      if (res.success) {
        setHistoryModal(res.data || { staff: st, tokens: [] });
      }
    } catch (err) {
      setError(err.message || 'Failed to load staff token history.');
      setHistoryModal(null);
    } finally {
      setHistoryLoading(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h2 style={{ fontSize: '1.15rem', fontWeight: 700, margin: 0 }}>Doctors &amp; Staff Directory</h2>
          <p style={{ fontSize: '0.82rem', color: '#64748b', margin: '2px 0 0' }}>
            Add doctors or counter staff, assign them to departments and counters, and manage availability.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button type="button" onClick={loadData} className="btn-secondary" style={{ height: '36px', minHeight: '36px' }}>
            <RefreshCw size={14} /> Refresh
          </button>
          {canManage && (
            <button type="button" onClick={() => setModalOpen(true)} className="btn-primary" style={{ height: '36px', minHeight: '36px' }}>
              <UserPlus size={15} /> Add Doctor / Staff
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" style={{ padding: '0.75rem 1rem', borderRadius: '8px', background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', display: 'flex', gap: '0.5rem', alignItems: 'center', fontSize: '0.84rem' }}>
          <AlertCircle size={15} /> {error}
        </div>
      )}

      <div className="office-card" style={{ padding: '0.25rem' }}>
        <div tabIndex={0} role="region" aria-labelledby="staff-table-caption" className="office-table-wrapper">
          <table className="office-table office-table-responsive">
            <caption id="staff-table-caption" style={{ textAlign: 'left', padding: '0.75rem 1rem', fontWeight: 700, fontSize: '0.92rem' }}>
              Assigned Personnel ({staffList.length})
            </caption>
            <thead>
              <tr>
                <th>Name &amp; Specialization</th>
                <th>Email</th>
                <th>Role</th>
                <th>Assigned Departments</th>
                <th>Assigned Counter</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && staffList.length === 0 ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', padding: '2rem', color: '#64748b' }}>Loading staff directory...</td></tr>
              ) : staffList.length === 0 ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', padding: '2rem', color: '#64748b' }}>No doctors or staff registered yet.</td></tr>
              ) : (
                staffList.map((st) => (
                  <tr key={st._id}>
                    <th>
                      <div style={{ fontWeight: 600 }}>{st.name}</div>
                      {(st.specialization || st.phone) && (
                        <div style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 400 }}>
                          {[st.specialization, st.phone].filter(Boolean).join(' • ')}
                        </div>
                      )}
                    </th>
                    <td data-label="Email">{st.email}</td>
                    <td data-label="Role">
                      <span className="badge badge-indigo">
                        {st.isDoctor ? 'DOCTOR' : st.role}
                      </span>
                    </td>
                    <td data-label="Departments">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                        {(st.assignedServices || []).length > 0 ? (
                          st.assignedServices.map((svc) => (
                            <span key={svc._id || svc} className="badge badge-blue" style={{ fontSize: '0.68rem' }}>
                              {svc.name || svc}
                            </span>
                          ))
                        ) : (
                          <span style={{ fontSize: '0.76rem', color: '#64748b' }}>All Departments</span>
                        )}
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => openDeptModal(st)}
                            className="office-action-btn"
                            style={{ height: '24px', minHeight: '24px', padding: '0 6px', fontSize: '0.7rem' }}
                          >
                            <Edit3 size={11} /> Assign
                          </button>
                        )}
                      </div>
                    </td>
                    <td data-label="Counter">
                      {canManage ? (
                        <select
                          aria-label={`Assign counter for ${st.name}`}
                          value={st.assignedCounterId?._id || st.assignedCounterId || ''}
                          onChange={(e) => handleAssignCounter(st._id, e.target.value)}
                          style={{ width: 'auto', minWidth: '140px', height: '32px', fontSize: '0.8rem' }}
                        >
                          <option value="">Unassigned</option>
                          {counters.map((c) => (
                            <option key={c._id} value={c._id}>{c.name}</option>
                          ))}
                        </select>
                      ) : (
                        st.assignedCounter || 'Unassigned'
                      )}
                    </td>
                    <td data-label="Status">
                      {canManage ? (
                        <select
                          aria-label={`Status for ${st.name}`}
                          value={st.status}
                          onChange={(e) => handleStatusChange(st._id, e.target.value)}
                          style={{ width: 'auto', minWidth: '125px', height: '32px', fontSize: '0.8rem' }}
                        >
                          <option value="ACTIVE">ACTIVE</option>
                          <option value="ON_BREAK">ON_BREAK</option>
                          <option value="OFFLINE">OFFLINE</option>
                          <option value="INACTIVE">INACTIVE</option>
                        </select>
                      ) : (
                        <StatusBadge status={st.status} />
                      )}
                    </td>
                    <td data-label="Actions">
                      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => openStaffHistory(st)}
                          className="office-action-btn"
                        >
                          <History size={12} /> Tokens
                        </button>
                        {canManage && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(st)}
                              className="office-action-btn info"
                            >
                              <Edit3 size={12} /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteStaff(st)}
                              className="office-action-btn danger"
                            >
                              <Trash2 size={12} /> Remove
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Doctor / Staff Modal */}
      <OfficeModal isOpen={modalOpen} onClose={() => setModalOpen(false)} title="Add Doctor or Staff Account">
        <form onSubmit={handleCreateStaff} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '0.75rem' }}>
            <div className="office-field-group">
              <label htmlFor="staff-name">Full Name *</label>
              <input
                id="staff-name"
                type="text"
                required
                autoFocus
                placeholder="e.g. Dr. Rohan Kulkarni"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="office-input"
              />
            </div>

            <div className="office-field-group">
              <label htmlFor="staff-role">Role</label>
              <select
                id="staff-role"
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value, isDoctor: e.target.value === 'DOCTOR' || form.isDoctor })}
              >
                <option value="HOSPITAL_STAFF">HOSPITAL_STAFF</option>
                <option value="DOCTOR">DOCTOR</option>
                <option value="OFFICE_STAFF">OFFICE_STAFF</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <div className="office-field-group">
              <label htmlFor="staff-email">Email *</label>
              <input
                id="staff-email"
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="office-input"
              />
            </div>

            <div className="office-field-group">
              <label htmlFor="staff-spec">Specialization / Title</label>
              <input
                id="staff-spec"
                type="text"
                placeholder="e.g. Pediatrician / Counter Agent"
                value={form.specialization}
                onChange={(e) => setForm({ ...form, specialization: e.target.value })}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.75rem' }}>
            <div className="office-field-group">
              <label htmlFor="staff-pass">Initial Password (optional — emails setup link if blank)</label>
              <input
                id="staff-pass"
                type="password"
                minLength={6}
                placeholder="Min 6 chars or leave blank"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="office-input"
              />
            </div>

            <div className="office-field-group">
              <label htmlFor="staff-phone">Phone</label>
              <input
                id="staff-phone"
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>

            <div className="office-field-group">
              <label htmlFor="staff-counter">Assign Counter</label>
              <select
                id="staff-counter"
                value={form.assignedCounterId}
                onChange={(e) => setForm({ ...form, assignedCounterId: e.target.value })}
              >
                <option value="">Unassigned</option>
                {counters.map((c) => (
                  <option key={c._id} value={c._id}>{c.name}</option>
                ))}
              </select>
            </div>
          </div>

          {services.length > 0 && (
            <div className="office-field-group">
              <label>Assigned Departments (Select one or more; leave blank for all)</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                {services.map((s) => {
                  const selected = form.assignedServices.includes(s._id);
                  return (
                    <button
                      key={s._id}
                      type="button"
                      onClick={() => toggleServiceSelection(s._id)}
                      className={`office-action-btn ${selected ? 'primary' : ''}`}
                    >
                      {s.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.4rem' }}>
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Creating...' : 'Create Account'}
            </button>
          </div>
        </form>
      </OfficeModal>

      {/* Edit Department Assignment Modal */}
      <OfficeModal
        isOpen={Boolean(deptModalStaff)}
        onClose={() => setDeptModalStaff(null)}
        title={`Assign Departments — ${deptModalStaff?.name || ''}`}
      >
        <form onSubmit={handleSaveDepartments} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <p style={{ fontSize: '0.82rem', color: '#64748b', margin: 0 }}>
            Select which departments {deptModalStaff?.name} can manage. Leave none selected to allow all departments in this hospital/office.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            {services.map((s) => {
              const selected = editDepts.includes(s._id);
              return (
                <button
                  key={s._id}
                  type="button"
                  onClick={() => toggleEditDept(s._id)}
                  className={`office-action-btn ${selected ? 'primary' : ''}`}
                >
                  {s.name} ({s.prefix})
                </button>
              );
            })}
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
            <button type="button" onClick={() => setDeptModalStaff(null)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Saving...' : 'Save Department Assignment'}
            </button>
          </div>
        </form>
      </OfficeModal>

      {/* Edit Doctor / Staff Details Modal */}
      <OfficeModal
        isOpen={Boolean(editModalStaff)}
        onClose={() => setEditModalStaff(null)}
        title={`Edit Staff / Doctor — ${editModalStaff?.name || ''}`}
      >
        <form onSubmit={handleSaveEditStaff} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '0.75rem' }}>
            <div className="office-field-group">
              <label htmlFor="edit-staff-name">Full Name *</label>
              <input
                id="edit-staff-name"
                type="text"
                required
                value={editForm.name}
                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
              />
            </div>
            <div className="office-field-group">
              <label htmlFor="edit-staff-role">Role</label>
              <select
                id="edit-staff-role"
                value={editForm.role}
                onChange={(e) => setEditForm({ ...editForm, role: e.target.value, isDoctor: e.target.value === 'DOCTOR' })}
              >
                <option value="HOSPITAL_STAFF">HOSPITAL_STAFF</option>
                <option value="DOCTOR">DOCTOR</option>
                <option value="OFFICE_STAFF">OFFICE_STAFF</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <div className="office-field-group">
              <label htmlFor="edit-staff-phone">Phone</label>
              <input
                id="edit-staff-phone"
                type="tel"
                value={editForm.phone}
                onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
              />
            </div>
            <div className="office-field-group">
              <label htmlFor="edit-staff-spec">Specialization / Title</label>
              <input
                id="edit-staff-spec"
                type="text"
                value={editForm.specialization}
                onChange={(e) => setEditForm({ ...editForm, specialization: e.target.value })}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <div className="office-field-group">
              <label htmlFor="edit-staff-counter">Assigned Counter</label>
              <select
                id="edit-staff-counter"
                value={editForm.assignedCounterId}
                onChange={(e) => setEditForm({ ...editForm, assignedCounterId: e.target.value })}
              >
                <option value="">Unassigned</option>
                {counters.map((c) => (
                  <option key={c._id} value={c._id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div className="office-field-group">
              <label htmlFor="edit-staff-status">Availability Status</label>
              <select
                id="edit-staff-status"
                value={editForm.status}
                onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
              >
                <option value="ACTIVE">ACTIVE</option>
                <option value="ON_BREAK">ON_BREAK</option>
                <option value="OFFLINE">OFFLINE</option>
                <option value="INACTIVE">INACTIVE</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
            <button type="button" onClick={() => setEditModalStaff(null)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </OfficeModal>

      {/* Staff Token History Modal */}
      <OfficeModal
        isOpen={Boolean(historyModal)}
        onClose={() => setHistoryModal(null)}
        title={`Token History — ${historyModal?.staff?.name || ''}`}
        maxWidth="680px"
      >
        {historyLoading ? (
          <div style={{ padding: '1.5rem', textAlign: 'center', color: '#64748b' }}>Loading staff token history...</div>
        ) : !historyModal?.tokens?.length ? (
          <div style={{ padding: '1.5rem', textAlign: 'center', color: '#64748b' }}>No tokens handled or assigned to this staff member yet.</div>
        ) : (
          <div style={{ maxHeight: '380px', overflowY: 'auto' }}>
            <table className="office-table">
              <thead>
                <tr>
                  <th>Token</th>
                  <th>Customer</th>
                  <th>Department</th>
                  <th>Counter</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {historyModal.tokens.map((tok) => (
                  <tr key={tok._id}>
                    <td style={{ fontFamily: 'JetBrains Mono, monospace', fontWeight: 700 }}>{tok.tokenNumber}</td>
                    <td>{tok.customerName}</td>
                    <td>{tok.service?.name || 'Service'}</td>
                    <td>{tok.assignedCounter || '-'}</td>
                    <td><StatusBadge status={tok.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </OfficeModal>
    </div>
  );
}
