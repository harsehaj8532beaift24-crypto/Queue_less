import React, { useState, useEffect, useCallback } from 'react';
import { Save, Plus, Shield, Power, Building2, AlertCircle, CheckCircle2, Edit3, Eye, KeyRound, Users } from 'lucide-react';
import { officeApi } from '../../api/client';
import { StatusBadge } from '../components/StatusBadge';
import { OfficeModal } from '../components/OfficeModal';

export function OfficeSettingsPage({ officeId, role, onOfficesChanged, onSelectOffice }) {
  const [offices, setOffices] = useState([]);
  const [officeAdmins, setOfficeAdmins] = useState([]);
  const [officeForm, setOfficeForm] = useState({
    name: '',
    officeCode: '',
    category: 'other',
    description: '',
    address: '',
    city: '',
    state: '',
    pincode: '',
    contactEmail: '',
    contactPhone: '',
    operatingHours: '',
    numberOfCounters: 4,
    status: 'ACTIVE',
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState({ type: '', text: '' });

  // Super Admin Modals
  const [createOfficeOpen, setCreateOfficeOpen] = useState(false);
  const [newOffice, setNewOffice] = useState({
    name: '',
    officeCode: '',
    category: 'govt',
    description: '',
    address: '',
    city: '',
    state: '',
    pincode: '',
    contactEmail: '',
    contactPhone: '',
    operatingHours: '09:00 AM - 05:00 PM',
    numberOfCounters: 3,
    status: 'ACTIVE',
    defaultServiceName: 'Citizen Help Desk',
    defaultServicePrefix: 'GEN',
    adminName: '',
    adminEmail: '',
    adminPhone: '',
    adminPassword: '',
  });

  const [editOfficeTarget, setEditOfficeTarget] = useState(null);
  const [editOfficeForm, setEditOfficeForm] = useState({
    name: '',
    officeCode: '',
    category: 'other',
    description: '',
    address: '',
    city: '',
    state: '',
    pincode: '',
    contactEmail: '',
    contactPhone: '',
    operatingHours: '',
    numberOfCounters: 3,
    status: 'ACTIVE',
  });

  const [officeDetailsModal, setOfficeDetailsModal] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);

  const [adminModalOffice, setAdminModalOffice] = useState(null);
  const [adminForm, setAdminForm] = useState({ name: '', email: '', password: '', phone: '' });
  const [editAdminTarget, setEditAdminTarget] = useState(null);
  const [editAdminForm, setEditAdminForm] = useState({ name: '', phone: '', assignedOffice: '', accountStatus: 'ACTIVE' });

  const loadOffices = useCallback(async () => {
    setLoading(true);
    try {
      const promises = [officeApi.getOffices()];
      if (role === 'SUPER_ADMIN') {
        promises.push(officeApi.getOfficeAdmins().catch(() => ({ success: false })));
      }
      const [res, adminsRes] = await Promise.all(promises);
      if (res.success && res.data) {
        setOffices(res.data);
        const current = res.data.find((o) => o._id === officeId) || res.data[0];
        if (current) {
          setOfficeForm({
            name: current.name || '',
            officeCode: current.officeCode || '',
            category: current.category || 'other',
            description: current.description || '',
            address: current.address || '',
            city: current.city || '',
            state: current.state || '',
            pincode: current.pincode || '',
            contactEmail: current.contactEmail || current.contactDetails?.email || '',
            contactPhone: current.contactPhone || current.contactDetails?.phone || '',
            operatingHours: current.operatingHours || current.openHours || '',
            numberOfCounters: current.numberOfCounters || 4,
            status: current.status || (current.isActive ? 'ACTIVE' : 'INACTIVE'),
          });
        }
      }
      if (adminsRes?.success && adminsRes.data) {
        setOfficeAdmins(adminsRes.data);
      }
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Failed to load office settings.' });
    } finally {
      setLoading(false);
    }
  }, [officeId, role]);

  useEffect(() => {
    loadOffices();
  }, [loadOffices]);

  const handleSaveOffice = async (e) => {
    e.preventDefault();
    setSaving(true);
    setNotice({ type: '', text: '' });
    try {
      await officeApi.updateOffice(officeId, officeForm);
      setNotice({ type: 'success', text: 'Office details saved to MongoDB.' });
      await loadOffices();
      if (onOfficesChanged) onOfficesChanged();
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Failed to update office details.' });
    } finally {
      setSaving(false);
    }
  };

  const handleCreateOffice = async (e) => {
    e.preventDefault();
    setSaving(true);
    setNotice({ type: '', text: '' });
    try {
      const res = await officeApi.createOffice(newOffice);
      setCreateOfficeOpen(false);
      setNotice({ type: 'success', text: `Office "${res.data?.name}" created successfully.` });
      await loadOffices();
      if (onOfficesChanged) onOfficesChanged();
      if (res.data?._id && onSelectOffice) onSelectOffice(res.data._id);
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Failed to create office.' });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (off) => {
    try {
      const nextStatus = off.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
      await officeApi.toggleOfficeStatus(off._id, nextStatus);
      setNotice({ type: 'success', text: `Office "${off.name}" marked ${nextStatus}.` });
      await loadOffices();
      if (onOfficesChanged) onOfficesChanged();
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Failed to toggle office status.' });
    }
  };

  const handleAssignAdmin = async (e) => {
    e.preventDefault();
    if (!adminModalOffice) return;
    setSaving(true);
    try {
      await officeApi.assignOfficeAdmin(adminModalOffice._id, adminForm);
      setAdminModalOffice(null);
      setAdminForm({ name: '', email: '', password: '', phone: '' });
      setNotice({ type: 'success', text: `Office Admin assigned to ${adminModalOffice.name}.` });
      await loadOffices();
      if (onOfficesChanged) onOfficesChanged();
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Failed to assign office admin.' });
    } finally {
      setSaving(false);
    }
  };

  const openEditOfficeModal = (off) => {
    setEditOfficeTarget(off);
    setEditOfficeForm({
      name: off.name || '',
      officeCode: off.officeCode || '',
      category: off.category || 'other',
      description: off.description || '',
      address: off.address || '',
      city: off.city || '',
      state: off.state || '',
      pincode: off.pincode || '',
      contactEmail: off.contactEmail || off.contactDetails?.email || '',
      contactPhone: off.contactPhone || off.contactDetails?.phone || '',
      operatingHours: off.operatingHours || off.openHours || '',
      numberOfCounters: off.numberOfCounters || 3,
      status: off.status || (off.isActive ? 'ACTIVE' : 'INACTIVE'),
    });
  };

  const handleSaveEditOffice = async (e) => {
    e.preventDefault();
    if (!editOfficeTarget) return;
    setSaving(true);
    setNotice({ type: '', text: '' });
    try {
      await officeApi.updateOffice(editOfficeTarget._id, editOfficeForm);
      setEditOfficeTarget(null);
      setNotice({ type: 'success', text: 'Office record updated in MongoDB.' });
      await loadOffices();
      if (onOfficesChanged) onOfficesChanged();
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Failed to update office.' });
    } finally {
      setSaving(false);
    }
  };

  const openOfficeDetails = async (off) => {
    setOfficeDetailsModal({ office: off, services: [], staff: [], counters: [], summary: {} });
    setDetailsLoading(true);
    try {
      const res = await officeApi.getOfficeById(off._id);
      if (res.success && res.data) {
        setOfficeDetailsModal(res.data);
      }
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Failed to load office details.' });
      setOfficeDetailsModal(null);
    } finally {
      setDetailsLoading(false);
    }
  };

  const handleResetAdminAccess = async (adm) => {
    if (!window.confirm(`Send a secure password setup / access reset email to ${adm.email}?`)) return;
    try {
      const res = await officeApi.resetOfficeAdminAccess(adm._id);
      setNotice({ type: 'success', text: res.message || `Access reset email dispatched to ${adm.email}.` });
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Failed to reset administrator access.' });
    }
  };

  const handleToggleAdminStatus = async (adm) => {
    try {
      const next = adm.accountStatus === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
      await officeApi.toggleUserStatus(adm._id, next);
      setNotice({ type: 'success', text: `Administrator "${adm.name}" marked ${next}.` });
      await loadOffices();
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Failed to toggle administrator status.' });
    }
  };

  const openEditAdminModal = (adm) => {
    setEditAdminTarget(adm);
    setEditAdminForm({
      name: adm.name || '',
      phone: adm.phone || '',
      assignedOffice: adm.assignedOffice?._id || adm.assignedOffice || '',
      accountStatus: adm.accountStatus || 'ACTIVE',
    });
  };

  const handleSaveEditAdmin = async (e) => {
    e.preventDefault();
    if (!editAdminTarget) return;
    setSaving(true);
    try {
      await officeApi.updateUser(editAdminTarget._id, editAdminForm);
      if (editAdminForm.assignedOffice && editAdminForm.assignedOffice !== (editAdminTarget.assignedOffice?._id || editAdminTarget.assignedOffice)) {
        await officeApi.assignOfficeAdmin(editAdminForm.assignedOffice, { existingUserId: editAdminTarget._id });
      }
      setEditAdminTarget(null);
      setNotice({ type: 'success', text: `Administrator "${editAdminForm.name}" updated.` });
      await loadOffices();
      if (onOfficesChanged) onOfficesChanged();
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Failed to update administrator.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.35rem' }}>
      {notice.text && (
        <div
          role={notice.type === 'error' ? 'alert' : 'status'}
          style={{
            padding: '0.75rem 1rem',
            borderRadius: '8px',
            fontSize: '0.84rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            backgroundColor: notice.type === 'error' ? '#fef2f2' : '#ecfdf5',
            border: `1px solid ${notice.type === 'error' ? '#fecaca' : '#a7f3d0'}`,
            color: notice.type === 'error' ? '#991b1b' : '#065f46',
          }}
        >
          {notice.type === 'error' ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Office Profile Configuration */}
      <section className="office-card" style={{ padding: '1.35rem' }}>
        <div style={{ marginBottom: '1.1rem' }}>
          <h2 style={{ fontSize: '1.1rem', fontWeight: 700, margin: 0 }}>Office Profile & Operating Settings</h2>
          <p style={{ fontSize: '0.82rem', color: '#64748b', margin: '2px 0 0' }}>
            Update address, contact details, counter count, and operating hours for this office.
          </p>
        </div>

        {loading && !officeForm.name ? (
          <div style={{ color: '#64748b', padding: '1rem 0' }}>Loading settings...</div>
        ) : (
          <form onSubmit={handleSaveOffice} style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.85rem' }}>
              <div className="office-field-group">
                <label htmlFor="set-name">Office Name *</label>
                <input
                  id="set-name"
                  type="text"
                  required
                  value={officeForm.name}
                  onChange={(e) => setOfficeForm({ ...officeForm, name: e.target.value })}
                  className="office-input"
                />
              </div>

              <div className="office-field-group">
                <label htmlFor="set-code">Office Code</label>
                <input
                  id="set-code"
                  type="text"
                  value={officeForm.officeCode}
                  onChange={(e) => setOfficeForm({ ...officeForm, officeCode: e.target.value.toUpperCase() })}
                />
              </div>

              <div className="office-field-group">
                <label htmlFor="set-cat">Category</label>
                <select
                  id="set-cat"
                  value={officeForm.category}
                  onChange={(e) => setOfficeForm({ ...officeForm, category: e.target.value })}
                >
                  <option value="hospital">Hospital</option>
                  <option value="bank">Bank</option>
                  <option value="salon">Salon & Spa</option>
                  <option value="govt">Govt Office</option>
                  <option value="cafeteria">Cafeteria</option>
                  <option value="other">Other</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr', gap: '0.85rem' }}>
              <div className="office-field-group">
                <label htmlFor="set-addr">Address *</label>
                <input
                  id="set-addr"
                  type="text"
                  required
                  value={officeForm.address}
                  onChange={(e) => setOfficeForm({ ...officeForm, address: e.target.value })}
                  className="office-input"
                />
              </div>

              <div className="office-field-group">
                <label htmlFor="set-city">City *</label>
                <input
                  id="set-city"
                  type="text"
                  required
                  value={officeForm.city}
                  onChange={(e) => setOfficeForm({ ...officeForm, city: e.target.value })}
                  className="office-input"
                />
              </div>

              <div className="office-field-group">
                <label htmlFor="set-state">State</label>
                <input
                  id="set-state"
                  type="text"
                  value={officeForm.state}
                  onChange={(e) => setOfficeForm({ ...officeForm, state: e.target.value })}
                  className="office-input"
                />
              </div>

              <div className="office-field-group">
                <label htmlFor="set-pin">Pincode</label>
                <input
                  id="set-pin"
                  type="text"
                  value={officeForm.pincode}
                  onChange={(e) => setOfficeForm({ ...officeForm, pincode: e.target.value })}
                  className="office-input"
                />
              </div>
            </div>

            <div className="office-field-group">
              <label htmlFor="set-desc">Office / Hospital Description</label>
              <textarea
                id="set-desc"
                rows={2}
                placeholder="Overview of services, departments, and visitor instructions..."
                value={officeForm.description}
                onChange={(e) => setOfficeForm({ ...officeForm, description: e.target.value })}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.85rem' }}>
              <div className="office-field-group">
                <label htmlFor="set-email">Contact Email</label>
                <input
                  id="set-email"
                  type="email"
                  value={officeForm.contactEmail}
                  onChange={(e) => setOfficeForm({ ...officeForm, contactEmail: e.target.value })}
                />
              </div>

              <div className="office-field-group">
                <label htmlFor="set-phone">Contact Phone</label>
                <input
                  id="set-phone"
                  type="tel"
                  value={officeForm.contactPhone}
                  onChange={(e) => setOfficeForm({ ...officeForm, contactPhone: e.target.value })}
                />
              </div>

              <div className="office-field-group">
                <label htmlFor="set-hours">Operating Hours</label>
                <input
                  id="set-hours"
                  type="text"
                  value={officeForm.operatingHours}
                  onChange={(e) => setOfficeForm({ ...officeForm, operatingHours: e.target.value })}
                />
              </div>

              <div className="office-field-group">
                <label htmlFor="set-cnt">Number of Counters</label>
                <input
                  id="set-cnt"
                  type="number"
                  min={1}
                  max={50}
                  value={officeForm.numberOfCounters}
                  onChange={(e) => setOfficeForm({ ...officeForm, numberOfCounters: Number(e.target.value) || 1 })}
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.35rem' }}>
              <button type="submit" disabled={saving} className="btn-primary">
                <Save size={15} />
                <span>{saving ? 'Saving...' : 'Save Office Details'}</span>
              </button>
            </div>
          </form>
        )}
      </section>

      {/* SUPER_ADMIN Global Office Management */}
      {role === 'SUPER_ADMIN' && (
        <section className="office-card" style={{ padding: '1.35rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
            <div>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <Building2 size={18} /> All Registered Offices (Super Admin)
              </h2>
              <p style={{ fontSize: '0.82rem', color: '#64748b', margin: '2px 0 0' }}>
                Create new offices, assign office administrators, and activate or deactivate branches.
              </p>
            </div>
            <button type="button" onClick={() => setCreateOfficeOpen(true)} className="btn-primary">
              <Plus size={15} /> Create New Office
            </button>
          </div>

          <div tabIndex={0} role="region" aria-labelledby="all-offices-caption" className="office-table-wrapper">
            <table className="office-table office-table-responsive">
              <caption id="all-offices-caption" style={{ position: 'absolute', left: '-9999px' }}>All Registered Offices</caption>
              <thead>
                <tr>
                  <th>Office</th>
                  <th>Code</th>
                  <th>City</th>
                  <th>Office Admin</th>
                  <th>Today / Waiting</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {offices.map((off) => (
                  <tr key={off._id}>
                    <th>
                      <div style={{ fontWeight: 600 }}>{off.name}</div>
                      <div style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 400 }}>{off.address}</div>
                    </th>
                    <td data-label="Code" style={{ fontFamily: 'JetBrains Mono, monospace', fontWeight: 600 }}>
                      {off.officeCode || '-'}
                    </td>
                    <td data-label="City">{off.city}</td>
                    <td data-label="Admin">
                      {off.officeAdmin ? (
                        <div>
                          <div style={{ fontWeight: 600, fontSize: '0.82rem' }}>{off.officeAdmin.name}</div>
                          <div style={{ fontSize: '0.72rem', color: '#64748b' }}>{off.officeAdmin.email}</div>
                        </div>
                      ) : (
                        <span style={{ color: '#94a3b8' }}>Not assigned</span>
                      )}
                    </td>
                    <td data-label="Traffic">
                      {off.stats?.totalToday ?? 0} today / {off.stats?.waiting ?? 0} waiting
                    </td>
                    <td data-label="Status">
                      <StatusBadge status={off.status || (off.isActive ? 'ACTIVE' : 'INACTIVE')} />
                    </td>
                    <td data-label="Actions">
                      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => openOfficeDetails(off)}
                          className="office-action-btn"
                        >
                          <Eye size={12} /> Details
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditOfficeModal(off)}
                          className="office-action-btn"
                        >
                          <Edit3 size={12} /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectOffice && onSelectOffice(off._id)}
                          className="office-action-btn"
                        >
                          Select
                        </button>
                        <button
                          type="button"
                          onClick={() => setAdminModalOffice(off)}
                          className="office-action-btn info"
                        >
                          <Shield size={12} /> Assign Admin
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(off)}
                          className={`office-action-btn ${off.status === 'ACTIVE' ? 'danger' : 'success'}`}
                        >
                          <Power size={12} /> {off.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* SUPER_ADMIN Office Administrators Directory */}
      {role === 'SUPER_ADMIN' && (
        <section className="office-card" style={{ padding: '1.35rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
            <div>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <Users size={18} /> Office &amp; Hospital Administrators ({officeAdmins.length})
              </h2>
              <p style={{ fontSize: '0.82rem', color: '#64748b', margin: '2px 0 0' }}>
                View office-wise administrators, reassign office ownership, toggle access, or trigger secure password setup links.
              </p>
            </div>
          </div>

          <div tabIndex={0} role="region" aria-labelledby="all-admins-caption" className="office-table-wrapper">
            <table className="office-table office-table-responsive">
              <caption id="all-admins-caption" style={{ position: 'absolute', left: '-9999px' }}>Office Administrators</caption>
              <thead>
                <tr>
                  <th>Administrator</th>
                  <th>Assigned Office</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {officeAdmins.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', padding: '1.5rem', color: '#64748b' }}>
                      No office administrators registered yet.
                    </td>
                  </tr>
                ) : (
                  officeAdmins.map((adm) => (
                    <tr key={adm._id}>
                      <th>
                        <div style={{ fontWeight: 600 }}>{adm.name}</div>
                        <div style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 400 }}>
                          {adm.email}{adm.phone ? ` • ${adm.phone}` : ''}
                        </div>
                      </th>
                      <td data-label="Office">
                        {adm.assignedOffice?.name ? (
                          <div>
                            <div style={{ fontWeight: 600 }}>{adm.assignedOffice.name}</div>
                            <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                              {adm.assignedOffice.officeCode || ''} {adm.assignedOffice.city ? `• ${adm.assignedOffice.city}` : ''}
                            </div>
                          </div>
                        ) : (
                          <span style={{ color: '#94a3b8' }}>Unassigned</span>
                        )}
                      </td>
                      <td data-label="Role">
                        <span className="badge badge-indigo">{adm.role}</span>
                      </td>
                      <td data-label="Status">
                        <StatusBadge status={adm.accountStatus || 'ACTIVE'} />
                      </td>
                      <td data-label="Actions">
                        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                          <button type="button" onClick={() => openEditAdminModal(adm)} className="office-action-btn">
                            <Edit3 size={12} /> Edit / Reassign
                          </button>
                          <button type="button" onClick={() => handleResetAdminAccess(adm)} className="office-action-btn info">
                            <KeyRound size={12} /> Reset Access
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleAdminStatus(adm)}
                            className={`office-action-btn ${adm.accountStatus === 'ACTIVE' ? 'danger' : 'success'}`}
                          >
                            <Power size={12} /> {adm.accountStatus === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Create New Office Modal */}
      <OfficeModal isOpen={createOfficeOpen} onClose={() => setCreateOfficeOpen(false)} title="Create New Office / Hospital" maxWidth="680px">
        <form onSubmit={handleCreateOffice} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '0.75rem' }}>
            <div className="office-field-group">
              <label htmlFor="new-off-name">Office / Hospital Name *</label>
              <input id="new-off-name" type="text" required autoFocus value={newOffice.name} onChange={(e) => setNewOffice({ ...newOffice, name: e.target.value })} />
            </div>
            <div className="office-field-group">
              <label htmlFor="new-off-code">Unique Office Code</label>
              <input id="new-off-code" type="text" placeholder="OFF-CITY-06" value={newOffice.officeCode} onChange={(e) => setNewOffice({ ...newOffice, officeCode: e.target.value.toUpperCase() })} />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.75rem' }}>
            <div className="office-field-group">
              <label htmlFor="new-off-cat">Category</label>
              <select id="new-off-cat" value={newOffice.category} onChange={(e) => setNewOffice({ ...newOffice, category: e.target.value })}>
                <option value="govt">Govt Office</option>
                <option value="hospital">Hospital</option>
                <option value="bank">Bank</option>
                <option value="salon">Salon & Spa</option>
                <option value="cafeteria">Cafeteria</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div className="office-field-group">
              <label htmlFor="new-off-status">Initial Status</label>
              <select id="new-off-status" value={newOffice.status} onChange={(e) => setNewOffice({ ...newOffice, status: e.target.value })}>
                <option value="ACTIVE">ACTIVE (Visible in Customer Portal)</option>
                <option value="INACTIVE">INACTIVE (Hidden)</option>
              </select>
            </div>
            <div className="office-field-group">
              <label htmlFor="new-off-cnt">Counters</label>
              <input id="new-off-cnt" type="number" min={1} max={30} value={newOffice.numberOfCounters} onChange={(e) => setNewOffice({ ...newOffice, numberOfCounters: Number(e.target.value) || 3 })} />
            </div>
          </div>

          <div className="office-field-group">
            <label htmlFor="new-off-addr">Complete Address *</label>
            <input id="new-off-addr" type="text" required value={newOffice.address} onChange={(e) => setNewOffice({ ...newOffice, address: e.target.value })} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.75rem' }}>
            <div className="office-field-group">
              <label htmlFor="new-off-city">City *</label>
              <input id="new-off-city" type="text" required value={newOffice.city} onChange={(e) => setNewOffice({ ...newOffice, city: e.target.value })} />
            </div>
            <div className="office-field-group">
              <label htmlFor="new-off-state">State</label>
              <input id="new-off-state" type="text" placeholder="e.g. Maharashtra" value={newOffice.state} onChange={(e) => setNewOffice({ ...newOffice, state: e.target.value })} />
            </div>
            <div className="office-field-group">
              <label htmlFor="new-off-pin">Pincode</label>
              <input id="new-off-pin" type="text" placeholder="e.g. 400001" value={newOffice.pincode} onChange={(e) => setNewOffice({ ...newOffice, pincode: e.target.value })} />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.75rem' }}>
            <div className="office-field-group">
              <label htmlFor="new-off-email">Official Email</label>
              <input id="new-off-email" type="email" placeholder="contact@office.org" value={newOffice.contactEmail} onChange={(e) => setNewOffice({ ...newOffice, contactEmail: e.target.value })} />
            </div>
            <div className="office-field-group">
              <label htmlFor="new-off-phone">Contact Number</label>
              <input id="new-off-phone" type="tel" placeholder="+91 22 4000 1000" value={newOffice.contactPhone} onChange={(e) => setNewOffice({ ...newOffice, contactPhone: e.target.value })} />
            </div>
            <div className="office-field-group">
              <label htmlFor="new-off-hours">Operating Hours</label>
              <input id="new-off-hours" type="text" value={newOffice.operatingHours} onChange={(e) => setNewOffice({ ...newOffice, operatingHours: e.target.value })} />
            </div>
          </div>

          <div className="office-field-group">
            <label htmlFor="new-off-desc">Office / Hospital Description</label>
            <textarea id="new-off-desc" rows={2} placeholder="Services offered and visitor guidance..." value={newOffice.description} onChange={(e) => setNewOffice({ ...newOffice, description: e.target.value })} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <div className="office-field-group">
              <label htmlFor="new-off-svc">Initial Department / Service</label>
              <input id="new-off-svc" type="text" value={newOffice.defaultServiceName} onChange={(e) => setNewOffice({ ...newOffice, defaultServiceName: e.target.value })} />
            </div>
            <div className="office-field-group">
              <label htmlFor="new-off-prefix">Token Prefix</label>
              <input id="new-off-prefix" type="text" maxLength={8} value={newOffice.defaultServicePrefix} onChange={(e) => setNewOffice({ ...newOffice, defaultServicePrefix: e.target.value.toUpperCase() })} />
            </div>
          </div>

          <div style={{ paddingTop: '0.5rem', borderTop: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: '0.5rem' }}>
              Office Administrator (Optional — leave password blank to email a secure activation link)
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
              <input type="text" placeholder="Admin Name" value={newOffice.adminName} onChange={(e) => setNewOffice({ ...newOffice, adminName: e.target.value })} />
              <input type="email" placeholder="Admin Email" value={newOffice.adminEmail} onChange={(e) => setNewOffice({ ...newOffice, adminEmail: e.target.value })} />
              <input type="tel" placeholder="Admin Phone" value={newOffice.adminPhone} onChange={(e) => setNewOffice({ ...newOffice, adminPhone: e.target.value })} />
              <input type="password" placeholder="Password (optional, min 6)" value={newOffice.adminPassword} onChange={(e) => setNewOffice({ ...newOffice, adminPassword: e.target.value })} />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.4rem' }}>
            <button type="button" onClick={() => setCreateOfficeOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary">{saving ? 'Creating...' : 'Create Office'}</button>
          </div>
        </form>
      </OfficeModal>

      {/* Edit Office Modal */}
      <OfficeModal isOpen={Boolean(editOfficeTarget)} onClose={() => setEditOfficeTarget(null)} title={`Edit Office — ${editOfficeTarget?.name || ''}`} maxWidth="640px">
        <form onSubmit={handleSaveEditOffice} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '0.75rem' }}>
            <div className="office-field-group">
              <label htmlFor="ed-off-name">Office Name *</label>
              <input id="ed-off-name" type="text" required value={editOfficeForm.name} onChange={(e) => setEditOfficeForm({ ...editOfficeForm, name: e.target.value })} />
            </div>
            <div className="office-field-group">
              <label htmlFor="ed-off-code">Office Code</label>
              <input id="ed-off-code" type="text" value={editOfficeForm.officeCode} onChange={(e) => setEditOfficeForm({ ...editOfficeForm, officeCode: e.target.value.toUpperCase() })} />
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.75rem' }}>
            <div className="office-field-group">
              <label htmlFor="ed-off-cat">Category</label>
              <select id="ed-off-cat" value={editOfficeForm.category} onChange={(e) => setEditOfficeForm({ ...editOfficeForm, category: e.target.value })}>
                <option value="hospital">Hospital</option>
                <option value="bank">Bank</option>
                <option value="govt">Govt Office</option>
                <option value="salon">Salon & Spa</option>
                <option value="cafeteria">Cafeteria</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div className="office-field-group">
              <label htmlFor="ed-off-status">Status</label>
              <select id="ed-off-status" value={editOfficeForm.status} onChange={(e) => setEditOfficeForm({ ...editOfficeForm, status: e.target.value })}>
                <option value="ACTIVE">ACTIVE</option>
                <option value="INACTIVE">INACTIVE</option>
                <option value="MAINTENANCE">MAINTENANCE</option>
              </select>
            </div>
            <div className="office-field-group">
              <label htmlFor="ed-off-cnt">Counters</label>
              <input id="ed-off-cnt" type="number" min={1} max={50} value={editOfficeForm.numberOfCounters} onChange={(e) => setEditOfficeForm({ ...editOfficeForm, numberOfCounters: Number(e.target.value) || 1 })} />
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr', gap: '0.65rem' }}>
            <div className="office-field-group">
              <label htmlFor="ed-off-addr">Address *</label>
              <input id="ed-off-addr" type="text" required value={editOfficeForm.address} onChange={(e) => setEditOfficeForm({ ...editOfficeForm, address: e.target.value })} />
            </div>
            <div className="office-field-group">
              <label htmlFor="ed-off-city">City *</label>
              <input id="ed-off-city" type="text" required value={editOfficeForm.city} onChange={(e) => setEditOfficeForm({ ...editOfficeForm, city: e.target.value })} />
            </div>
            <div className="office-field-group">
              <label htmlFor="ed-off-state">State</label>
              <input id="ed-off-state" type="text" value={editOfficeForm.state} onChange={(e) => setEditOfficeForm({ ...editOfficeForm, state: e.target.value })} />
            </div>
            <div className="office-field-group">
              <label htmlFor="ed-off-pin">Pincode</label>
              <input id="ed-off-pin" type="text" value={editOfficeForm.pincode} onChange={(e) => setEditOfficeForm({ ...editOfficeForm, pincode: e.target.value })} />
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.65rem' }}>
            <div className="office-field-group">
              <label htmlFor="ed-off-email">Email</label>
              <input id="ed-off-email" type="email" value={editOfficeForm.contactEmail} onChange={(e) => setEditOfficeForm({ ...editOfficeForm, contactEmail: e.target.value })} />
            </div>
            <div className="office-field-group">
              <label htmlFor="ed-off-phone">Phone</label>
              <input id="ed-off-phone" type="tel" value={editOfficeForm.contactPhone} onChange={(e) => setEditOfficeForm({ ...editOfficeForm, contactPhone: e.target.value })} />
            </div>
            <div className="office-field-group">
              <label htmlFor="ed-off-hours">Operating Hours</label>
              <input id="ed-off-hours" type="text" value={editOfficeForm.operatingHours} onChange={(e) => setEditOfficeForm({ ...editOfficeForm, operatingHours: e.target.value })} />
            </div>
          </div>
          <div className="office-field-group">
            <label htmlFor="ed-off-desc">Description</label>
            <textarea id="ed-off-desc" rows={2} value={editOfficeForm.description} onChange={(e) => setEditOfficeForm({ ...editOfficeForm, description: e.target.value })} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
            <button type="button" onClick={() => setEditOfficeTarget(null)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary">{saving ? 'Saving...' : 'Save Changes'}</button>
          </div>
        </form>
      </OfficeModal>

      {/* Inspect Office Details Modal */}
      <OfficeModal isOpen={Boolean(officeDetailsModal)} onClose={() => setOfficeDetailsModal(null)} title={`Office Details — ${officeDetailsModal?.office?.name || ''}`} maxWidth="720px">
        {detailsLoading ? (
          <div style={{ padding: '1.5rem', textAlign: 'center', color: '#64748b' }}>Loading full MongoDB office record...</div>
        ) : officeDetailsModal?.office ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', fontSize: '0.84rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0.6rem' }}>
              <div className="office-card" style={{ padding: '0.65rem 0.85rem' }}>
                <div style={{ fontSize: '0.72rem', color: '#64748b' }}>Departments</div>
                <div style={{ fontSize: '1.15rem', fontWeight: 700 }}>{officeDetailsModal.summary?.totalServices ?? 0}</div>
              </div>
              <div className="office-card" style={{ padding: '0.65rem 0.85rem' }}>
                <div style={{ fontSize: '0.72rem', color: '#64748b' }}>Staff / Doctors</div>
                <div style={{ fontSize: '1.15rem', fontWeight: 700 }}>{officeDetailsModal.summary?.totalStaff ?? 0}</div>
              </div>
              <div className="office-card" style={{ padding: '0.65rem 0.85rem' }}>
                <div style={{ fontSize: '0.72rem', color: '#64748b' }}>Open Counters</div>
                <div style={{ fontSize: '1.15rem', fontWeight: 700 }}>{officeDetailsModal.summary?.openCounters ?? 0} / {officeDetailsModal.summary?.totalCounters ?? 0}</div>
              </div>
              <div className="office-card" style={{ padding: '0.65rem 0.85rem' }}>
                <div style={{ fontSize: '0.72rem', color: '#64748b' }}>Active / Total Tokens</div>
                <div style={{ fontSize: '1.15rem', fontWeight: 700 }}>{officeDetailsModal.summary?.activeTokens ?? 0} / {officeDetailsModal.summary?.totalTokens ?? 0}</div>
              </div>
            </div>
            <div style={{ padding: '0.85rem', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
              <div><strong>Code:</strong> {officeDetailsModal.office.officeCode || '-'} • <strong>Category:</strong> {officeDetailsModal.office.categoryName || officeDetailsModal.office.category}</div>
              <div style={{ marginTop: '4px' }}><strong>Location:</strong> {[officeDetailsModal.office.address, officeDetailsModal.office.city, officeDetailsModal.office.state, officeDetailsModal.office.pincode].filter(Boolean).join(', ')}</div>
              <div style={{ marginTop: '4px' }}><strong>Hours:</strong> {officeDetailsModal.office.operatingHours || '-'} • <strong>Contact:</strong> {[officeDetailsModal.office.contactEmail, officeDetailsModal.office.contactPhone].filter(Boolean).join(' | ') || '-'}</div>
              <div style={{ marginTop: '4px' }}><strong>Assigned Admin:</strong> {officeDetailsModal.office.officeAdmin ? `${officeDetailsModal.office.officeAdmin.name} (${officeDetailsModal.office.officeAdmin.email})` : 'None assigned'}</div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <div>
                <div style={{ fontWeight: 700, marginBottom: '0.35rem' }}>Departments ({officeDetailsModal.services?.length || 0})</div>
                <ul style={{ margin: 0, paddingLeft: '1.1rem', color: '#334155' }}>
                  {(officeDetailsModal.services || []).map((s) => (
                    <li key={s._id}>{s.name} ({s.prefix}) — {s.isActive ? 'Active' : 'Disabled'}</li>
                  ))}
                </ul>
              </div>
              <div>
                <div style={{ fontWeight: 700, marginBottom: '0.35rem' }}>Staff &amp; Doctors ({officeDetailsModal.staff?.length || 0})</div>
                <ul style={{ margin: 0, paddingLeft: '1.1rem', color: '#334155' }}>
                  {(officeDetailsModal.staff || []).map((st) => (
                    <li key={st._id}>{st.name} — {st.isDoctor ? 'Doctor' : st.role} ({st.status})</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        ) : null}
      </OfficeModal>

      {/* Edit Administrator Modal */}
      <OfficeModal isOpen={Boolean(editAdminTarget)} onClose={() => setEditAdminTarget(null)} title={`Edit Administrator — ${editAdminTarget?.name || ''}`}>
        <form onSubmit={handleSaveEditAdmin} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div className="office-field-group">
            <label htmlFor="ed-adm-name">Full Name *</label>
            <input id="ed-adm-name" type="text" required value={editAdminForm.name} onChange={(e) => setEditAdminForm({ ...editAdminForm, name: e.target.value })} />
          </div>
          <div className="office-field-group">
            <label htmlFor="ed-adm-phone">Phone</label>
            <input id="ed-adm-phone" type="tel" value={editAdminForm.phone} onChange={(e) => setEditAdminForm({ ...editAdminForm, phone: e.target.value })} />
          </div>
          <div className="office-field-group">
            <label htmlFor="ed-adm-office">Assigned Office</label>
            <select id="ed-adm-office" value={editAdminForm.assignedOffice} onChange={(e) => setEditAdminForm({ ...editAdminForm, assignedOffice: e.target.value })}>
              <option value="">Select Office</option>
              {offices.map((o) => (
                <option key={o._id} value={o._id}>{o.name} ({o.officeCode || o.city})</option>
              ))}
            </select>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
            <button type="button" onClick={() => setEditAdminTarget(null)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary">{saving ? 'Saving...' : 'Save Administrator'}</button>
          </div>
        </form>
      </OfficeModal>

      {/* Assign Office Admin Modal */}
      <OfficeModal
        isOpen={Boolean(adminModalOffice)}
        onClose={() => setAdminModalOffice(null)}
        title={`Assign Office Admin — ${adminModalOffice?.name || ''}`}
      >
        <form onSubmit={handleAssignAdmin} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div className="office-field-group">
            <label htmlFor="adm-name">Admin Full Name *</label>
            <input id="adm-name" type="text" required autoFocus value={adminForm.name} onChange={(e) => setAdminForm({ ...adminForm, name: e.target.value })} />
          </div>
          <div className="office-field-group">
            <label htmlFor="adm-email">Admin Email *</label>
            <input id="adm-email" type="email" required value={adminForm.email} onChange={(e) => setAdminForm({ ...adminForm, email: e.target.value })} />
          </div>
          <div className="office-field-group">
            <label htmlFor="adm-pass">Initial Password (optional — emails activation link if blank)</label>
            <input id="adm-pass" type="password" minLength={6} placeholder="Leave blank to send email setup link" value={adminForm.password} onChange={(e) => setAdminForm({ ...adminForm, password: e.target.value })} />
          </div>
          <div className="office-field-group">
            <label htmlFor="adm-phone">Phone</label>
            <input id="adm-phone" type="tel" value={adminForm.phone} onChange={(e) => setAdminForm({ ...adminForm, phone: e.target.value })} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
            <button type="button" onClick={() => setAdminModalOffice(null)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary">{saving ? 'Assigning...' : 'Assign Office Admin'}</button>
          </div>
        </form>
      </OfficeModal>
    </div>
  );
}
