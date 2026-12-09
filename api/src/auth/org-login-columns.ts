import { organizationMemberships, organizations, users } from "@platform/database-pg";

/**
 * Stable column sets for auth login / refresh / PIN.
 * Never select the full `organizations` or `organization_memberships` table objects —
 * new Drizzle columns can exist in code before Railway ensure-schema adds them, which
 * used to break login with "Database is still setting up".
 */
export const orgLoginColumns = {
  id: organizations.id,
  name: organizations.name,
  status: organizations.status,
  systemType: organizations.systemType,
  licenceKey: organizations.licenceKey,
  licenceExpiresAt: organizations.licenceExpiresAt,
  enabledModules: organizations.enabledModules,
} as const;

export const membershipLoginColumns = {
  organizationId: organizationMemberships.organizationId,
  userId: organizationMemberships.userId,
  role: organizationMemberships.role,
  permissions: organizationMemberships.permissions,
  branchScope: organizationMemberships.branchScope,
  active: organizationMemberships.active,
  navAllowlist: organizationMemberships.navAllowlist,
  staffPinHash: organizationMemberships.staffPinHash,
} as const;

/** Base user columns for password login — never include MFA fields here (schema lag). */
export const userLoginColumns = {
  id: users.id,
  email: users.email,
  passwordHash: users.passwordHash,
  status: users.status,
  platformRole: users.platformRole,
} as const;
