import { randomUUID } from "node:crypto";
import { getAicamStore } from "./db";

export type ProvisionAicamWorkspaceInput = {
  /** ERP organization id — reused as AI Camera org id. */
  organizationId: string;
  organizationName: string;
  countryCode?: string;
  adminName: string;
  adminEmail: string;
  /** Already-hashed bcrypt from ERP users table (same password for AI Camera login). */
  passwordHash: string;
  branchName?: string;
  active?: boolean;
};

export type ProvisionAicamWorkspaceResult = {
  organizationId: string;
  adminEmail: string;
  createdOrg: boolean;
  createdUser: boolean;
  updatedUser: boolean;
};

/**
 * Idempotent: Super Admin unlock / business create provisions AI Camera workspace.
 * Login uses the business admin email + password (ERP credentials mirrored into aicam store).
 */
export function provisionAicamWorkspace(
  input: ProvisionAicamWorkspaceInput,
): ProvisionAicamWorkspaceResult {
  const store = getAicamStore();
  store.reload();

  const organizationId = input.organizationId.trim();
  const email = input.adminEmail.trim().toLowerCase();
  const name = input.adminName.trim() || "Admin";
  const orgName = input.organizationName.trim() || "Business";
  const countryCode = (input.countryCode ?? "PK").trim().toUpperCase() || "PK";
  const branchName = (input.branchName ?? "Main").trim() || "Main";
  const active = input.active !== false;
  const createdAt = new Date().toISOString();

  let createdOrg = false;
  let createdUser = false;
  let updatedUser = false;

  store.update((db) => {
    let org = db.organizations.find((o) => o.id === organizationId);
    if (!org) {
      org = { id: organizationId, name: orgName, countryCode, createdAt };
      db.organizations.push(org);
      createdOrg = true;
    } else {
      org.name = orgName;
      org.countryCode = countryCode;
    }

    let branch = db.branches.find((b) => b.organizationId === organizationId);
    if (!branch) {
      db.branches.push({
        id: randomUUID(),
        organizationId,
        code: "MAIN",
        name: branchName,
        createdAt,
      });
    }

    const existingSameEmail = db.users.find((u) => u.email === email);
    if (existingSameEmail) {
      // Move/sync to this ERP org if needed (Super Admin is source of truth).
      existingSameEmail.organizationId = organizationId;
      existingSameEmail.name = name;
      existingSameEmail.passwordHash = input.passwordHash;
      existingSameEmail.role = "owner";
      existingSameEmail.branchScope = "all";
      existingSameEmail.active = active;
      updatedUser = true;
    } else {
      const existingOwner = db.users.find(
        (u) => u.organizationId === organizationId && u.role === "owner",
      );
      if (existingOwner) {
        existingOwner.name = name;
        existingOwner.email = email;
        existingOwner.passwordHash = input.passwordHash;
        existingOwner.active = active;
        updatedUser = true;
      } else {
        db.users.push({
          id: randomUUID(),
          organizationId,
          name,
          email,
          passwordHash: input.passwordHash,
          role: "owner",
          branchScope: "all",
          active,
          createdAt,
        });
        createdUser = true;
      }
    }
  });

  return { organizationId, adminEmail: email, createdOrg, createdUser, updatedUser };
}

export function setAicamWorkspaceActive(organizationId: string, active: boolean): void {
  const store = getAicamStore();
  store.reload();
  store.update((db) => {
    for (const user of db.users) {
      if (user.organizationId === organizationId) {
        user.active = active;
      }
    }
  });
}
