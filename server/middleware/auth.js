import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import User from '../models/User.js';
import { normalizeRole, getRoleTier, ROLES } from '../utils/roles.js';

/**
 * Verify JWT Authentication Middleware
 */
export async function verifyToken(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        message: 'Access denied. No authentication token provided.',
      });
    }

    const token = authHeader.split(' ')[1];
    const secret = process.env.JWT_SECRET || 'queueless_secret_dev_key';

    const decoded = jwt.verify(token, secret);
    const user = await User.findById(decoded.id)
      .select('-passwordHash -resetPasswordToken -resetPasswordExpires')
      .populate('assignedOffice', 'name officeCode address city category status isActive numberOfCounters operatingHours');

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid session. User no longer exists.',
      });
    }

    if (user.accountStatus === 'INACTIVE' || user.accountStatus === 'SUSPENDED') {
      return res.status(403).json({
        success: false,
        message: 'Your account is currently inactive or suspended. Please contact your administrator.',
      });
    }

    req.user = user;
    req.userRole = normalizeRole(user.role);
    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        message: 'Authentication token has expired. Please log in again.',
      });
    }
    return res.status(401).json({
      success: false,
      message: 'Invalid or malformed authentication token.',
    });
  }
}

/**
 * Optional Authentication (for guest booking while supporting authenticated users)
 */
export async function optionalToken(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      const secret = process.env.JWT_SECRET || 'queueless_secret_dev_key';
      const decoded = jwt.verify(token, secret);
      const user = await User.findById(decoded.id).select('-passwordHash -resetPasswordToken -resetPasswordExpires');
      if (user && user.accountStatus !== 'INACTIVE' && user.accountStatus !== 'SUSPENDED') {
        req.user = user;
        req.userRole = normalizeRole(user.role);
      }
    }
  } catch {
    // Ignore error for optional authentication
  }
  next();
}

/**
 * Role-Based Access Control (RBAC) Middleware
 * Normalizes both legacy ('customer', 'staff', 'admin') and canonical
 * ('CUSTOMER', 'OFFICE_STAFF', 'OFFICE_ADMIN', 'SUPER_ADMIN') roles.
 */
export function requireRole(...allowedRoles) {
  const allowedNormalized = allowedRoles.map((r) => normalizeRole(r));
  const allowedTiers = new Set(allowedRoles.map((r) => getRoleTier(r)));
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required for this operation.',
      });
    }

    const userRole = normalizeRole(req.user.role);
    const userTier = getRoleTier(req.user.role);
    const isPermitted =
      allowedNormalized.includes(userRole) ||
      (userTier !== 'CUSTOMER' && allowedTiers.has(userTier));

    if (!isPermitted) {
      return res.status(403).json({
        success: false,
        message: `Forbidden: requires one of the following roles: [${allowedNormalized.join(', ')}]`,
      });
    }

    next();
  };
}

/**
 * Office-Specific Data Isolation Middleware
 * Ensures OFFICE_STAFF and OFFICE_ADMIN can ONLY access their assigned office.
 * SUPER_ADMIN can inspect any office via ?officeId=, :officeId, or body.officeId.
 */
export function resolveOfficeScope(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required.',
    });
  }

  const role = normalizeRole(req.user.role);
  const requestedOfficeId =
    req.params.officeId ||
    req.query.officeId ||
    req.body?.officeId ||
    req.body?.businessId ||
    null;

  if (requestedOfficeId && !mongoose.Types.ObjectId.isValid(requestedOfficeId)) {
    return res.status(400).json({
      success: false,
      message: 'Invalid officeId format.',
    });
  }

  if (role === ROLES.SUPER_ADMIN) {
    req.scopedOfficeId = requestedOfficeId ? String(requestedOfficeId) : null;
    return next();
  }

  const assignedOfficeId = req.user.assignedOffice?._id
    ? req.user.assignedOffice._id.toString()
    : req.user.assignedOffice
      ? req.user.assignedOffice.toString()
      : null;

  if (!assignedOfficeId) {
    return res.status(403).json({
      success: false,
      message: 'No office is assigned to your account. Contact a Super Admin.',
    });
  }

  if (requestedOfficeId && String(requestedOfficeId) !== assignedOfficeId) {
    return res.status(403).json({
      success: false,
      message: 'Access denied: you are not authorized to access data from another office.',
    });
  }

  req.scopedOfficeId = assignedOfficeId;
  next();
}
