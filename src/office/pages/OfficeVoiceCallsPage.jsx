import React, { useState, useEffect, useCallback } from 'react';
import {
  PhoneCall,
  PhoneForwarded,
  PhoneOff,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Search,
  RefreshCw,
  MessageSquare,
  FileText,
  Settings,
  ShieldCheck,
  ShieldAlert,
  RotateCcw,
  UserCheck,
  Activity,
} from 'lucide-react';
import { officeApi } from '../../api/client';
import { StatusBadge } from '../components/StatusBadge';
import { OfficeModal } from '../components/OfficeModal';

const FILTER_OPTIONS = [
  { value: 'today', label: "Today's Bookings" },
  { value: 'upcoming', label: 'Upcoming / Active' },
  { value: 'pending_calls', label: 'Pending AI Calls' },
  { value: 'unanswered', label: 'Unanswered / Failed' },
  { value: 'confirmed_arrival', label: 'Confirmed Arrival' },
  { value: 'running_late', label: 'Running Late' },
  { value: 'completed', label: 'Completed Visits' },
  { value: 'all', label: 'All Recent Bookings' },
];

const ACTIVE_CALL_STATUSES = ['QUEUED', 'INITIATED', 'RINGING', 'ANSWERED', 'IN_PROGRESS'];

function formatDateTime(value) {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDuration(seconds) {
  if (!seconds && seconds !== 0) return '-';
  const s = Number(seconds);
  if (Number.isNaN(s) || s <= 0) return '0s';
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return mins > 0 ? `${mins}m ${rem}s` : `${rem}s`;
}

function formatLabel(value) {
  if (!value) return '-';
  return String(value).replace(/_/g, ' ');
}

export function OfficeVoiceCallsPage({ officeId, role, refreshTrigger }) {
  const [activeTab, setActiveTab] = useState('bookings'); // 'bookings' | 'history' | 'settings'
  const [filter, setFilter] = useState('today');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionBanner, setActionBanner] = useState({ type: '', text: '' });

  const [data, setData] = useState({
    office: null,
    statistics: {},
    bookings: [],
    calls: [],
    departments: [],
    voiceSettings: {},
    providerStatus: {},
  });

  // Modals & action states
  const [confirmBooking, setConfirmBooking] = useState(null);
  const [initiatingCall, setInitiatingCall] = useState(false);
  const [smsSendingTokenId, setSmsSendingTokenId] = useState('');
  const [retryingCallId, setRetryingCallId] = useState('');

  const [detailsModalOpen, setDetailsModalOpen] = useState(false);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [selectedCallDetails, setSelectedCallDetails] = useState(null);
  const [selectedTranscript, setSelectedTranscript] = useState([]);

  // Settings state (for OFFICE_ADMIN / HOSPITAL_ADMIN / SUPER_ADMIN)
  const [settingsForm, setSettingsForm] = useState({
    autoCallAfterBooking: false,
    autoCallBeforeAppointment: false,
    autoCallWhenApproaching: false,
    reminderMinutesBefore: 30,
    approachingPositionThreshold: 2,
    maxRetryAttempts: 2,
    minRetryIntervalMinutes: 30,
    callingHoursStart: '09:00',
    callingHoursEnd: '20:00',
    retryOnNoAnswer: true,
    retryOnBusy: true,
    retryOnFailed: false,
  });
  const [savingSettings, setSavingSettings] = useState(false);

  const canConfigureSettings = ['OFFICE_ADMIN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'].includes(role);

  const loadVoiceData = useCallback(async () => {
    if (!officeId) return;
    setLoading(true);
    setError('');
    try {
      const res = await officeApi.getVoiceCalls(officeId, {
        filter,
        serviceId: departmentFilter || undefined,
        search: searchTerm.trim() || undefined,
      });
      const payload = res.data || {};
      setData(payload);
      if (payload.voiceSettings) {
        setSettingsForm((prev) => ({
          ...prev,
          ...payload.voiceSettings,
        }));
      }
    } catch (err) {
      setError(err.message || 'Failed to load AI Voice Call bookings and call logs.');
    } finally {
      setLoading(false);
    }
  }, [officeId, filter, departmentFilter, searchTerm]);

  useEffect(() => {
    loadVoiceData();
  }, [loadVoiceData, refreshTrigger]);

  const handleOpenDetails = async (callId) => {
    if (!callId) return;
    setDetailsModalOpen(true);
    setDetailsLoading(true);
    setSelectedCallDetails(null);
    setSelectedTranscript([]);
    try {
      const [detailRes, transcriptRes] = await Promise.all([
        officeApi.getVoiceCallById(callId, officeId),
        officeApi.getVoiceCallTranscript(callId, officeId),
      ]);
      setSelectedCallDetails(detailRes.data || null);
      setSelectedTranscript(transcriptRes.data?.transcript || detailRes.data?.conversationTranscript || []);
    } catch (err) {
      setActionBanner({ type: 'error', text: err.message || 'Unable to load call details and transcript.' });
      setDetailsModalOpen(false);
    } finally {
      setDetailsLoading(false);
    }
  };

  const handleConfirmInitiateCall = async () => {
    if (!confirmBooking) return;
    setInitiatingCall(true);
    setActionBanner({ type: '', text: '' });
    try {
      const res = await officeApi.initiateVoiceCall(confirmBooking._id, officeId);
      setActionBanner({
        type: 'success',
        text: res.message || `Automated call initiated for token ${confirmBooking.tokenNumber}.`,
      });
      setConfirmBooking(null);
      await loadVoiceData();
    } catch (err) {
      const msg = err.message || 'Unable to place automated voice call.';
      const cleanMsg = /trial accounts have limited parameter access/i.test(msg)
        ? 'Live outbound AI calling requires an upgraded Twilio account (Twilio Free Trial restricts custom call webhooks).'
        : msg;
      setActionBanner({
        type: 'error',
        text: cleanMsg,
      });
      setConfirmBooking(null);
    } finally {
      setInitiatingCall(false);
    }
  };

  const handleRetryCall = async (callRecordId, tokenNumber) => {
    setRetryingCallId(callRecordId);
    setActionBanner({ type: '', text: '' });
    try {
      const res = await officeApi.retryVoiceCall(callRecordId, officeId);
      setActionBanner({
        type: 'success',
        text: res.message || `Retry call initiated for ${tokenNumber || 'customer'}.`,
      });
      await loadVoiceData();
    } catch (err) {
      setActionBanner({ type: 'error', text: err.message || 'Retry call failed.' });
    } finally {
      setRetryingCallId('');
    }
  };

  const handleSendBookingSms = async (booking) => {
    setSmsSendingTokenId(booking._id);
    setActionBanner({ type: '', text: '' });
    try {
      const res = await officeApi.sendBookingSms(booking._id, officeId);
      setActionBanner({
        type: 'success',
        text: res.message || `Booking reminder SMS sent for ${booking.tokenNumber}.`,
      });
    } catch (err) {
      setActionBanner({ type: 'error', text: err.message || 'Failed to send SMS reminder.' });
    } finally {
      setSmsSendingTokenId('');
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSavingSettings(true);
    setActionBanner({ type: '', text: '' });
    try {
      const res = await officeApi.updateVoiceSettings(officeId, settingsForm);
      setActionBanner({
        type: 'success',
        text: res.message || 'Office AI voice calling rules saved.',
      });
      await loadVoiceData();
    } catch (err) {
      setActionBanner({ type: 'error', text: err.message || 'Unable to update voice settings.' });
    } finally {
      setSavingSettings(false);
    }
  };

  const stats = data.statistics || {};
  const bookings = data.bookings || [];
  const calls = data.calls || [];
  const departments = data.departments || [];
  const providerStatus = data.providerStatus || {};

  const activeCalls = calls.filter((c) => ACTIVE_CALL_STATUSES.includes(c.callStatus));

  const getTokenHistoryCalls = (tokenId) =>
    calls.filter((c) => String(c.tokenId?._id || c.tokenId) === String(tokenId));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h1 style={{ fontSize: '1.35rem', fontWeight: 700, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <PhoneCall size={22} color="#1e40af" />
            AI Customer Calls
          </h1>
          <p style={{ fontSize: '0.86rem', color: '#64748b', marginTop: '0.25rem' }}>
            Automated Twilio voice confirmations, arrival tracking, and SMS booking reminders scoped strictly to{' '}
            <strong>{data.office?.name || 'your assigned office'}</strong>.
          </p>
        </div>

        <button
          type="button"
          className="office-action-btn"
          onClick={loadVoiceData}
          disabled={loading}
          style={{ height: '36px', padding: '0 0.9rem' }}
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      {/* Honest Provider Configuration Alert */}
      {(!providerStatus.telephonyConfigured || !providerStatus.smsConfigured) && (
        <div
          className="office-card"
          style={{
            padding: '0.95rem 1.15rem',
            borderColor: '#f59e0b',
            backgroundColor: '#fffbeb',
            display: 'flex',
            gap: '0.75rem',
            alignItems: 'flex-start',
          }}
        >
          <AlertTriangle size={18} color="#b45309" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div style={{ fontSize: '0.84rem', color: '#78350f', lineHeight: 1.5 }}>
            <strong>Provider Setup Required for Live Calls / SMS:</strong>{' '}
            {!providerStatus.telephonyConfigured && (
              <span>
                Outbound AI calling is disabled until{' '}
                <code>TWILIO_ACCOUNT_SID</code>, <code>TWILIO_AUTH_TOKEN</code>,{' '}
                <code>TWILIO_PHONE_NUMBER</code>, and a public HTTPS <code>TWILIO_WEBHOOK_BASE_URL</code> are configured on the server.{' '}
              </span>
            )}
            {!providerStatus.smsConfigured && (
              <span>
                SMS OTP &amp; booking SMS reminders require <code>SMS_PROVIDER</code> (`twilio` or `fast2sms`) and credentials in server `.env`.
              </span>
            )}
          </div>
        </div>
      )}

      {/* Action Feedback Banner (success notices only) */}
      {actionBanner.text && actionBanner.type === 'success' && (
        <div
          className="office-card"
          style={{
            padding: '0.85rem 1.1rem',
            borderColor: actionBanner.type === 'error' ? '#fca5a5' : '#86efac',
            backgroundColor: actionBanner.type === 'error' ? '#fef2f2' : '#f0fdf4',
            color: actionBanner.type === 'error' ? '#991b1b' : '#166534',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.75rem',
            fontSize: '0.85rem',
            fontWeight: 500,
          }}
        >
          <span>{actionBanner.text}</span>
          <button
            type="button"
            className="office-action-btn"
            onClick={() => setActionBanner({ type: '', text: '' })}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Live Active Call Status Indicator */}
      {activeCalls.length > 0 && (
        <div
          className="office-card"
          style={{
            padding: '0.9rem 1.15rem',
            borderColor: '#93c5fd',
            backgroundColor: '#eff6ff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.75rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', color: '#1e3a8a', fontSize: '0.86rem' }}>
            <Activity size={17} />
            <span>
              <strong>{activeCalls.length} Active Call{activeCalls.length > 1 ? 's' : ''} In Progress:</strong>{' '}
              {activeCalls
                .map((c) => `${c.tokenId?.tokenNumber || c.callId} (${formatLabel(c.callStatus)})`)
                .join(' · ')}
            </span>
          </div>
          <button
            type="button"
            className="office-action-btn info"
            onClick={() => handleOpenDetails(activeCalls[0]._id)}
          >
            Inspect Live Call
          </button>
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="office-kpi-grid">
        <div className="office-kpi-card">
          <div className="office-kpi-label">
            <span>Total Calls</span>
            <PhoneCall size={16} color="#1e40af" />
          </div>
          <div className="office-kpi-value">{stats.totalCalls ?? 0}</div>
          <div className="office-kpi-sub">{stats.callsToday ?? 0} placed today</div>
        </div>

        <div className="office-kpi-card">
          <div className="office-kpi-label">
            <span>Calls Completed</span>
            <CheckCircle2 size={16} color="#059669" />
          </div>
          <div className="office-kpi-value">{stats.callsCompleted ?? 0}</div>
          <div className="office-kpi-sub">{stats.callsInProgress ?? 0} currently live</div>
        </div>

        <div className="office-kpi-card">
          <div className="office-kpi-label">
            <span>Confirmed Arrival</span>
            <UserCheck size={16} color="#0284c7" />
          </div>
          <div className="office-kpi-value">{stats.confirmedArrival ?? 0}</div>
          <div className="office-kpi-sub">{stats.runningLate ?? 0} running late</div>
        </div>

        <div className="office-kpi-card">
          <div className="office-kpi-label">
            <span>Unanswered / Failed</span>
            <PhoneOff size={16} color="#dc2626" />
          </div>
          <div className="office-kpi-value">{(stats.callsUnanswered ?? 0) + (stats.callsFailed ?? 0)}</div>
          <div className="office-kpi-sub">{stats.cancellationRequested ?? 0} cancel / unable notices</div>
        </div>
      </div>

      {/* View Switcher Tabs */}
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', borderBottom: '1px solid #e2e8f0', paddingBottom: '0.65rem' }}>
        <button
          type="button"
          className={`office-action-btn ${activeTab === 'bookings' ? 'primary' : ''}`}
          style={{ height: '36px', padding: '0 0.95rem', fontSize: '0.82rem' }}
          onClick={() => setActiveTab('bookings')}
        >
          <PhoneForwarded size={14} />
          Office Bookings ({bookings.length})
        </button>

        <button
          type="button"
          className={`office-action-btn ${activeTab === 'history' ? 'primary' : ''}`}
          style={{ height: '36px', padding: '0 0.95rem', fontSize: '0.82rem' }}
          onClick={() => setActiveTab('history')}
        >
          <FileText size={14} />
          Call History &amp; Transcripts ({calls.length})
        </button>

        {canConfigureSettings && (
          <button
            type="button"
            className={`office-action-btn ${activeTab === 'settings' ? 'primary' : ''}`}
            style={{ height: '36px', padding: '0 0.95rem', fontSize: '0.82rem' }}
            onClick={() => setActiveTab('settings')}
          >
            <Settings size={14} />
            Voice Calling Rules
          </button>
        )}
      </div>

      {/* TAB 1: BOOKINGS & CALL TRIGGERS */}
      {activeTab === 'bookings' && (
        <div className="office-card" style={{ padding: '1.15rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* Filters */}
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: '340px' }}>
              <Search size={15} color="#64748b" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search customer, token number, mobile..."
                style={{
                  width: '100%',
                  padding: '0.5rem 0.75rem 0.5rem 2rem',
                  border: '1px solid #cbd5e1',
                  borderRadius: '7px',
                  fontSize: '0.84rem',
                }}
              />
            </div>

            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              style={{ padding: '0.5rem 0.75rem', border: '1px solid #cbd5e1', borderRadius: '7px', fontSize: '0.84rem', backgroundColor: '#fff' }}
            >
              {FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <select
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              style={{ padding: '0.5rem 0.75rem', border: '1px solid #cbd5e1', borderRadius: '7px', fontSize: '0.84rem', backgroundColor: '#fff' }}
            >
              <option value="">All Departments</option>
              {departments.map((d) => (
                <option key={d._id} value={d._id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          {error ? (
            <div style={{ padding: '1.25rem', color: '#991b1b', fontSize: '0.88rem' }}>{error}</div>
          ) : loading ? (
            <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b', fontSize: '0.88rem' }}>
              Loading real bookings from MongoDB...
            </div>
          ) : bookings.length === 0 ? (
            <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b', fontSize: '0.88rem' }}>
              No bookings matched this filter for {data.office?.name || 'this office'}.
            </div>
          ) : (
            <div className="office-table-wrapper">
              <table className="office-table office-table-responsive">
                <thead>
                  <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
                    <th style={{ padding: '0.65rem 0.75rem' }}>Token</th>
                    <th style={{ padding: '0.65rem 0.75rem' }}>Customer &amp; Mobile</th>
                    <th style={{ padding: '0.65rem 0.75rem' }}>Verification &amp; Consent</th>
                    <th style={{ padding: '0.65rem 0.75rem' }}>Booking &amp; Dept</th>
                    <th style={{ padding: '0.65rem 0.75rem' }}>Queue &amp; Staff</th>
                    <th style={{ padding: '0.65rem 0.75rem' }}>Status &amp; Arrival</th>
                    <th style={{ padding: '0.65rem 0.75rem' }}>Last Call</th>
                    <th style={{ padding: '0.65rem 0.75rem' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {bookings.map((b) => {
                    const tokenCalls = getTokenHistoryCalls(b._id);
                    const latestCallId = b.lastVoiceCallId || tokenCalls[0]?._id;
                    const hasPriorCall = Boolean(b.lastCallStatus);
                    return (
                      <tr key={b._id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td data-label="Token" style={{ padding: '0.7rem 0.75rem', fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap' }}>
                          {b.tokenNumber}
                        </td>

                        <td data-label="Customer & Mobile" style={{ padding: '0.7rem 0.75rem' }}>
                          <div style={{ fontWeight: 600, color: '#0f172a' }}>{b.customerName}</div>
                          <div style={{ fontSize: '0.76rem', color: '#475569', fontFamily: 'monospace' }}>
                            {b.hasRegisteredPhone ? b.registeredPhoneMasked : 'No registered mobile'}
                          </div>
                        </td>

                        <td data-label="Verification & Consent" style={{ padding: '0.7rem 0.75rem' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.75rem' }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', color: b.phoneVerified ? '#065f46' : '#b45309', fontWeight: 600 }}>
                              {b.phoneVerified ? <ShieldCheck size={13} /> : <ShieldAlert size={13} />}
                              {b.phoneVerified ? 'OTP Verified' : 'Unverified'}
                            </span>
                            <span style={{ color: b.voiceReminderConsent ? '#1e40af' : '#64748b' }}>
                              {b.voiceReminderConsent ? 'Voice Opt-in Active' : 'No Voice Consent'}
                            </span>
                          </div>
                        </td>

                        <td data-label="Booking & Dept" style={{ padding: '0.7rem 0.75rem' }}>
                          <div style={{ fontWeight: 600, color: '#0f172a' }}>{b.departmentName}</div>
                          <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                            {b.bookingDate} · {b.bookingTime}
                          </div>
                          <div style={{ fontSize: '0.73rem', color: '#64748b' }}>{b.officeName}</div>
                        </td>

                        <td data-label="Queue & Staff" style={{ padding: '0.7rem 0.75rem' }}>
                          <div style={{ fontSize: '0.78rem', color: '#0f172a' }}>
                            Pos #{b.position ?? '-'} ({b.peopleAhead ?? 0} ahead)
                          </div>
                          <div style={{ fontSize: '0.75rem', color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                            <Clock size={12} /> ~{b.estimatedWaitMinutes ?? 0}m wait
                          </div>
                          <div style={{ fontSize: '0.74rem', color: '#475569' }}>
                            {b.assignedDoctorOrStaff !== '-' ? `${b.assignedDoctorOrStaff} · ` : ''}
                            Counter {b.counterName}
                          </div>
                        </td>

                        <td data-label="Status & Arrival" style={{ padding: '0.7rem 0.75rem' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', alignItems: 'flex-start' }}>
                            <StatusBadge status={b.status} />
                            <span
                              style={{
                                fontSize: '0.72rem',
                                fontWeight: 600,
                                padding: '0.12rem 0.45rem',
                                borderRadius: '999px',
                                backgroundColor:
                                  b.arrivalConfirmation === 'CONFIRMED'
                                    ? '#ecfdf5'
                                    : b.arrivalConfirmation === 'RUNNING_LATE'
                                    ? '#fffbeb'
                                    : b.arrivalConfirmation === 'UNABLE_TO_ATTEND'
                                    ? '#fef2f2'
                                    : '#f1f5f9',
                                color:
                                  b.arrivalConfirmation === 'CONFIRMED'
                                    ? '#065f46'
                                    : b.arrivalConfirmation === 'RUNNING_LATE'
                                    ? '#92400e'
                                    : b.arrivalConfirmation === 'UNABLE_TO_ATTEND'
                                    ? '#991b1b'
                                    : '#475569',
                              }}
                            >
                              {formatLabel(b.arrivalConfirmation)}
                              {b.expectedDelayMinutes ? ` (+${b.expectedDelayMinutes}m)` : ''}
                            </span>
                          </div>
                        </td>

                        <td data-label="Last Call" style={{ padding: '0.7rem 0.75rem', fontSize: '0.76rem', color: '#475569' }}>
                          {b.lastCallStatus ? (
                            <>
                              <div style={{ fontWeight: 600, color: '#0f172a' }}>{formatLabel(b.lastCallStatus)}</div>
                              <div>{formatDateTime(b.lastCallAt)}</div>
                            </>
                          ) : (
                            <span style={{ color: '#94a3b8' }}>Not called yet</span>
                          )}
                        </td>

                        <td data-label="Actions" style={{ padding: '0.7rem 0.75rem' }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                            <button
                              type="button"
                              className="office-action-btn primary"
                              disabled={!b.callEligible}
                              title={b.callEligible ? 'Place automated AI call via Twilio' : b.eligibilityReason}
                              onClick={() => setConfirmBooking(b)}
                            >
                              <PhoneCall size={13} />
                              {hasPriorCall ? 'Call Again' : 'Call Customer using AI'}
                            </button>

                            <button
                              type="button"
                              className="office-action-btn info"
                              disabled={!b.smsEligible || smsSendingTokenId === b._id}
                              title={b.smsEligible ? 'Send real booking SMS reminder' : 'Requires verified mobile & configured SMS provider'}
                              onClick={() => handleSendBookingSms(b)}
                            >
                              <MessageSquare size={13} />
                              {smsSendingTokenId === b._id ? 'Sending...' : 'SMS'}
                            </button>

                            {latestCallId && (
                              <button
                                type="button"
                                className="office-action-btn"
                                onClick={() => handleOpenDetails(latestCallId)}
                              >
                                <FileText size={13} />
                                Details ({tokenCalls.length || 1})
                              </button>
                            )}
                          </div>
                          {!b.callEligible && b.eligibilityReason && (
                            <div style={{ fontSize: '0.7rem', color: '#94a3b8', marginTop: '0.25rem', maxWidth: '240px' }}>
                              {b.eligibilityReason}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: CALL HISTORY & TRANSCRIPTS */}
      {activeTab === 'history' && (
        <div className="office-card" style={{ padding: '1.15rem' }}>
          {calls.length === 0 ? (
            <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b', fontSize: '0.88rem' }}>
              No automated AI voice calls have been recorded for this office yet.
            </div>
          ) : (
            <div className="office-table-wrapper">
              <table className="office-table office-table-responsive">
                <thead>
                  <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
                    <th style={{ padding: '0.65rem 0.75rem' }}>Date &amp; Time</th>
                    <th style={{ padding: '0.65rem 0.75rem' }}>Token &amp; Customer</th>
                    <th style={{ padding: '0.65rem 0.75rem' }}>Call Status</th>
                    <th style={{ padding: '0.65rem 0.75rem' }}>Duration</th>
                    <th style={{ padding: '0.65rem 0.75rem' }}>Detected Intent</th>
                    <th style={{ padding: '0.65rem 0.75rem' }}>Arrival Status</th>
                    <th style={{ padding: '0.65rem 0.75rem' }}>Triggered By</th>
                    <th style={{ padding: '0.65rem 0.75rem' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {calls.map((c) => {
                    const retryAllowed =
                      ['NO_ANSWER', 'BUSY', 'FAILED'].includes(c.callStatus) &&
                      providerStatus.telephonyConfigured;
                    return (
                      <tr key={c._id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td data-label="Date & Time" style={{ padding: '0.7rem 0.75rem', fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
                          <div>{formatDateTime(c.callStartTime || c.createdAt)}</div>
                          <div style={{ color: '#64748b', fontFamily: 'monospace', fontSize: '0.71rem' }}>{c.callId}</div>
                        </td>

                        <td data-label="Token & Customer" style={{ padding: '0.7rem 0.75rem' }}>
                          <div style={{ fontWeight: 600 }}>{c.tokenId?.tokenNumber || '-'}</div>
                          <div style={{ fontSize: '0.76rem', color: '#475569' }}>{c.customerId?.name || 'Customer'}</div>
                          <div style={{ fontSize: '0.73rem', color: '#64748b', fontFamily: 'monospace' }}>{c.phoneNumberMasked || '-'}</div>
                        </td>

                        <td data-label="Call Status" style={{ padding: '0.7rem 0.75rem' }}>
                          <span style={{ fontWeight: 600, fontSize: '0.78rem', color: c.callStatus === 'COMPLETED' ? '#065f46' : c.callStatus === 'FAILED' ? '#991b1b' : '#1e40af' }}>
                            {formatLabel(c.callStatus)}
                          </span>
                          {c.retryCount > 0 && (
                            <div style={{ fontSize: '0.71rem', color: '#64748b' }}>Retry #{c.retryCount}</div>
                          )}
                        </td>

                        <td data-label="Duration" style={{ padding: '0.7rem 0.75rem', fontSize: '0.8rem' }}>
                          {formatDuration(c.duration)}
                        </td>

                        <td data-label="Detected Intent" style={{ padding: '0.7rem 0.75rem', fontSize: '0.78rem' }}>
                          {formatLabel(c.detectedIntent)}
                        </td>

                        <td data-label="Arrival Status" style={{ padding: '0.7rem 0.75rem', fontSize: '0.78rem' }}>
                          {formatLabel(c.arrivalConfirmation)}
                        </td>

                        <td data-label="Triggered By" style={{ padding: '0.7rem 0.75rem', fontSize: '0.76rem', color: '#475569' }}>
                          <div>{formatLabel(c.callType || 'MANUAL')}</div>
                          <div>{c.callInitiatedBy?.name || 'Scheduler'}</div>
                        </td>

                        <td data-label="Actions" style={{ padding: '0.7rem 0.75rem' }}>
                          <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="office-action-btn info"
                              onClick={() => handleOpenDetails(c._id)}
                            >
                              <FileText size={13} />
                              Transcript
                            </button>

                            {retryAllowed && (
                              <button
                                type="button"
                                className="office-action-btn warning"
                                disabled={retryingCallId === c._id}
                                onClick={() => handleRetryCall(c._id, c.tokenId?.tokenNumber)}
                              >
                                <RotateCcw size={13} />
                                {retryingCallId === c._id ? 'Retrying...' : 'Retry'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: VOICE SETTINGS (ADMIN ONLY) */}
      {activeTab === 'settings' && canConfigureSettings && (
        <form onSubmit={handleSaveSettings} className="office-card" style={{ padding: '1.35rem', maxWidth: '760px', display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
          <div>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700, color: '#0f172a' }}>
              Automated Voice Calling Rules
            </h2>
            <p style={{ fontSize: '0.82rem', color: '#64748b', marginTop: '0.2rem' }}>
              Automatic triggers remain opt-in and only place calls to customers with OTP-verified mobile numbers and active voice consent during allowed calling hours.
            </p>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: '0.86rem', color: '#0f172a' }}>
              <input
                type="checkbox"
                checked={Boolean(settingsForm.autoCallAfterBooking)}
                onChange={(e) => setSettingsForm((p) => ({ ...p, autoCallAfterBooking: e.target.checked }))}
              />
              Auto-call customer immediately after token booking (requires consent &amp; calling hours)
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: '0.86rem', color: '#0f172a' }}>
              <input
                type="checkbox"
                checked={Boolean(settingsForm.autoCallBeforeAppointment)}
                onChange={(e) => setSettingsForm((p) => ({ ...p, autoCallBeforeAppointment: e.target.checked }))}
              />
              Auto-call customer ahead of estimated appointment turn
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: '0.86rem', color: '#0f172a' }}>
              <input
                type="checkbox"
                checked={Boolean(settingsForm.autoCallWhenApproaching)}
                onChange={(e) => setSettingsForm((p) => ({ ...p, autoCallWhenApproaching: e.target.checked }))}
              />
              Auto-call customer when queue turn is approaching threshold
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.9rem' }}>
            <div className="office-field-group">
              <label style={{ fontSize: '0.78rem', fontWeight: 600, color: '#475569' }}>Reminder Minutes Before</label>
              <input
                type="number"
                min={5}
                max={240}
                value={settingsForm.reminderMinutesBefore ?? 30}
                onChange={(e) => setSettingsForm((p) => ({ ...p, reminderMinutesBefore: Number(e.target.value) }))}
                style={{ padding: '0.5rem 0.65rem', border: '1px solid #cbd5e1', borderRadius: '7px' }}
              />
            </div>

            <div className="office-field-group">
              <label style={{ fontSize: '0.78rem', fontWeight: 600, color: '#475569' }}>Approaching Position Threshold</label>
              <input
                type="number"
                min={1}
                max={15}
                value={settingsForm.approachingPositionThreshold ?? 2}
                onChange={(e) => setSettingsForm((p) => ({ ...p, approachingPositionThreshold: Number(e.target.value) }))}
                style={{ padding: '0.5rem 0.65rem', border: '1px solid #cbd5e1', borderRadius: '7px' }}
              />
            </div>

            <div className="office-field-group">
              <label style={{ fontSize: '0.78rem', fontWeight: 600, color: '#475569' }}>Max Retry Attempts</label>
              <input
                type="number"
                min={0}
                max={5}
                value={settingsForm.maxRetryAttempts ?? 2}
                onChange={(e) => setSettingsForm((p) => ({ ...p, maxRetryAttempts: Number(e.target.value) }))}
                style={{ padding: '0.5rem 0.65rem', border: '1px solid #cbd5e1', borderRadius: '7px' }}
              />
            </div>

            <div className="office-field-group">
              <label style={{ fontSize: '0.78rem', fontWeight: 600, color: '#475569' }}>Min Retry Interval (Minutes)</label>
              <input
                type="number"
                min={5}
                max={180}
                value={settingsForm.minRetryIntervalMinutes ?? 30}
                onChange={(e) => setSettingsForm((p) => ({ ...p, minRetryIntervalMinutes: Number(e.target.value) }))}
                style={{ padding: '0.5rem 0.65rem', border: '1px solid #cbd5e1', borderRadius: '7px' }}
              />
            </div>

            <div className="office-field-group">
              <label style={{ fontSize: '0.78rem', fontWeight: 600, color: '#475569' }}>Calling Hours Start (IST)</label>
              <input
                type="time"
                value={settingsForm.callingHoursStart || '09:00'}
                onChange={(e) => setSettingsForm((p) => ({ ...p, callingHoursStart: e.target.value }))}
                style={{ padding: '0.5rem 0.65rem', border: '1px solid #cbd5e1', borderRadius: '7px' }}
              />
            </div>

            <div className="office-field-group">
              <label style={{ fontSize: '0.78rem', fontWeight: 600, color: '#475569' }}>Calling Hours End (IST)</label>
              <input
                type="time"
                value={settingsForm.callingHoursEnd || '20:00'}
                onChange={(e) => setSettingsForm((p) => ({ ...p, callingHoursEnd: e.target.value }))}
                style={{ padding: '0.5rem 0.65rem', border: '1px solid #cbd5e1', borderRadius: '7px' }}
              />
            </div>
          </div>

          <div style={{ display: 'flex', gap: '1.15rem', flexWrap: 'wrap', fontSize: '0.84rem' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <input
                type="checkbox"
                checked={Boolean(settingsForm.retryOnNoAnswer)}
                onChange={(e) => setSettingsForm((p) => ({ ...p, retryOnNoAnswer: e.target.checked }))}
              />
              Allow retry on No Answer
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <input
                type="checkbox"
                checked={Boolean(settingsForm.retryOnBusy)}
                onChange={(e) => setSettingsForm((p) => ({ ...p, retryOnBusy: e.target.checked }))}
              />
              Allow retry on Busy
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <input
                type="checkbox"
                checked={Boolean(settingsForm.retryOnFailed)}
                onChange={(e) => setSettingsForm((p) => ({ ...p, retryOnFailed: e.target.checked }))}
              />
              Allow retry on Failed
            </label>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="submit"
              className="office-action-btn primary"
              disabled={savingSettings}
              style={{ height: '38px', padding: '0 1.15rem', fontSize: '0.84rem' }}
            >
              {savingSettings ? 'Saving Rules...' : 'Save Voice Settings'}
            </button>
          </div>
        </form>
      )}

      {/* CALL CONFIRMATION MODAL */}
      <OfficeModal
        isOpen={Boolean(confirmBooking)}
        onClose={() => !initiatingCall && setConfirmBooking(null)}
        title="Confirm Automated AI Voice Call"
        maxWidth="480px"
      >
        {confirmBooking && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', fontSize: '0.88rem' }}>
            <p style={{ color: '#334155', lineHeight: 1.55 }}>
              This will initiate a <strong>real outgoing automated call via Twilio</strong> to the customer&apos;s verified registered mobile number.
            </p>

            <div style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '0.9rem', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              <div><strong>Customer:</strong> {confirmBooking.customerName}</div>
              <div><strong>Registered Mobile:</strong> <span style={{ fontFamily: 'monospace' }}>{confirmBooking.registeredPhoneMasked}</span></div>
              <div><strong>Token Number:</strong> {confirmBooking.tokenNumber}</div>
              <div><strong>Booking Time:</strong> {confirmBooking.bookingDate} · {confirmBooking.bookingTime}</div>
              <div><strong>Office &amp; Dept:</strong> {confirmBooking.officeName} ({confirmBooking.departmentName})</div>
              <div>
                <strong>Consent Status:</strong>{' '}
                <span style={{ color: '#065f46', fontWeight: 600 }}>OTP Verified &amp; Opted In</span>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
              <button
                type="button"
                className="office-action-btn"
                disabled={initiatingCall}
                onClick={() => setConfirmBooking(null)}
                style={{ height: '36px', padding: '0 0.9rem' }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="office-action-btn primary"
                disabled={initiatingCall}
                onClick={handleConfirmInitiateCall}
                style={{ height: '36px', padding: '0 1rem' }}
              >
                <PhoneCall size={14} />
                {initiatingCall ? 'Placing Call...' : 'Place Real AI Call'}
              </button>
            </div>
          </div>
        )}
      </OfficeModal>

      {/* CALL DETAILS & TRANSCRIPT MODAL */}
      <OfficeModal
        isOpen={detailsModalOpen}
        onClose={() => setDetailsModalOpen(false)}
        title="AI Voice Call Details & Transcript"
        maxWidth="640px"
      >
        {detailsLoading ? (
          <div style={{ padding: '1.5rem', textAlign: 'center', color: '#64748b', fontSize: '0.88rem' }}>
            Loading call metadata and transcript...
          </div>
        ) : !selectedCallDetails ? (
          <div style={{ padding: '1.25rem', color: '#64748b', fontSize: '0.88rem' }}>
            No call details available.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', fontSize: '0.85rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.6rem', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '0.85rem' }}>
              <div><strong>Call ID:</strong> <span style={{ fontFamily: 'monospace' }}>{selectedCallDetails.callId}</span></div>
              <div><strong>Provider SID:</strong> <span style={{ fontFamily: 'monospace' }}>{selectedCallDetails.providerCallId || '-'}</span></div>
              <div><strong>Status:</strong> {formatLabel(selectedCallDetails.callStatus)}</div>
              <div><strong>Outcome:</strong> {formatLabel(selectedCallDetails.callOutcome)}</div>
              <div><strong>Detected Intent:</strong> {formatLabel(selectedCallDetails.detectedIntent)}</div>
              <div><strong>Arrival Status:</strong> {formatLabel(selectedCallDetails.arrivalConfirmation)}</div>
              <div><strong>Start Time:</strong> {formatDateTime(selectedCallDetails.callStartTime || selectedCallDetails.createdAt)}</div>
              <div><strong>Duration:</strong> {formatDuration(selectedCallDetails.duration)}</div>
              <div><strong>Retry Count:</strong> {selectedCallDetails.retryCount ?? 0}</div>
              <div><strong>Confidence:</strong> {selectedCallDetails.intentConfidence ?? '-'}</div>
            </div>

            {selectedCallDetails.failureReason && (
              <div style={{ padding: '0.7rem 0.85rem', borderRadius: '7px', backgroundColor: '#fef2f2', color: '#991b1b', border: '1px solid #fecaca' }}>
                <strong>Failure Reason:</strong> {selectedCallDetails.failureReason}
              </div>
            )}

            <div>
              <h3 style={{ fontSize: '0.88rem', fontWeight: 700, color: '#0f172a', marginBottom: '0.5rem' }}>
                Sanitized Conversation Transcript
              </h3>
              {selectedTranscript.length === 0 ? (
                <p style={{ color: '#64748b', fontSize: '0.82rem' }}>
                  No conversation turns recorded yet for this call.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', maxHeight: '300px', overflowY: 'auto', paddingRight: '0.25rem' }}>
                  {selectedTranscript.map((turn, idx) => (
                    <div
                      key={`${turn.timestamp || idx}-${idx}`}
                      style={{
                        padding: '0.65rem 0.8rem',
                        borderRadius: '8px',
                        border: '1px solid #e2e8f0',
                        backgroundColor: turn.speaker === 'AI' ? '#eff6ff' : '#ffffff',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', color: '#64748b', marginBottom: '0.2rem' }}>
                        <strong style={{ color: turn.speaker === 'AI' ? '#1e40af' : '#0f172a' }}>
                          {turn.speaker === 'AI' ? 'QueueLess AI Voice Assistant' : 'Customer Response'}
                        </strong>
                        <span>{formatDateTime(turn.timestamp)}</span>
                      </div>
                      <div style={{ color: '#0f172a', lineHeight: 1.45 }}>{turn.text || turn.message}</div>
                      {turn.intent && (
                        <div style={{ fontSize: '0.71rem', color: '#475569', marginTop: '0.25rem' }}>
                          Intent: <strong>{formatLabel(turn.intent)}</strong>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </OfficeModal>
    </div>
  );
}
