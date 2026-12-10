import React from 'react';

/**
 * Clean Enterprise SVG Charts (zero external chart dependency)
 */

export function DailyTrafficChart({ data = [] }) {
  if (!data || data.length === 0) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b', fontSize: '0.85rem' }}>
        No token traffic recorded for this period yet.
      </div>
    );
  }

  const maxVal = Math.max(4, ...data.map((d) => d.total || 0));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', fontSize: '0.75rem', color: '#475569', flexWrap: 'wrap' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: '#0F172A' }} /> Total Issued
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: '#059669' }} /> Completed
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: '#DC2626' }} /> Skipped / Cancelled
        </span>
      </div>

      <div style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${data.length}, minmax(36px, 1fr))`,
        gap: '0.6rem',
        alignItems: 'end',
        height: '200px',
        paddingTop: '1.25rem',
        borderBottom: '1px solid #e2e8f0',
      }}>
        {data.map((item) => {
          const totalH = Math.round(((item.total || 0) / maxVal) * 150);
          const compH = Math.round(((item.completed || 0) / maxVal) * 150);
          const skipH = Math.round((((item.skipped || 0) + (item.cancelled || 0)) / maxVal) * 150);
          return (
            <div
              key={item.date || item.label}
              title={`${item.label}: ${item.total} total, ${item.completed} completed, ${item.skipped || 0} skipped`}
              style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end', gap: '0.35rem' }}
            >
              <span style={{ fontSize: '0.72rem', fontWeight: 600, color: '#0f172a', fontVariantNumeric: 'tabular-nums' }}>
                {item.total || 0}
              </span>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: '3px', height: '150px' }}>
                <div style={{
                  width: '12px',
                  height: `${Math.max(2, totalH)}px`,
                  backgroundColor: '#0F172A',
                  borderRadius: '3px 3px 0 0',
                  transition: 'height 0.25s ease',
                }} />
                <div style={{
                  width: '10px',
                  height: `${Math.max(2, compH)}px`,
                  backgroundColor: '#059669',
                  borderRadius: '3px 3px 0 0',
                  transition: 'height 0.25s ease',
                }} />
                <div style={{
                  width: '8px',
                  height: `${Math.max(2, skipH)}px`,
                  backgroundColor: '#DC2626',
                  borderRadius: '3px 3px 0 0',
                  transition: 'height 0.25s ease',
                }} />
              </div>
            </div>
          );
        })}
      </div>

      <div style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${data.length}, minmax(36px, 1fr))`,
        gap: '0.6rem',
        textAlign: 'center',
      }}>
        {data.map((item) => (
          <span key={item.date || item.label} style={{ fontSize: '0.7rem', color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {item.label?.split(',')[0] || item.date?.slice(5)}
          </span>
        ))}
      </div>
    </div>
  );
}

export function ServicePerformanceChart({ services = [] }) {
  if (!services || services.length === 0) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b', fontSize: '0.85rem' }}>
        No services configured for this office yet.
      </div>
    );
  }

  const maxTokens = Math.max(5, ...services.map((s) => s.totalTokens || s.servedCount || 0));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      {services.map((svc) => {
        const total = svc.totalTokens ?? ((svc.servedCount || 0) + (svc.skippedCount || 0));
        const completed = svc.completed ?? svc.servedCount ?? 0;
        const pct = Math.min(100, Math.round((total / maxTokens) * 100));
        const compPct = total > 0 ? Math.round((completed / total) * 100) : 0;

        return (
          <div key={svc.serviceId || svc.name} style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', fontSize: '0.82rem' }}>
              <span style={{ fontWeight: 600, color: '#0f172a' }}>
                {svc.name} <span style={{ color: '#64748b', fontWeight: 500 }}>({svc.prefix})</span>
              </span>
              <span style={{ fontSize: '0.76rem', color: '#475569', fontVariantNumeric: 'tabular-nums' }}>
                {completed}/{total} completed • {svc.avgServiceMinutes || svc.avgServiceMins || 10}m avg
              </span>
            </div>
            <div style={{ height: '10px', backgroundColor: '#f1f5f9', borderRadius: '999px', overflow: 'hidden', position: 'relative' }}>
              <div style={{
                width: `${Math.max(2, pct)}%`,
                height: '100%',
                backgroundColor: '#cbd5e1',
                borderRadius: '999px',
                position: 'relative',
              }}>
                <div style={{
                  width: `${compPct}%`,
                  height: '100%',
                  backgroundColor: '#0F172A',
                  borderRadius: '999px',
                }} />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function HourlyTrafficChart({ hours = [] }) {
  if (!hours || hours.length === 0) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b', fontSize: '0.85rem' }}>
        No hourly traffic recorded yet.
      </div>
    );
  }

  const maxCount = Math.max(4, ...hours.map((h) => h.count || 0));
  const peakCount = Math.max(...hours.map((h) => h.count || 0));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
      <div style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${hours.length}, minmax(20px, 1fr))`,
        gap: '0.35rem',
        alignItems: 'end',
        height: '150px',
        paddingTop: '1rem',
        borderBottom: '1px solid #e2e8f0',
      }}>
        {hours.map((slot) => {
          const hPx = Math.round(((slot.count || 0) / maxCount) * 110);
          const isPeak = peakCount > 0 && slot.count === peakCount;
          return (
            <div
              key={slot.hour}
              title={`${slot.label}: ${slot.count} tokens`}
              style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%', gap: '0.25rem' }}
            >
              <span style={{ fontSize: '0.68rem', color: isPeak ? '#0f172a' : '#64748b', fontWeight: isPeak ? 700 : 500 }}>
                {slot.count}
              </span>
              <div style={{
                width: '100%',
                maxWidth: '24px',
                height: `${Math.max(3, hPx)}px`,
                backgroundColor: isPeak ? '#2563EB' : '#94A3B8',
                borderRadius: '3px 3px 0 0',
              }} />
            </div>
          );
        })}
      </div>
      <div style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${hours.length}, minmax(20px, 1fr))`,
        gap: '0.35rem',
        textAlign: 'center',
      }}>
        {hours.map((slot) => (
          <span key={slot.hour} style={{ fontSize: '0.65rem', color: '#64748b' }}>
            {slot.label.replace(' ', '')}
          </span>
        ))}
      </div>
    </div>
  );
}
