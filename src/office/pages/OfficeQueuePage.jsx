import React, { useState, useEffect, useCallback } from 'react';
import {
  PhoneCall,
  RotateCcw,
  Play,
  CheckCircle2,
  SkipForward,
  XCircle,
  Search,
  Plus,
  RefreshCw,
  AlertCircle,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { officeApi } from '../../api/client';
import { StatusBadge } from '../components/StatusBadge';
import { OfficeModal } from '../components/OfficeModal';

function formatDurationSince(dateVal) {
  if (!dateVal) return '-';
  const mins = Math.max(0, Math.round((Date.now() - new Date(dateVal).getTime()) / 60000));
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

export function OfficeQueuePage({ officeId, user, refreshTrigger }) {
  const [tokens, setTokens] = useState([]);
  const [queues, setQueues] = useState([]);
  const [services, setServices] = useState([]);
  const [departmentStats, setDepartmentStats] = useState([]);
  const [counters, setCounters] = useState([]);
  const [selectedQueueId, setSelectedQueueId] = useState('');
  const [selectedCounterName, setSelectedCounterName] = useState(user?.assignedCounter || '');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [serviceFilter, setServiceFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [feedbackMsg, setFeedbackMsg] = useState({ type: '', text: '' });

  // Walk-in Modal
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [walkInForm, setWalkInForm] = useState({
    customerName: '',
    phone: '',
    customerEmail: '',
    serviceId: '',
    partySize: 1,
    isPriority: false,
    priorityReason: 'Senior Citizen',
  });

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const res = await officeApi.getQueue(officeId, {
        status: statusFilter,
        serviceId: serviceFilter,
        search,
      });
      if (res.success && res.data) {
        setTokens(res.data.tokens || []);
        setQueues(res.data.queues || []);
        setServices(res.data.services || []);
        setDepartmentStats(res.data.departmentStats || []);
        setCounters(res.data.counters || []);
        if (!selectedCounterName && res.data.myCounter) {
          setSelectedCounterName(res.data.myCounter);
        } else if (!selectedCounterName && res.data.counters?.length > 0) {
          setSelectedCounterName(res.data.counters[0].name);
        }
        if (!walkInForm.serviceId && res.data.services?.length > 0) {
          setWalkInForm((prev) => ({ ...prev, serviceId: res.data.services[0]._id }));
        }
      }
    } catch (err) {
      setFeedbackMsg({ type: 'error', text: err.message || 'Failed to load queue.' });
    } finally {
      setLoading(false);
    }
  }, [officeId, statusFilter, serviceFilter, search]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue, refreshTrigger]);

  const showNotice = (type, text) => {
    setFeedbackMsg({ type, text });
    setTimeout(() => setFeedbackMsg((prev) => (prev.text === text ? { type: '', text: '' } : prev)), 4000);
  };

  const selectedCounterObj = counters.find((c) => c.name === selectedCounterName);

  const handleCallNext = async () => {
    setBusyId('CALL_NEXT');
    try {
      const res = await officeApi.callNext({
        officeId,
        queueId: selectedQueueId || undefined,
        serviceId: serviceFilter || undefined,
        counterName: selectedCounterName,
        counterId: selectedCounterObj?._id,
      });
      showNotice('success', res.message || 'Next patient/token called.');
      await loadQueue();
    } catch (err) {
      showNotice('error', err.message || 'Could not call next token.');
    } finally {
      setBusyId(null);
    }
  };

  const handleTokenAction = async (tokenId, actionName) => {
    setBusyId(`${tokenId}:${actionName}`);
    const payload = {
      officeId,
      counterName: selectedCounterName,
      counterId: selectedCounterObj?._id,
    };
    try {
      let res;
      if (actionName === 'call') res = await officeApi.callToken(tokenId, payload);
      else if (actionName === 'recall') res = await officeApi.recallToken(tokenId, payload);
      else if (actionName === 'serve') res = await officeApi.serveToken(tokenId, payload);
      else if (actionName === 'complete') res = await officeApi.completeToken(tokenId, payload);
      else if (actionName === 'skip') res = await officeApi.skipToken(tokenId, payload);
      else if (actionName === 'cancel') res = await officeApi.cancelToken(tokenId, payload);
      else if (actionName === 'requeue') res = await officeApi.requeueToken(tokenId, payload);
      showNotice('success', res?.message || 'Token updated.');
      await loadQueue();
    } catch (err) {
      showNotice('error', err.message || 'Action failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handlePriorityReview = async (tokenId, decision) => {
    setBusyId(`${tokenId}:priority`);
    try {
      await officeApi.reviewPriority(tokenId, decision);
      showNotice('success', `Priority request ${decision === 'approve' ? 'approved' : 'declined'}.`);
      await loadQueue();
    } catch (err) {
      showNotice('error', err.message || 'Priority review failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleWalkInSubmit = async (e) => {
    e.preventDefault();
    if (!walkInForm.customerName.trim()) return;
    setBusyId('WALK_IN');
    try {
      const res = await officeApi.issueWalkIn({
        officeId,
        ...walkInForm,
      });
      setWalkInOpen(false);
      setWalkInForm((prev) => ({ ...prev, customerName: '', phone: '', customerEmail: '', isPriority: false }));
      showNotice('success', res.message || 'Walk-in token created.');
      await loadQueue();
    } catch (err) {
      showNotice('error', err.message || 'Failed to issue walk-in token.');
    } finally {
      setBusyId(null);
    }
  };

  const waitingCount = tokens.filter((t) => t.status === 'waiting').length;
  const calledTokens = tokens.filter((t) => t.status === 'calling');
  const servingTokens = tokens.filter((t) => t.status === 'serving');
  const activeDeskTokens = [...servingTokens, ...calledTokens];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      {/* Action & Desk Bar */}
      <div className="office-card" style={{ padding: '1rem 1.25rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.85rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <div>
            <label htmlFor="desk-counter-select" style={{ fontSize: '0.72rem', marginBottom: '2px' }}>Operating Counter</label>
            <select
              id="desk-counter-select"
              value={selectedCounterName}
              onChange={(e) => setSelectedCounterName(e.target.value)}
              style={{ width: 'auto', minWidth: '150px', height: '36px', fontSize: '0.82rem' }}
            >
              <option value="">Unassigned Desk</option>
              {counters.map((c) => (
                <option key={c._id} value={c.name}>
                  {c.name} ({c.status})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="desk-queue-select" style={{ fontSize: '0.72rem', marginBottom: '2px' }}>Call Next From Department</label>
            <select
              id="desk-queue-select"
              value={selectedQueueId}
              onChange={(e) => setSelectedQueueId(e.target.value)}
              style={{ width: 'auto', minWidth: '185px', height: '36px', fontSize: '0.82rem' }}
            >
              <option value="">Any Waiting Queue (Earliest)</option>
              {queues
                .filter((q) => services.some((s) => String(s._id) === String(q.service?._id || q.service)))
                .map((q) => (
                  <option key={q._id} value={q._id}>
                    {q.name}
                  </option>
                ))}
            </select>
          </div>

          <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', paddingTop: '1rem' }}>
            <span className="badge badge-amber">{waitingCount} Waiting</span>
            <span className="badge badge-blue">{calledTokens.length} Called</span>
            <span className="badge badge-emerald">{servingTokens.length} Serving</span>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setWalkInOpen(true)}
            className="btn-secondary"
            style={{ height: '38px', minHeight: '38px' }}
          >
            <Plus size={15} />
            <span>Walk-in Token</span>
          </button>
          <button
            type="button"
            onClick={handleCallNext}
            disabled={busyId === 'CALL_NEXT'}
            className="btn-primary"
            style={{ height: '38px', minHeight: '38px' }}
          >
            <PhoneCall size={15} />
            <span>{busyId === 'CALL_NEXT' ? 'Calling...' : 'Call Next Patient'}</span>
          </button>
        </div>
      </div>

      {/* Department-Wise Queues Filter Strip */}
      {departmentStats.length > 0 && (
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            onClick={() => setServiceFilter('')}
            className={serviceFilter === '' ? 'btn-primary' : 'btn-secondary'}
            style={{ height: '32px', minHeight: '32px', fontSize: '0.78rem', padding: '0 0.75rem' }}
          >
            All Departments
          </button>
          {departmentStats.map((d) => {
            const active = serviceFilter === d.serviceId;
            return (
              <button
                key={d.serviceId}
                type="button"
                onClick={() => setServiceFilter(active ? '' : d.serviceId)}
                className={active ? 'btn-primary' : 'btn-secondary'}
                style={{ height: '32px', minHeight: '32px', fontSize: '0.78rem', padding: '0 0.75rem' }}
              >
                <span>{d.name}</span>
                <span style={{ opacity: 0.85, fontSize: '0.72rem' }}>
                  ({d.waiting}W / {d.serving}S)
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Currently Serving & Called Patients Section */}
      {activeDeskTokens.length > 0 && (
        <section className="office-card" style={{ padding: '1rem 1.25rem' }} aria-label="Currently Serving and Called Patients">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem' }}>
            <UserCheck size={16} color="#059669" />
            <h2 style={{ fontSize: '0.95rem', fontWeight: 700, margin: 0 }}>
              Currently Serving &amp; Called at Desks ({activeDeskTokens.length})
            </h2>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: '0.75rem' }}>
            {activeDeskTokens.map((tok) => (
              <div
                key={tok._id}
                style={{
                  padding: '0.85rem',
                  borderRadius: '8px',
                  border: `1px solid ${tok.status === 'serving' ? '#a7f3d0' : '#bfdbfe'}`,
                  backgroundColor: tok.status === 'serving' ? '#ecfdf5' : '#eff6ff',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.5rem',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontFamily: 'JetBrains Mono, monospace', fontWeight: 700, fontSize: '1rem' }}>
                    {tok.tokenNumber}
                  </span>
                  <StatusBadge status={tok.status} />
                </div>
                <div style={{ fontSize: '0.82rem', color: '#0f172a', fontWeight: 600 }}>
                  {tok.customerName}
                </div>
                <div style={{ fontSize: '0.75rem', color: '#475569' }}>
                  {tok.service?.name || 'Department'} • {tok.assignedCounter || 'Service Counter'}
                  {(tok.assignedDoctor || tok.assignedStaffName) ? ` • ${tok.assignedDoctor || tok.assignedStaffName}` : ''}
                </div>
                <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginTop: '0.2rem' }}>
                  {tok.status === 'calling' && (
                    <>
                      <button
                        type="button"
                        className="office-action-btn primary"
                        disabled={Boolean(busyId)}
                        onClick={() => handleTokenAction(tok._id, 'serve')}
                      >
                        <Play size={12} /> Start Serving
                      </button>
                      <button
                        type="button"
                        className="office-action-btn info"
                        disabled={Boolean(busyId)}
                        onClick={() => handleTokenAction(tok._id, 'recall')}
                      >
                        <RotateCcw size={12} /> Recall
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="office-action-btn success"
                    disabled={Boolean(busyId)}
                    onClick={() => handleTokenAction(tok._id, 'complete')}
                  >
                    <CheckCircle2 size={12} /> Mark Completed
                  </button>
                  <button
                    type="button"
                    className="office-action-btn warning"
                    disabled={Boolean(busyId)}
                    onClick={() => handleTokenAction(tok._id, 'skip')}
                  >
                    <SkipForward size={12} /> Skip
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {feedbackMsg.text && (
        <div
          role={feedbackMsg.type === 'error' ? 'alert' : 'status'}
          style={{
            padding: '0.75rem 1rem',
            borderRadius: '8px',
            fontSize: '0.84rem',
            fontWeight: 500,
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            backgroundColor: feedbackMsg.type === 'error' ? '#fef2f2' : '#ecfdf5',
            border: `1px solid ${feedbackMsg.type === 'error' ? '#fecaca' : '#a7f3d0'}`,
            color: feedbackMsg.type === 'error' ? '#991b1b' : '#065f46',
          }}
        >
          <AlertCircle size={15} />
          <span>{feedbackMsg.text}</span>
        </div>
      )}

      {/* Filters Bar */}
      <div className="office-card" style={{ padding: '0.85rem 1.25rem', display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: '320px' }}>
          <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
          <input
            type="text"
            placeholder="Search token #, patient, or phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search queue tokens"
            style={{ paddingLeft: '32px', height: '36px', fontSize: '0.82rem' }}
          />
        </div>

        <select
          value={serviceFilter}
          onChange={(e) => setServiceFilter(e.target.value)}
          aria-label="Filter by department or service"
          style={{ width: 'auto', minWidth: '170px', height: '36px', fontSize: '0.82rem' }}
        >
          <option value="">All Departments</option>
          {services.map((s) => (
            <option key={s._id} value={s._id}>{s.name} ({s.prefix})</option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by token status"
          style={{ width: 'auto', minWidth: '150px', height: '36px', fontSize: '0.82rem' }}
        >
          <option value="ALL">All Active &amp; Today</option>
          <option value="WAITING">WAITING</option>
          <option value="CALLED">CALLED</option>
          <option value="SERVING">SERVING</option>
          <option value="COMPLETED">COMPLETED</option>
          <option value="SKIPPED">SKIPPED</option>
          <option value="CANCELLED">CANCELLED</option>
        </select>

        <button type="button" onClick={loadQueue} className="btn-secondary" style={{ height: '36px', minHeight: '36px' }}>
          <RefreshCw size={14} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Professional Live Queue Table */}
      <div className="office-card" style={{ padding: '0.25rem' }}>
        <div tabIndex={0} role="region" aria-labelledby="live-queue-caption" className="office-table-wrapper">
          <table className="office-table office-table-responsive">
            <caption id="live-queue-caption" style={{ textAlign: 'left', padding: '0.75rem 1rem', fontWeight: 700, fontSize: '0.92rem', color: '#0f172a' }}>
              Live Queue Tokens ({tokens.length})
            </caption>
            <thead>
              <tr>
                <th>Token Number</th>
                <th>Patient / Customer</th>
                <th>Department / Service</th>
                <th>Booking Time</th>
                <th>Waiting Duration</th>
                <th>Doctor / Counter</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && tokens.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: '2.5rem', color: '#64748b' }}>
                    Loading live queue...
                  </td>
                </tr>
              ) : tokens.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: '2.5rem', color: '#64748b' }}>
                    No tokens match the current queue filters.
                  </td>
                </tr>
              ) : (
                tokens.map((tok) => {
                  const s = tok.status;
                  const canCall = s === 'waiting';
                  const canRecall = s === 'calling';
                  const canServe = s === 'calling' || s === 'waiting';
                  const canComplete = s === 'serving' || s === 'calling';
                  const canSkip = s === 'waiting' || s === 'calling' || s === 'serving';
                  const canCancel = s === 'waiting' || s === 'calling' || s === 'serving' || s === 'skipped';
                  const canRequeue = s === 'skipped';

                  return (
                    <tr key={tok._id}>
                      <th>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                          <span style={{ fontFamily: 'JetBrains Mono, monospace', fontWeight: 700 }}>
                            {tok.tokenNumber}
                          </span>
                          {tok.priorityStatus === 'verified' && (
                            <span className="badge badge-rose" style={{ fontSize: '0.65rem', width: 'fit-content' }}>
                              PRIORITY
                            </span>
                          )}
                          {tok.priorityStatus === 'pending' && (
                            <div style={{ display: 'flex', gap: '4px', alignItems: 'center', marginTop: '2px' }}>
                              <span className="badge badge-amber" style={{ fontSize: '0.64rem' }}>
                                PRIORITY PENDING
                              </span>
                              <button
                                type="button"
                                className="office-action-btn success"
                                style={{ height: '22px', minHeight: '22px', padding: '0 6px', fontSize: '0.68rem' }}
                                onClick={() => handlePriorityReview(tok._id, 'approve')}
                                title="Verify & Approve Priority"
                              >
                                <ShieldCheck size={11} /> Approve
                              </button>
                            </div>
                          )}
                        </div>
                      </th>
                      <td data-label="Patient">
                        <div style={{ fontWeight: 600 }}>{tok.customerName}</div>
                        {tok.phone && <div style={{ fontSize: '0.74rem', color: '#64748b' }}>{tok.phone}</div>}
                      </td>
                      <td data-label="Department">
                        <div>{tok.service?.name || 'Service'}</div>
                        <div style={{ fontSize: '0.73rem', color: '#64748b' }}>Party: {tok.partySize || 1}</div>
                      </td>
                      <td data-label="Booking Time">
                        {tok.joinedAt ? new Date(tok.joinedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '-'}
                      </td>
                      <td data-label="Waiting">
                        <span style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                          {s === 'completed' || s === 'cancelled'
                            ? `${tok.estimatedWaitMinutes || 0}m est`
                            : formatDurationSince(tok.joinedAt)}
                        </span>
                      </td>
                      <td data-label="Doctor / Counter">
                        {tok.assignedCounter || tok.assignedDoctor || tok.assignedStaffName ? (
                          <div>
                            <div style={{ fontWeight: 600 }}>{tok.assignedCounter || 'Desk'}</div>
                            {(tok.assignedDoctor || tok.assignedStaffName) && (
                              <div style={{ fontSize: '0.73rem', color: '#64748b' }}>
                                {tok.assignedDoctor || tok.assignedStaffName}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span style={{ color: '#94a3b8' }}>Unassigned</span>
                        )}
                      </td>
                      <td data-label="Status">
                        <StatusBadge status={tok.status} />
                      </td>
                      <td data-label="Actions">
                        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                          {canCall && (
                            <button
                              type="button"
                              className="office-action-btn info"
                              disabled={Boolean(busyId)}
                              onClick={() => handleTokenAction(tok._id, 'call')}
                            >
                              <PhoneCall size={12} /> Call Token
                            </button>
                          )}
                          {canRecall && (
                            <button
                              type="button"
                              className="office-action-btn info"
                              disabled={Boolean(busyId)}
                              onClick={() => handleTokenAction(tok._id, 'recall')}
                            >
                              <RotateCcw size={12} /> Recall
                            </button>
                          )}
                          {canServe && (
                            <button
                              type="button"
                              className="office-action-btn primary"
                              disabled={Boolean(busyId)}
                              onClick={() => handleTokenAction(tok._id, 'serve')}
                            >
                              <Play size={12} /> Start Serving
                            </button>
                          )}
                          {canComplete && (
                            <button
                              type="button"
                              className="office-action-btn success"
                              disabled={Boolean(busyId)}
                              onClick={() => handleTokenAction(tok._id, 'complete')}
                            >
                              <CheckCircle2 size={12} /> Mark Completed
                            </button>
                          )}
                          {canSkip && (
                            <button
                              type="button"
                              className="office-action-btn warning"
                              disabled={Boolean(busyId)}
                              onClick={() => handleTokenAction(tok._id, 'skip')}
                            >
                              <SkipForward size={12} /> Skip
                            </button>
                          )}
                          {canCancel && (
                            <button
                              type="button"
                              className="office-action-btn danger"
                              disabled={Boolean(busyId)}
                              onClick={() => handleTokenAction(tok._id, 'cancel')}
                            >
                              <XCircle size={12} /> Cancel
                            </button>
                          )}
                          {canRequeue && (
                            <button
                              type="button"
                              className="office-action-btn info"
                              disabled={Boolean(busyId)}
                              onClick={() => handleTokenAction(tok._id, 'requeue')}
                            >
                              <RotateCcw size={12} /> Re-queue
                            </button>
                          )}
                          {!canCall && !canRecall && !canServe && !canComplete && !canSkip && !canCancel && !canRequeue && (
                            <span style={{ fontSize: '0.74rem', color: '#94a3b8' }}>Finalized</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Walk-in Token Dialog */}
      <OfficeModal isOpen={walkInOpen} onClose={() => setWalkInOpen(false)} title="Issue Walk-In Queue Token">
        <form onSubmit={handleWalkInSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div className="office-field-group">
            <label htmlFor="walkin-name">Patient / Visitor Full Name *</label>
            <input
              id="walkin-name"
              type="text"
              required
              autoFocus
              placeholder="e.g. Rajesh Kumar"
              value={walkInForm.customerName}
              onChange={(e) => setWalkInForm({ ...walkInForm, customerName: e.target.value })}
              className="office-input"
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <div className="office-field-group">
              <label htmlFor="walkin-phone">Phone Number</label>
              <input
                id="walkin-phone"
                type="tel"
                placeholder="+1 555-0199"
                value={walkInForm.phone}
                onChange={(e) => setWalkInForm({ ...walkInForm, phone: e.target.value })}
              />
            </div>

            <div className="office-field-group">
              <label htmlFor="walkin-email">Email (Optional)</label>
              <input
                id="walkin-email"
                type="email"
                placeholder="visitor@example.com"
                value={walkInForm.customerEmail}
                onChange={(e) => setWalkInForm({ ...walkInForm, customerEmail: e.target.value })}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '0.75rem' }}>
            <div className="office-field-group">
              <label htmlFor="walkin-service">Department / Service *</label>
              <select
                id="walkin-service"
                value={walkInForm.serviceId}
                onChange={(e) => setWalkInForm({ ...walkInForm, serviceId: e.target.value })}
              >
                {services.filter((s) => s.isActive).map((s) => (
                  <option key={s._id} value={s._id}>{s.name} ({s.prefix})</option>
                ))}
              </select>
            </div>
            <div className="office-field-group">
              <label htmlFor="walkin-party">Party Size</label>
              <input
                id="walkin-party"
                type="number"
                min={1}
                max={10}
                value={walkInForm.partySize}
                onChange={(e) => setWalkInForm({ ...walkInForm, partySize: Number(e.target.value) || 1 })}
              />
            </div>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', margin: 0 }}>
            <input
              type="checkbox"
              checked={walkInForm.isPriority}
              onChange={(e) => setWalkInForm({ ...walkInForm, isPriority: e.target.checked })}
              style={{ width: 'auto', height: 'auto' }}
            />
            <span style={{ fontSize: '0.84rem', fontWeight: 600, color: '#0f172a' }}>
              Verified Priority Token (Senior Citizen / Emergency)
            </span>
          </label>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.5rem' }}>
            <button type="button" onClick={() => setWalkInOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={busyId === 'WALK_IN'} className="btn-primary">
              {busyId === 'WALK_IN' ? 'Issuing...' : 'Issue Token'}
            </button>
          </div>
        </form>
      </OfficeModal>
    </div>
  );
}
