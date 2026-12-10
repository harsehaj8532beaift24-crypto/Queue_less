/**
 * Canonical Role Definitions & Normalization Helpers
 * Supports Customer, Hospital Staff/Admin, Office Staff/Admin, and Super Admin.
 */

export const ROLES = {
  CUSTOMER: 'CUSTOMER',
  OFFICE_STAFF: 'OFFICE_STAFF',
  HOSPITAL_STAFF: 'HOSPITAL_STAFF',
  OFFICE_ADMIN: 'OFFICE_ADMIN',
  HOSPITAL_ADMIN: 'HOSPITAL_ADMIN',
  SUPER_ADMIN: 'SUPER_ADMIN',
};

const ROLE_ALIAS_MAP = {
  customer: ROLES.CUSTOMER,
  CUSTOMER: ROLES.CUSTOMER,
  staff: ROLES.OFFICE_STAFF,
  OFFICE_STAFF: ROLES.OFFICE_STAFF,
  HOSPITAL_STAFF: ROLES.HOSPITAL_STAFF,
  admin: ROLES.OFFICE_ADMIN,
  OFFICE_ADMIN: ROLES.OFFICE_ADMIN,
  HOSPITAL_ADMIN: ROLES.HOSPITAL_ADMIN,
  super_admin: ROLES.SUPER_ADMIN,
  SUPER_ADMIN: ROLES.SUPER_ADMIN,
};

/**
 * Permission tiers:
 * - STAFF tier: OFFICE_STAFF, HOSPITAL_STAFF
 * - ADMIN tier: OFFICE_ADMIN, HOSPITAL_ADMIN
 * - SUPER tier: SUPER_ADMIN
 */
export function normalizeRole(role) {
  if (!role) return ROLES.CUSTOMER;
  return ROLE_ALIAS_MAP[String(role).trim()] || ROLES.CUSTOMER;
}

export function getRoleTier(role) {
  const canonical = normalizeRole(role);
  if (canonical === ROLES.SUPER_ADMIN) return 'SUPER_ADMIN';
  if (canonical === ROLES.OFFICE_ADMIN || canonical === ROLES.HOSPITAL_ADMIN) return 'ADMIN';
  if (canonical === ROLES.OFFICE_STAFF || canonical === ROLES.HOSPITAL_STAFF) return 'STAFF';
  return 'CUSTOMER';
}

export function isStaffTier(role) {
  return getRoleTier(role) === 'STAFF';
}

export function isAdminTier(role) {
  const tier = getRoleTier(role);
  return tier === 'ADMIN' || tier === 'SUPER_ADMIN';
}

export function isOfficeRole(role) {
  const tier = getRoleTier(role);
  return tier === 'STAFF' || tier === 'ADMIN' || tier === 'SUPER_ADMIN';
}

export function isAdminRole(role) {
  return isAdminTier(role);
}
