import React from 'react';

const STATUS_STYLE = {
  waiting: { label: 'WAITING', cls: 'badge-amber' },
  calling: { label: 'CALLED', cls: 'badge-blue' },
  called: { label: 'CALLED', cls: 'badge-blue' },
  serving: { label: 'SERVING', cls: 'badge-emerald' },
  completed: { label: 'COMPLETED', cls: 'badge-indigo' },
  skipped: { label: 'SKIPPED', cls: 'badge-rose' },
  cancelled: { label: 'CANCELLED', cls: 'badge-rose' },
  ACTIVE: { label: 'ACTIVE', cls: 'badge-emerald' },
  INACTIVE: { label: 'INACTIVE', cls: 'badge-rose' },
  MAINTENANCE: { label: 'MAINTENANCE', cls: 'badge-amber' },
  OPEN: { label: 'OPEN', cls: 'badge-emerald' },
  PAUSED: { label: 'PAUSED', cls: 'badge-amber' },
  CLOSED: { label: 'CLOSED', cls: 'badge-rose' },
  ON_BREAK: { label: 'ON BREAK', cls: 'badge-amber' },
  OFFLINE: { label: 'OFFLINE', cls: 'badge-indigo' },
  AVAILABLE: { label: 'AVAILABLE', cls: 'badge-emerald' },
  UNAVAILABLE: { label: 'UNAVAILABLE', cls: 'badge-rose' },
};

export function StatusBadge({ status }) {
  const raw = status || 'waiting';
  const entry =
    STATUS_STYLE[raw] ||
    STATUS_STYLE[String(raw).toLowerCase()] ||
    STATUS_STYLE[String(raw).toUpperCase()] ||
    { label: String(raw).toUpperCase(), cls: 'badge-indigo' };

  return (
    <span className={`badge ${entry.cls}`} style={{ fontWeight: 600, letterSpacing: '0.03em' }}>
      {entry.label}
    </span>
  );
}
