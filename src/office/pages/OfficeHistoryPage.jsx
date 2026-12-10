import React, { useState, useEffect, useCallback } from 'react';
import { Search, RefreshCw, AlertCircle, Mail } from 'lucide-react';
import { officeApi } from '../../api/client';
import { StatusBadge } from '../components/StatusBadge';

export function OfficeHistoryPage({ officeId, refreshTrigger }) {
  const [tab, setTab] = useState('tokens'); // 'tokens' | 'audit' | 'emails'
  const [tokens, setTokens] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [emailLogs, setEmailLogs] = useState([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [histRes, emailRes] = await Promise.all([
        officeApi.getHistory(officeId, {
          status: statusFilter,
          search,
          date: dateFilter,
        }),
        officeApi.getEmailLogs(officeId),
      ]);
      if (histRes.success && histRes.data) {
        setTokens(histRes.data.tokens || []);
        setAuditLogs(histRes.data.auditLogs || []);
      }
      if (emailRes.success && emailRes.data) {
        setEmailLogs(emailRes.data || []);
      }
    } catch (err) {
      setError(err.message || 'Failed to load office history.');
    } finally {
      setLoading(false);
    }
  }, [officeId, statusFilter, search, dateFilter]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory, refreshTrigger]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div style={{ display: 'flex', gap: '0.4rem', background: '#ffffff', padding: '4px', borderRadius: '8px', border: '1px solid #e2e8f0', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setTab('tokens')}
            className={tab === 'tokens' ? 'btn-primary' : 'btn-secondary'}
            style={{ height: '32px', minHeight: '32px', border: 'none', boxShadow: 'none' }}
          >
            Token History ({tokens.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('audit')}
            className={tab === 'audit' ? 'btn-primary' : 'btn-secondary'}
            style={{ height: '32px', minHeight: '32px', border: 'none', boxShadow: 'none' }}
          >
            Audit Logs ({auditLogs.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('emails')}
            className={tab === 'emails' ? 'btn-primary' : 'btn-secondary'}
            style={{ height: '32px', minHeight: '32px', border: 'none', boxShadow: 'none' }}
          >
            <Mail size={14} /> Email Logs ({emailLogs.length})
          </button>
        </div>

        <button type="button" onClick={loadHistory} className="btn-secondary" style={{ height: '36px', minHeight: '36px' }}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {error && (
        <div role="alert" style={{ padding: '0.75rem 1rem', borderRadius: '8px', background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', display: 'flex', gap: '0.5rem', alignItems: 'center', fontSize: '0.84rem' }}>
          <AlertCircle size={15} /> {error}
        </div>
      )}

      {tab === 'tokens' && (
        <>
          <div className="office-card" style={{ padding: '0.85rem 1.25rem', display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: '300px' }}>
              <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
              <input
                type="text"
                placeholder="Search token # or customer..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ paddingLeft: '32px', height: '36px', fontSize: '0.82rem' }}
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '150px', height: '36px', fontSize: '0.82rem' }}
            >
              <option value="ALL">All Statuses</option>
              <option value="COMPLETED">COMPLETED</option>
              <option value="SKIPPED">SKIPPED</option>
              <option value="CANCELLED">CANCELLED</option>
              <option value="WAITING">WAITING</option>
              <option value="CALLED">CALLED</option>
              <option value="SERVING">SERVING</option>
            </select>

            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              aria-label="Filter by booking date"
              style={{ width: 'auto', height: '36px', fontSize: '0.82rem', padding: '0 0.65rem', border: '1px solid #cbd5e1', borderRadius: '6px' }}
            />
          </div>

          <div className="office-card" style={{ padding: '0.25rem' }}>
            <div tabIndex={0} role="region" aria-labelledby="history-table-caption" className="office-table-wrapper">
              <table className="office-table office-table-responsive">
                <caption id="history-table-caption" style={{ textAlign: 'left', padding: '0.75rem 1rem', fontWeight: 700, fontSize: '0.92rem' }}>
                  Token Records
                </caption>
                <thead>
                  <tr>
                    <th>Token Number</th>
                    <th>Customer</th>
                    <th>Service</th>
                    <th>Booked At</th>
                    <th>Counter / Staff</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && tokens.length === 0 ? (
                    <tr><td colSpan={6} style={{ textAlign: 'center', padding: '2rem', color: '#64748b' }}>Loading history...</td></tr>
                  ) : tokens.length === 0 ? (
                    <tr><td colSpan={6} style={{ textAlign: 'center', padding: '2rem', color: '#64748b' }}>No token history matches your filters.</td></tr>
                  ) : (
                    tokens.map((tok) => (
                      <tr key={tok._id}>
                        <th style={{ fontFamily: 'JetBrains Mono, monospace' }}>{tok.tokenNumber}</th>
                        <td data-label="Customer">{tok.customerName}</td>
                        <td data-label="Service">{tok.service?.name || 'Service'}</td>
                        <td data-label="Booked At">{tok.joinedAt ? new Date(tok.joinedAt).toLocaleString() : '-'}</td>
                        <td data-label="Handled By">
                          {tok.assignedCounter || '-'}
                          {tok.assignedStaffName ? ` (${tok.assignedStaffName})` : ''}
                        </td>
                        <td data-label="Status"><StatusBadge status={tok.status} /></td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {tab === 'audit' && (
        <div className="office-card" style={{ padding: '0.25rem' }}>
          <div tabIndex={0} role="region" aria-labelledby="audit-table-caption" className="office-table-wrapper">
            <table className="office-table office-table-responsive">
              <caption id="audit-table-caption" style={{ textAlign: 'left', padding: '0.75rem 1rem', fontWeight: 700, fontSize: '0.92rem' }}>
                Office Activity Audit Trail
              </caption>
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Entity</th>
                  <th>Summary</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.length === 0 ? (
                  <tr><td colSpan={5} style={{ textAlign: 'center', padding: '2rem', color: '#64748b' }}>No audit entries recorded yet.</td></tr>
                ) : (
                  auditLogs.map((log) => (
                    <tr key={log._id}>
                      <th>{new Date(log.createdAt).toLocaleString()}</th>
                      <td data-label="Actor">
                        <div style={{ fontWeight: 600 }}>{log.actorName}</div>
                        <div style={{ fontSize: '0.72rem', color: '#64748b' }}>{log.actorRole}</div>
                      </td>
                      <td data-label="Action"><span className="badge badge-indigo">{log.action}</span></td>
                      <td data-label="Entity">{log.entityType}</td>
                      <td data-label="Summary">{log.summary}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'emails' && (
        <div className="office-card" style={{ padding: '0.25rem' }}>
          <div tabIndex={0} role="region" aria-labelledby="email-logs-caption" className="office-table-wrapper">
            <table className="office-table office-table-responsive">
              <caption id="email-logs-caption" style={{ textAlign: 'left', padding: '0.75rem 1rem', fontWeight: 700, fontSize: '0.92rem' }}>
                SMTP Email Notification Delivery Logs
              </caption>
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Token</th>
                  <th>Recipient Email</th>
                  <th>Event Type</th>
                  <th>Delivery Status</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {emailLogs.length === 0 ? (
                  <tr><td colSpan={6} style={{ textAlign: 'center', padding: '2rem', color: '#64748b' }}>No email notification records yet.</td></tr>
                ) : (
                  emailLogs.map((item) => (
                    <tr key={item._id}>
                      <th>{new Date(item.createdAt).toLocaleString()}</th>
                      <td data-label="Token" style={{ fontFamily: 'JetBrains Mono, monospace', fontWeight: 600 }}>
                        {item.token?.tokenNumber || '-'}
                      </td>
                      <td data-label="Recipient">{item.email || 'None'}</td>
                      <td data-label="Event"><span className="badge badge-indigo">{item.notificationType}</span></td>
                      <td data-label="Status">
                        <span className={`badge ${item.deliveryStatus === 'SENT' ? 'badge-emerald' : item.deliveryStatus === 'FAILED' ? 'badge-rose' : 'badge-amber'}`}>
                          {item.deliveryStatus}
                        </span>
                      </td>
                      <td data-label="Details" style={{ fontSize: '0.76rem', color: '#475569' }}>
                        {item.errorMessage || (item.sentAt ? `Sent (${item.attempts} attempt${item.attempts === 1 ? '' : 's'})` : item.subject)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
