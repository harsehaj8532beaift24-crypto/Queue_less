import React, { useState, useEffect, useCallback } from 'react';
import {
  Ticket,
  Clock,
  CheckCircle2,
  UserCheck,
  SkipForward,
  Monitor,
  TrendingUp,
  RefreshCw,
  ArrowRight,
  Building2,
  Star,
} from 'lucide-react';
import { officeApi, analyticsApi } from '../../api/client';
import { DailyTrafficChart, ServicePerformanceChart, HourlyTrafficChart } from '../components/OfficeCharts';
import { StatusBadge } from '../components/StatusBadge';

export function OfficeDashboardPage({ officeId, role, onNavigate, refreshTrigger }) {
  const [data, setData] = useState(null);
  const [superStats, setSuperStats] = useState(null);
  const [aiModel, setAiModel] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const promises = [
        officeApi.getDashboard(officeId),
        officeId ? analyticsApi.getPredictionModel(officeId).catch(() => null) : Promise.resolve(null),
      ];
      if (role === 'SUPER_ADMIN') {
        promises.push(officeApi.getSuperStats());
      }
      const [dashRes, modelRes, superRes] = await Promise.all(promises);
      if (dashRes.success) {
        setData(dashRes.data);
        const resolvedOfficeId = officeId || dashRes.data?.office?._id;
        if (modelRes?.success) {
          setAiModel(modelRes.data);
        } else if (resolvedOfficeId) {
          analyticsApi.getPredictionModel(resolvedOfficeId).then((r) => {
            if (r?.success) setAiModel(r.data);
          }).catch(() => {});
        }
      }
      if (superRes?.success) setSuperStats(superRes.data);
    } catch (err) {
      setError(err.message || 'Failed to load dashboard data.');
    } finally {
      setLoading(false);
    }
  }, [officeId, role]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard, refreshTrigger]);

  if (loading && !data) {
    return <div className="office-card" style={{ padding: '2.5rem', textAlign: 'center', color: '#64748b' }}>Loading live office statistics from MongoDB...</div>;
  }

  if (error) {
    return (
      <div className="office-card" style={{ padding: '1.5rem', color: '#991b1b', backgroundColor: '#fef2f2', borderColor: '#fecaca' }}>
        {error}
      </div>
    );
  }

  const stats = data?.stats || {};
  const office = data?.office || {};

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.35rem' }}>
      {/* Top Action Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h2 style={{ fontSize: '1.25rem', fontWeight: 700, margin: 0 }}>{office.name || 'Office Overview'}</h2>
          <p style={{ fontSize: '0.84rem', color: '#64748b', marginTop: '2px' }}>
            {office.address}{office.city ? `, ${office.city}` : ''}{office.state ? `, ${office.state}` : ''} {office.operatingHours ? `• Hours: ${office.operatingHours}` : ''} • Staff: {stats.totalStaff ?? 0} • Departments: {stats.totalDepartments ?? 0}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
          <button type="button" onClick={loadDashboard} className="btn-secondary" style={{ height: '36px', minHeight: '36px' }}>
            <RefreshCw size={14} />
            <span>Refresh</span>
          </button>
          <button type="button" onClick={() => onNavigate('/office/queue')} className="btn-primary" style={{ height: '36px', minHeight: '36px' }}>
            <span>Manage Live Queue</span>
            <ArrowRight size={14} />
          </button>
        </div>
      </div>

      {/* Super Admin System-Wide Summary */}
      {role === 'SUPER_ADMIN' && superStats && (
        <section className="office-card" style={{ padding: '1.1rem 1.25rem', backgroundColor: '#f8fafc' }} aria-label="System-wide Statistics">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.85rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700, fontSize: '0.9rem', color: '#0f172a' }}>
              <Building2 size={16} />
              <span>System-Wide Platform Overview (All Offices)</span>
            </div>
            <button type="button" onClick={() => onNavigate('/office/settings')} className="btn-secondary" style={{ height: '30px', minHeight: '30px', fontSize: '0.76rem' }}>
              Manage Offices
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.75rem' }}>
            <div className="office-card" style={{ padding: '0.75rem 0.9rem' }}>
              <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>Total Offices</div>
              <div style={{ fontSize: '1.25rem', fontWeight: 700 }}>{superStats.totalOffices} <span style={{ fontSize: '0.72rem', color: '#059669', fontWeight: 500 }}>({superStats.activeOffices} active / {superStats.inactiveOffices} inactive)</span></div>
            </div>
            <div className="office-card" style={{ padding: '0.75rem 0.9rem' }}>
              <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>Office Admins</div>
              <div style={{ fontSize: '1.25rem', fontWeight: 700 }}>{superStats.totalOfficeAdmins ?? 0}</div>
            </div>
            <div className="office-card" style={{ padding: '0.75rem 0.9rem' }}>
              <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>Active Staff</div>
              <div style={{ fontSize: '1.25rem', fontWeight: 700 }}>{superStats.totalStaff ?? 0}</div>
            </div>
            <div className="office-card" style={{ padding: '0.75rem 0.9rem' }}>
              <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>Registered Customers</div>
              <div style={{ fontSize: '1.25rem', fontWeight: 700 }}>{superStats.totalCustomers ?? 0}</div>
            </div>
            <div className="office-card" style={{ padding: '0.75rem 0.9rem' }}>
              <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>Total Tokens</div>
              <div style={{ fontSize: '1.25rem', fontWeight: 700 }}>{superStats.totalTokens ?? superStats.todayTokens ?? 0} <span style={{ fontSize: '0.72rem', color: '#2563eb', fontWeight: 500 }}>({superStats.todayTokens} today)</span></div>
            </div>
          </div>
        </section>
      )}

      {/* 8 Real Database KPI Cards */}
      <section className="office-kpi-grid" aria-label="Office Queue Metrics">
        <div className="office-kpi-card">
          <div className="office-kpi-label"><span>Total Tokens Today</span><Ticket size={15} color="#475569" /></div>
          <div className="office-kpi-value">{stats.totalTokensToday ?? 0}</div>
          <div className="office-kpi-sub">Issued since midnight</div>
        </div>

        <div className="office-kpi-card">
          <div className="office-kpi-label"><span>Currently Waiting</span><Clock size={15} color="#d97706" /></div>
          <div className="office-kpi-value">{stats.currentlyWaiting ?? 0}</div>
          <div className="office-kpi-sub">{stats.currentlyCalled ?? 0} currently called</div>
        </div>

        <div className="office-kpi-card">
          <div className="office-kpi-label"><span>Currently Serving</span><UserCheck size={15} color="#059669" /></div>
          <div className="office-kpi-value">{stats.currentlyServing ?? 0}</div>
          <div className="office-kpi-sub">At active service desks</div>
        </div>

        <div className="office-kpi-card">
          <div className="office-kpi-label"><span>Completed Tokens</span><CheckCircle2 size={15} color="#059669" /></div>
          <div className="office-kpi-value">{stats.completedTokens ?? 0}</div>
          <div className="office-kpi-sub">Today ({stats.totalServedAllTime ?? 0} total history)</div>
        </div>

        <div className="office-kpi-card">
          <div className="office-kpi-label"><span>Skipped Tokens</span><SkipForward size={15} color="#dc2626" /></div>
          <div className="office-kpi-value">{stats.skippedTokens ?? 0}</div>
          <div className="office-kpi-sub">{stats.cancelledTokens ?? 0} cancelled today</div>
        </div>

        <div className="office-kpi-card">
          <div className="office-kpi-label"><span>Average Waiting Time</span><Clock size={15} color="#2563eb" /></div>
          <div className="office-kpi-value">{stats.averageWaitingTime ?? 0} min</div>
          <div className="office-kpi-sub">Avg service: {stats.averageServiceTime ?? 0} min</div>
        </div>

        <div className="office-kpi-card">
          <div className="office-kpi-label"><span>Active Counters</span><Monitor size={15} color="#0f172a" /></div>
          <div className="office-kpi-value">{stats.activeCounters ?? 0} / {stats.totalCounters ?? 0}</div>
          <div className="office-kpi-sub">Open vs configured desks</div>
        </div>

        <div className="office-kpi-card">
          <div className="office-kpi-label"><span>Peak Queue Hours</span><TrendingUp size={15} color="#2563eb" /></div>
          <div className="office-kpi-value" style={{ fontSize: '1.15rem', paddingTop: '0.2rem' }}>{stats.peakQueueHours || 'N/A'}</div>
          <div className="office-kpi-sub">
            {stats.avgRating ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                <Star size={12} color="#d97706" /> {stats.avgRating}/5 ({stats.feedbackCount} reviews)
              </span>
            ) : 'Based on MongoDB traffic'}
          </div>
        </div>
      </section>

      {/* Charts Row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '1.25rem' }}>
        <section className="office-card" style={{ padding: '1.25rem' }}>
          <h3 style={{ fontSize: '0.98rem', fontWeight: 700, marginBottom: '0.25rem' }}>Daily Token Traffic (Last 7 Days)</h3>
          <p style={{ fontSize: '0.78rem', color: '#64748b', marginBottom: '1rem' }}>
            Real token volume aggregated from MongoDB by booking date.
          </p>
          <DailyTrafficChart data={data?.dailyTokenTraffic || []} />
        </section>

        <section className="office-card" style={{ padding: '1.25rem' }}>
          <h3 style={{ fontSize: '0.98rem', fontWeight: 700, marginBottom: '0.25rem' }}>Service Performance</h3>
          <p style={{ fontSize: '0.78rem', color: '#64748b', marginBottom: '1rem' }}>
            Completion throughput and average duration per office service.
          </p>
          <ServicePerformanceChart services={data?.servicePerformance || []} />
        </section>
      </div>

      {/* Hourly Distribution + Active Queue Preview */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '1.25rem' }}>
        <section className="office-card" style={{ padding: '1.25rem' }}>
          <h3 style={{ fontSize: '0.98rem', fontWeight: 700, marginBottom: '0.25rem' }}>Hourly Queue Load</h3>
          <p style={{ fontSize: '0.78rem', color: '#64748b', marginBottom: '0.75rem' }}>
            Peak queue hours highlighted in blue.
          </p>
          <HourlyTrafficChart hours={data?.hourlyTraffic || []} />
        </section>

        <section className="office-card" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <h3 style={{ fontSize: '0.98rem', fontWeight: 700, margin: 0 }}>Active Queue Snapshot</h3>
              <p style={{ fontSize: '0.78rem', color: '#64748b', margin: 0 }}>Next tokens waiting, called, or serving</p>
            </div>
            <button type="button" onClick={() => onNavigate('/office/queue')} className="office-action-btn primary">
              Open Queue
            </button>
          </div>

          {(data?.activeQueuePreview || []).length === 0 ? (
            <p style={{ fontSize: '0.84rem', color: '#64748b', padding: '1.5rem 0', textAlign: 'center' }}>
              No active tokens in queue right now.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {data.activeQueuePreview.map((tok) => (
                <div
                  key={tok._id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0.6rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    backgroundColor: '#f8fafc',
                    gap: '0.5rem',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.85rem', fontFamily: 'JetBrains Mono, monospace' }}>
                      {tok.tokenNumber}
                    </div>
                    <div style={{ fontSize: '0.76rem', color: '#475569' }}>
                      {tok.customerName} • {tok.service?.name || 'Service'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    {tok.assignedCounter && (
                      <span style={{ fontSize: '0.74rem', color: '#475569', fontWeight: 500 }}>{tok.assignedCounter}</span>
                    )}
                    <StatusBadge status={tok.status} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* AI Wait-Time Forecasting Diagnostics */}
      {aiModel && (
        <section className="office-card" style={{ padding: '1.25rem' }} aria-label="AI Waiting Time Prediction Model">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
            <div>
              <h3 style={{ fontSize: '0.98rem', fontWeight: 700, margin: 0 }}>AI Waiting-Time Prediction Engine</h3>
              <p style={{ fontSize: '0.78rem', color: '#64748b', margin: '2px 0 0' }}>
                {aiModel.algorithm} • Window: {aiModel.windowSize} completed tokens
              </p>
            </div>
            <span className="office-pill" style={{ backgroundColor: '#eff6ff', color: '#1e40af', borderColor: '#bfdbfe' }}>
              {aiModel.totalHistoricalSamples} MongoDB History Samples • {aiModel.dataDrivenServices}/{aiModel.totalServices} Services Trained
            </span>
          </div>

          {Array.isArray(aiModel.services) && aiModel.services.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.65rem', marginBottom: '0.85rem' }}>
              {aiModel.services.map((svc) => (
                <div key={svc.serviceId} style={{ padding: '0.65rem 0.8rem', borderRadius: '8px', border: '1px solid #e2e8f0', backgroundColor: '#f8fafc' }}>
                  <div style={{ fontWeight: 600, fontSize: '0.82rem', color: '#0f172a' }}>{svc.serviceName}</div>
                  <div style={{ fontSize: '0.75rem', color: '#475569', marginTop: '3px' }}>
                    EWMA: <strong>{svc.ewmaServiceMins}m</strong> • StdDev: ±{svc.stdDevMins}m • {svc.sampleSize} samples
                  </div>
                  <div style={{ fontSize: '0.7rem', color: svc.isDataDriven ? '#059669' : '#64748b', marginTop: '2px', fontWeight: 600 }}>
                    {svc.modelMode}
                  </div>
                </div>
              ))}
            </div>
          )}

          {Array.isArray(aiModel.limitations) && aiModel.limitations.length > 0 && (
            <div style={{ fontSize: '0.74rem', color: '#64748b', borderTop: '1px solid #e2e8f0', paddingTop: '0.65rem' }}>
              <strong>Model Scope & Limitations:</strong> {aiModel.limitations[0]}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
