import React, { useState, useEffect, useCallback } from 'react';
import { Plus, Trash2, RefreshCw, AlertCircle, Monitor } from 'lucide-react';
import { officeApi } from '../../api/client';
import { StatusBadge } from '../components/StatusBadge';
import { OfficeModal } from '../components/OfficeModal';

export function OfficeCountersPage({ officeId, role, refreshTrigger }) {
  const [counters, setCounters] = useState([]);
  const [staffList, setStaffList] = useState([]);
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    name: '',
    counterNumber: '',
    assignedService: '',
    assignedStaff: '',
    status: 'OPEN',
  });

  const canManage = ['OFFICE_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'].includes(role);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [cntRes, stRes, svcRes] = await Promise.all([
        officeApi.getCounters(officeId),
        officeApi.getStaff(officeId),
        officeApi.getServices(officeId),
      ]);
      if (cntRes.success) setCounters(cntRes.data || []);
      if (stRes.success) setStaffList(stRes.data || []);
      if (svcRes.success) setServices(svcRes.data || []);
    } catch (err) {
      setError(err.message || 'Failed to load counters.');
    } finally {
      setLoading(false);
    }
  }, [officeId]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshTrigger]);

  const handleCreateCounter = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await officeApi.createCounter({
        officeId,
        ...form,
        counterNumber: form.counterNumber ? Number(form.counterNumber) : undefined,
      });
      setModalOpen(false);
      setForm({ name: '', counterNumber: '', assignedService: '', assignedStaff: '', status: 'OPEN' });
      await loadData();
    } catch (err) {
      setError(err.message || 'Failed to add counter.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateCounter = async (counterId, patch) => {
    try {
      await officeApi.updateCounter(counterId, { officeId, ...patch });
      await loadData();
    } catch (err) {
      setError(err.message || 'Failed to update counter.');
    }
  };

  const handleDeleteCounter = async (counterId) => {
    try {
      await officeApi.deleteCounter(counterId, officeId);
      await loadData();
    } catch (err) {
      setError(err.message || 'Failed to remove counter.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h2 style={{ fontSize: '1.15rem', fontWeight: 700, margin: 0 }}>Service Counters & Desks</h2>
          <p style={{ fontSize: '0.82rem', color: '#64748b', margin: '2px 0 0' }}>
            Manage active counter capacity, assign staff operators, and monitor currently serving tokens.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button type="button" onClick={loadData} className="btn-secondary" style={{ height: '36px', minHeight: '36px' }}>
            <RefreshCw size={14} /> Refresh
          </button>
          {canManage && (
            <button type="button" onClick={() => setModalOpen(true)} className="btn-primary" style={{ height: '36px', minHeight: '36px' }}>
              <Plus size={15} /> Add Counter
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" style={{ padding: '0.75rem 1rem', borderRadius: '8px', background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', display: 'flex', gap: '0.5rem', alignItems: 'center', fontSize: '0.84rem' }}>
          <AlertCircle size={15} /> {error}
        </div>
      )}

      {loading && counters.length === 0 ? (
        <div className="office-card" style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>Loading counters...</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: '1rem' }}>
          {counters.map((cnt) => (
            <article key={cnt._id} className="office-card" style={{ padding: '1.15rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                  <div style={{ width: 32, height: 32, borderRadius: 7, background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Monitor size={16} color="#0f172a" />
                  </div>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>{cnt.name}</div>
                    <div style={{ fontSize: '0.72rem', color: '#64748b' }}>Desk #{cnt.counterNumber}</div>
                  </div>
                </div>
                <StatusBadge status={cnt.status} />
              </div>

              <div style={{ padding: '0.6rem 0.75rem', borderRadius: '7px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', fontSize: '0.8rem' }}>
                <div style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 600, textTransform: 'uppercase' }}>Currently Serving</div>
                {cnt.currentToken ? (
                  <div style={{ fontWeight: 700, marginTop: '2px', fontFamily: 'JetBrains Mono, monospace' }}>
                    {cnt.currentToken.tokenNumber} — {cnt.currentToken.customerName}
                  </div>
                ) : (
                  <div style={{ color: '#94a3b8', marginTop: '2px' }}>Idle / Ready for next token</div>
                )}
              </div>

              <div className="office-field-group">
                <label htmlFor={`cnt-status-${cnt._id}`}>Counter Status</label>
                <select
                  id={`cnt-status-${cnt._id}`}
                  value={cnt.status}
                  onChange={(e) => handleUpdateCounter(cnt._id, { status: e.target.value })}
                  style={{ height: '34px', fontSize: '0.8rem' }}
                >
                  <option value="OPEN">OPEN</option>
                  <option value="PAUSED">PAUSED</option>
                  <option value="CLOSED">CLOSED</option>
                </select>
              </div>

              {canManage && (
                <>
                  <div className="office-field-group">
                    <label htmlFor={`cnt-staff-${cnt._id}`}>Assigned Staff</label>
                    <select
                      id={`cnt-staff-${cnt._id}`}
                      value={cnt.assignedStaff?._id || ''}
                      onChange={(e) => handleUpdateCounter(cnt._id, { assignedStaff: e.target.value })}
                      style={{ height: '34px', fontSize: '0.8rem' }}
                    >
                      <option value="">Unassigned</option>
                      {staffList.map((st) => (
                        <option key={st._id} value={st._id}>{st.name}</option>
                      ))}
                    </select>
                  </div>

                  <div className="office-field-group">
                    <label htmlFor={`cnt-svc-${cnt._id}`}>Assigned Service</label>
                    <select
                      id={`cnt-svc-${cnt._id}`}
                      value={cnt.assignedService?._id || ''}
                      onChange={(e) => handleUpdateCounter(cnt._id, { assignedService: e.target.value })}
                      style={{ height: '34px', fontSize: '0.8rem' }}
                    >
                      <option value="">All Services</option>
                      {services.map((sv) => (
                        <option key={sv._id} value={sv._id}>{sv.name}</option>
                      ))}
                    </select>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      onClick={() => handleDeleteCounter(cnt._id)}
                      disabled={Boolean(cnt.currentToken)}
                      className="office-action-btn danger"
                    >
                      <Trash2 size={12} /> Remove Counter
                    </button>
                  </div>
                </>
              )}
            </article>
          ))}
        </div>
      )}

      <OfficeModal isOpen={modalOpen} onClose={() => setModalOpen(false)} title="Add Service Counter">
        <form onSubmit={handleCreateCounter} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '0.75rem' }}>
            <div className="office-field-group">
              <label htmlFor="new-cnt-name">Counter Name</label>
              <input
                id="new-cnt-name"
                type="text"
                autoFocus
                placeholder="e.g. Counter 5"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="office-field-group">
              <label htmlFor="new-cnt-num">Counter #</label>
              <input
                id="new-cnt-num"
                type="number"
                min={1}
                placeholder="Auto"
                value={form.counterNumber}
                onChange={(e) => setForm({ ...form, counterNumber: e.target.value })}
              />
            </div>
          </div>

          <div className="office-field-group">
            <label htmlFor="new-cnt-svc">Default Service</label>
            <select
              id="new-cnt-svc"
              value={form.assignedService}
              onChange={(e) => setForm({ ...form, assignedService: e.target.value })}
            >
              <option value="">All Services</option>
              {services.map((s) => (
                <option key={s._id} value={s._id}>{s.name}</option>
              ))}
            </select>
          </div>

          <div className="office-field-group">
            <label htmlFor="new-cnt-staff">Assign Staff</label>
            <select
              id="new-cnt-staff"
              value={form.assignedStaff}
              onChange={(e) => setForm({ ...form, assignedStaff: e.target.value })}
            >
              <option value="">Unassigned</option>
              {staffList.map((st) => (
                <option key={st._id} value={st._id}>{st.name}</option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.4rem' }}>
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Adding...' : 'Add Counter'}
            </button>
          </div>
        </form>
      </OfficeModal>
    </div>
  );
}
