import React, { useState, useEffect, useCallback } from 'react';
import { Plus, Edit3, Power, RefreshCw, AlertCircle, Trash2 } from 'lucide-react';
import { officeApi } from '../../api/client';
import { StatusBadge } from '../components/StatusBadge';
import { OfficeModal } from '../components/OfficeModal';

export function OfficeServicesPage({ officeId, role, refreshTrigger }) {
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingService, setEditingService] = useState(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    name: '',
    description: '',
    prefix: '',
    averageServiceMinutes: 10,
    maxDailyTokens: 500,
    priorityEnabled: true,
  });

  const canManage = ['OFFICE_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'].includes(role);

  const loadServices = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await officeApi.getServices(officeId);
      if (res.success) setServices(res.data || []);
    } catch (err) {
      setError(err.message || 'Failed to load services.');
    } finally {
      setLoading(false);
    }
  }, [officeId]);

  useEffect(() => {
    loadServices();
  }, [loadServices, refreshTrigger]);

  const openCreateModal = () => {
    setEditingService(null);
    setForm({
      name: '',
      description: '',
      prefix: '',
      averageServiceMinutes: 10,
      maxDailyTokens: 500,
      priorityEnabled: true,
    });
    setModalOpen(true);
  };

  const openEditModal = (svc) => {
    setEditingService(svc);
    setForm({
      name: svc.name || '',
      description: svc.description || '',
      prefix: svc.prefix || '',
      averageServiceMinutes: svc.averageServiceMinutes || 10,
      maxDailyTokens: svc.tokenConfig?.maxDailyTokens || 500,
      priorityEnabled: svc.tokenConfig?.priorityEnabled !== false,
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (editingService) {
        await officeApi.updateService(editingService._id, {
          officeId,
          ...form,
        });
      } else {
        await officeApi.createService({
          officeId,
          ...form,
        });
      }
      setModalOpen(false);
      await loadServices();
    } catch (err) {
      setError(err.message || 'Failed to save service.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (svc) => {
    try {
      await officeApi.toggleService(svc._id, officeId);
      await loadServices();
    } catch (err) {
      setError(err.message || 'Failed to toggle service availability.');
    }
  };

  const handleDelete = async (svc) => {
    if (!window.confirm(`Delete or archive department "${svc.name}"?`)) return;
    setError('');
    try {
      await officeApi.deleteService(svc._id, officeId);
      await loadServices();
    } catch (err) {
      setError(err.message || 'Failed to delete department.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h2 style={{ fontSize: '1.15rem', fontWeight: 700, margin: 0 }}>Services & Token Configuration</h2>
          <p style={{ fontSize: '0.82rem', color: '#64748b', margin: '2px 0 0' }}>
            Configure office departments, average service duration, token prefixes, and availability.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button type="button" onClick={loadServices} className="btn-secondary" style={{ height: '36px', minHeight: '36px' }}>
            <RefreshCw size={14} /> Refresh
          </button>
          {canManage && (
            <button type="button" onClick={openCreateModal} className="btn-primary" style={{ height: '36px', minHeight: '36px' }}>
              <Plus size={15} /> Add Service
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
        <div tabIndex={0} role="region" aria-labelledby="services-table-caption" className="office-table-wrapper">
          <table className="office-table office-table-responsive">
            <caption id="services-table-caption" style={{ textAlign: 'left', padding: '0.75rem 1rem', fontWeight: 700, fontSize: '0.92rem' }}>
              Configured Services ({services.length})
            </caption>
            <thead>
              <tr>
                <th>Service Name</th>
                <th>Token Prefix</th>
                <th>Avg Service Time</th>
                <th>Daily Token Limit</th>
                <th>Active Queue</th>
                <th>Availability</th>
                {canManage && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {loading && services.length === 0 ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', padding: '2rem', color: '#64748b' }}>Loading services...</td></tr>
              ) : services.length === 0 ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', padding: '2rem', color: '#64748b' }}>No services configured for this office.</td></tr>
              ) : (
                services.map((svc) => (
                  <tr key={svc._id}>
                    <th>
                      <div style={{ fontWeight: 600 }}>{svc.name}</div>
                      {svc.description && (
                        <div style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 400 }}>{svc.description}</div>
                      )}
                    </th>
                    <td data-label="Prefix">
                      <span style={{ fontFamily: 'JetBrains Mono, monospace', fontWeight: 600 }}>QL-{svc.prefix}-*</span>
                    </td>
                    <td data-label="Avg Time">{svc.averageServiceMinutes} mins</td>
                    <td data-label="Daily Limit">{svc.tokenConfig?.maxDailyTokens || 500} / day</td>
                    <td data-label="Active Queue">{svc.activeTokensCount || 0} active</td>
                    <td data-label="Availability">
                      <StatusBadge status={svc.isActive ? 'AVAILABLE' : 'UNAVAILABLE'} />
                    </td>
                    {canManage && (
                      <td data-label="Actions">
                        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                          <button type="button" onClick={() => openEditModal(svc)} className="office-action-btn">
                            <Edit3 size={12} /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggle(svc)}
                            className={`office-action-btn ${svc.isActive ? 'warning' : 'success'}`}
                          >
                            <Power size={12} /> {svc.isActive ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(svc)}
                            className="office-action-btn danger"
                          >
                            <Trash2 size={12} /> Delete
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <OfficeModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingService ? `Edit Service: ${editingService.name}` : 'Add New Office Service'}
      >
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div className="office-field-group">
            <label htmlFor="svc-name">Service Name *</label>
            <input
              id="svc-name"
              type="text"
              required
              autoFocus
              placeholder="e.g. Document Verification"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="office-input"
            />
          </div>

          <div className="office-field-group">
            <label htmlFor="svc-desc">Description</label>
            <textarea
              id="svc-desc"
              rows={2}
              placeholder="Brief overview of what this service handles..."
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <div className="office-field-group">
              <label htmlFor="svc-prefix">Token Prefix *</label>
              <input
                id="svc-prefix"
                type="text"
                required
                maxLength={10}
                placeholder="e.g. DOC"
                value={form.prefix}
                onChange={(e) => setForm({ ...form, prefix: e.target.value.toUpperCase() })}
                className="office-input"
              />
            </div>

            <div className="office-field-group">
              <label htmlFor="svc-avg">Avg Service Time (mins) *</label>
              <input
                id="svc-avg"
                type="number"
                required
                min={1}
                max={180}
                value={form.averageServiceMinutes}
                onChange={(e) => setForm({ ...form, averageServiceMinutes: Number(e.target.value) || 10 })}
              />
            </div>
          </div>

          <div className="office-field-group">
            <label htmlFor="svc-limit">Max Daily Tokens</label>
            <input
              id="svc-limit"
              type="number"
              min={1}
              max={5000}
              value={form.maxDailyTokens}
              onChange={(e) => setForm({ ...form, maxDailyTokens: Number(e.target.value) || 500 })}
            />
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', margin: 0 }}>
            <input
              type="checkbox"
              checked={form.priorityEnabled}
              onChange={(e) => setForm({ ...form, priorityEnabled: e.target.checked })}
              style={{ width: 'auto', height: 'auto' }}
            />
            <span style={{ fontSize: '0.84rem', fontWeight: 600, color: '#0f172a' }}>
              Allow Priority Queue Requests
            </span>
          </label>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.4rem' }}>
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Saving...' : editingService ? 'Save Changes' : 'Create Service'}
            </button>
          </div>
        </form>
      </OfficeModal>
    </div>
  );
}
