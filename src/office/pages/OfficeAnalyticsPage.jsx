import React, { useState, useEffect, useCallback } from 'react';
import { RefreshCw, Star, AlertCircle, Cpu, AlertTriangle, TrendingUp, CheckCircle2, Sliders } from 'lucide-react';
import { officeApi } from '../../api/client';
import { DailyTrafficChart, ServicePerformanceChart, HourlyTrafficChart } from '../components/OfficeCharts';
import { StatusBadge } from '../components/StatusBadge';

export function OfficeAnalyticsPage({ officeId, refreshTrigger }) {
  const [range, setRange] = useState('7d');
  const [data, setData] = useState(null);
  const [aiIntel, setAiIntel] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [res, intelRes] = await Promise.all([
        officeApi.getAnalytics(officeId, range),
        officeApi.getAiIntelligence(officeId).catch(() => null),
      ]);
      if (res.success) setData(res.data);
      if (intelRes?.success) setAiIntel(intelRes.data);
    } catch (err) {
      setError(err.message || 'Failed to load analytics.');
    } finally {
      setLoading(false);
    }
  }, [officeId, range]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics, refreshTrigger]);

  const hourlyData = (data?.hourlyDistribution || []).map((h) => ({
    hour: h._id ?? 0,
    label: h._id === 0 ? '12 AM' : h._id < 12 ? `${h._id} AM` : h._id === 12 ? '12 PM' : `${h._id - 12} PM`,
    count: h.count || 0,
  }));

  const dailyData = (data?.dailyTraffic || []).map((d) => ({
    date: d._id,
    label: d._id,
    total: d.total,
    completed: d.completed,
    skipped: d.skipped,
    cancelled: d.cancelled,
  }));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h2 style={{ fontSize: '1.15rem', fontWeight: 700, margin: 0 }}>Office Reports & Analytics</h2>
          <p style={{ fontSize: '0.82rem', color: '#64748b', margin: '2px 0 0' }}>
            Real-time MongoDB aggregations across tokens, service durations, staff handling, and feedback.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <select
            aria-label="Analytics date range"
            value={range}
            onChange={(e) => setRange(e.target.value)}
            style={{ width: 'auto', height: '36px', fontSize: '0.82rem' }}
          >
            <option value="today">Today</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
          </select>
          <button type="button" onClick={loadAnalytics} className="btn-secondary" style={{ height: '36px', minHeight: '36px' }}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" style={{ padding: '0.75rem 1rem', borderRadius: '8px', background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', display: 'flex', gap: '0.5rem', alignItems: 'center', fontSize: '0.84rem' }}>
          <AlertCircle size={15} /> {error}
        </div>
      )}

      {loading && !data ? (
        <div className="office-card" style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>Loading analytics...</div>
      ) : (
        <>
          {/* Status Distribution Strip */}
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            {(data?.statusSummary || []).map((st) => (
              <div key={st._id} className="office-card" style={{ padding: '0.75rem 1rem', display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                <StatusBadge status={st._id} />
                <span style={{ fontSize: '1.15rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{st.count}</span>
              </div>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '1.25rem' }}>
            <section className="office-card" style={{ padding: '1.25rem' }}>
              <h3 style={{ fontSize: '0.98rem', fontWeight: 700, marginBottom: '0.75rem' }}>Daily Token Traffic</h3>
              <DailyTrafficChart data={dailyData} />
            </section>

            <section className="office-card" style={{ padding: '1.25rem' }}>
              <h3 style={{ fontSize: '0.98rem', fontWeight: 700, marginBottom: '0.75rem' }}>Hourly Throughput Distribution</h3>
              <HourlyTrafficChart hours={hourlyData} />
            </section>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '1.25rem' }}>
            <section className="office-card" style={{ padding: '1.25rem' }}>
              <h3 style={{ fontSize: '0.98rem', fontWeight: 700, marginBottom: '0.85rem' }}>Service Performance Breakdown</h3>
              <ServicePerformanceChart services={data?.serviceBreakdown || []} />
            </section>

            <section className="office-card" style={{ padding: '1.25rem' }}>
              <h3 style={{ fontSize: '0.98rem', fontWeight: 700, marginBottom: '0.85rem' }}>Staff Handling Summary</h3>
              {(data?.staffBreakdown || []).length === 0 ? (
                <p style={{ fontSize: '0.84rem', color: '#64748b' }}>No staff-assigned token handling recorded in this range.</p>
              ) : (
                <div className="office-table-wrapper">
                  <table className="office-table">
                    <thead>
                      <tr>
                        <th>Staff Member</th>
                        <th>Handled</th>
                        <th>Completed</th>
                        <th>Skipped</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.staffBreakdown.map((st) => (
                        <tr key={st.staffId}>
                          <th>{st.name}</th>
                          <td>{st.handled}</td>
                          <td>{st.completed}</td>
                          <td>{st.skipped}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          <section className="office-card" style={{ padding: '1.25rem' }}>
            <h3 style={{ fontSize: '0.98rem', fontWeight: 700, marginBottom: '0.85rem' }}>Recent Visitor Feedback</h3>
            {(data?.feedback || []).length === 0 ? (
              <p style={{ fontSize: '0.84rem', color: '#64748b' }}>No customer feedback submitted for this office yet.</p>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '0.85rem' }}>
                {data.feedback.map((fb) => (
                  <div key={fb._id} style={{ padding: '0.85rem', border: '1px solid #e2e8f0', borderRadius: '8px', background: '#f8fafc' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                      <span style={{ fontWeight: 600, fontSize: '0.84rem' }}>{fb.customerName}</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem', fontSize: '0.8rem', fontWeight: 700, color: '#92400e' }}>
                        <Star size={13} color="#d97706" fill="#d97706" /> {fb.rating}/5
                      </span>
                    </div>
                    <p style={{ fontSize: '0.8rem', color: '#475569', margin: 0 }}>{fb.comment || 'No comment provided.'}</p>
                    <div style={{ fontSize: '0.7rem', color: '#64748b', marginTop: '0.4rem' }}>
                      {fb.service?.name || 'General'} • {new Date(fb.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* AI QUEUE INTELLIGENCE SECTION */}
          {aiIntel && (
            <section className="office-card" style={{ padding: '1.35rem', display: 'flex', flexDirection: 'column', gap: '1.15rem' }} aria-label="AI Queue Intelligence">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.65rem', borderBottom: '1px solid #e2e8f0', paddingBottom: '0.85rem' }}>
                <div>
                  <h3 style={{ fontSize: '1.08rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <Cpu size={18} color="#1e40af" />
                    <span>AI Queue Intelligence</span>
                  </h3>
                  <p style={{ fontSize: '0.8rem', color: '#64748b', margin: '3px 0 0' }}>
                    {aiIntel.predictionModel?.algorithm}
                  </p>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span className="office-pill" style={{ backgroundColor: '#eff6ff', color: '#1e40af', borderColor: '#bfdbfe' }}>
                    MAE: {aiIntel.predictionModel?.overallMaeMins != null ? `${aiIntel.predictionModel.overallMaeMins}m` : 'Insufficient History'}
                  </span>
                  <span className="office-pill" style={{ backgroundColor: '#f1f5f9', color: '#0f172a', borderColor: '#cbd5e1' }}>
                    RMSE: {aiIntel.predictionModel?.overallRmseMins != null ? `${aiIntel.predictionModel.overallRmseMins}m` : 'N/A'}
                  </span>
                  <span className="office-pill" style={{ backgroundColor: '#ecfdf5', color: '#065f46', borderColor: '#a7f3d0' }}>
                    Counter Utilization: {aiIntel.optimization?.counterUtilizationPct ?? 0}%
                  </span>
                </div>
              </div>

              {/* Optimization Recommendations & Anomaly Alerts */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1rem' }}>
                <div style={{ padding: '1rem', border: '1px solid #e2e8f0', borderRadius: '8px', backgroundColor: '#f8fafc' }}>
                  <h4 style={{ fontSize: '0.9rem', fontWeight: 700, margin: '0 0 0.65rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <Sliders size={15} color="#0f172a" />
                    <span>Queue Optimization Recommendations</span>
                  </h4>
                  {(aiIntel.optimization?.recommendations || []).length === 0 ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem', color: '#065f46' }}>
                      <CheckCircle2 size={15} /> Queue workloads are balanced across active counters.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                      {aiIntel.optimization.recommendations.map((rec) => (
                        <div key={rec.id} style={{ padding: '0.65rem 0.75rem', backgroundColor: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '6px' }}>
                          <div style={{ fontWeight: 600, fontSize: '0.82rem', color: '#0f172a' }}>{rec.title}</div>
                          <div style={{ fontSize: '0.76rem', color: '#475569', marginTop: '2px' }}>{rec.detail}</div>
                          <div style={{ fontSize: '0.73rem', color: '#1e40af', marginTop: '3px', fontWeight: 500 }}>
                            Suggested Action (Supervisor Approval): {rec.recommendedAction}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div style={{ padding: '1rem', border: '1px solid #e2e8f0', borderRadius: '8px', backgroundColor: '#f8fafc' }}>
                  <h4 style={{ fontSize: '0.9rem', fontWeight: 700, margin: '0 0 0.65rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <AlertTriangle size={15} color="#b45309" />
                    <span>Statistical Queue Anomaly Detection ({aiIntel.anomalies?.anomalyCount ?? 0})</span>
                  </h4>
                  {(aiIntel.anomalies?.anomalies || []).length === 0 ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem', color: '#065f46' }}>
                      <CheckCircle2 size={15} /> No statistical duration or counter anomalies detected.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                      {aiIntel.anomalies.anomalies.map((an) => (
                        <div key={an.id} style={{ padding: '0.6rem 0.75rem', backgroundColor: '#fffbeb', border: '1px solid #fde68a', borderRadius: '6px' }}>
                          <div style={{ fontWeight: 600, fontSize: '0.82rem', color: '#92400e' }}>{an.title}</div>
                          <div style={{ fontSize: '0.75rem', color: '#78350f', marginTop: '2px' }}>{an.detail}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Peak-Hour Forecasting & Model Evaluation Table */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1rem' }}>
                <div style={{ padding: '1rem', border: '1px solid #e2e8f0', borderRadius: '8px', backgroundColor: '#ffffff' }}>
                  <h4 style={{ fontSize: '0.9rem', fontWeight: 700, margin: '0 0 0.6rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <TrendingUp size={15} color="#1e40af" />
                    <span>Peak-Hour & Day-of-Week Forecast</span>
                  </h4>
                  {!aiIntel.peakForecast?.hasSufficientData ? (
                    <p style={{ fontSize: '0.8rem', color: '#64748b', margin: 0 }}>
                      Insufficient historical traffic ({aiIntel.peakForecast?.totalObservedRecords || 0} records). Forecast populates automatically as tokens complete.
                    </p>
                  ) : (
                    <div style={{ fontSize: '0.8rem', color: '#334155', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                      <div>
                        <strong>Congestion Outlook (Now):</strong> {aiIntel.peakForecast.congestionOutlook}
                      </div>
                      <div>
                        <strong>Busiest Hours:</strong>{' '}
                        {(aiIntel.peakForecast.busiestHours || []).map((h) => `${h.label} (${h.volume})`).join(', ') || 'N/A'}
                      </div>
                      <div>
                        <strong>Busiest Days:</strong>{' '}
                        {(aiIntel.peakForecast.busiestDays || []).map((d) => `${d.dayName} (${d.volume})`).join(', ') || 'N/A'}
                      </div>
                    </div>
                  )}
                </div>

                <div style={{ padding: '1rem', border: '1px solid #e2e8f0', borderRadius: '8px', backgroundColor: '#ffffff' }}>
                  <h4 style={{ fontSize: '0.9rem', fontWeight: 700, margin: '0 0 0.6rem' }}>
                    Per-Service Model Validation (Chronological 75/25 Split)
                  </h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.78rem' }}>
                    {(aiIntel.predictionModel?.services || []).map((svc) => (
                      <div key={svc.serviceId} style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f1f5f9', paddingBottom: '0.25rem' }}>
                        <span style={{ fontWeight: 600 }}>{svc.serviceName} ({svc.sampleSize} samples)</span>
                        <span style={{ color: '#475569' }}>
                          {svc.evaluation?.status === 'EVALUATED'
                            ? `MAE ${svc.evaluation.maeMins}m • RMSE ${svc.evaluation.rmseMins}m`
                            : svc.modelMode}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
