import AuditLog from '../models/AuditLog.js';
import { normalizeRole } from '../utils/roles.js';

/**
 * Writes an audit trail entry without blocking main workflow on logging failure.
 */
export async function recordAuditLog({
  actor = null,
  officeId = null,
  action,
  entityType,
  entityId = '',
  summary,
  details = {},
}) {
  try {
    await AuditLog.create({
      actor: actor?._id || actor || null,
      actorName: actor?.name || 'System',
      actorRole: actor?.role ? normalizeRole(actor.role) : 'SYSTEM',
      office: officeId || actor?.assignedOffice?._id || actor?.assignedOffice || null,
      action,
      entityType,
      entityId: entityId ? String(entityId) : '',
      summary,
      details,
    });
  } catch (err) {
    console.warn('[AuditLog] Failed to record audit entry:', err.message);
  }
}
