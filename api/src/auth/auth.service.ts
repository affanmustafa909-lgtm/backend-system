import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  OnModuleInit,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import {
  moduleVersions,
  modules,
  organizationMemberships,
  organizations,
  popsBranches,
  popsRiders,
  refreshTokens,
  users,
  type PlatformPgDb,
} from "@platform/database-pg";
import * as bcrypt from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";
import {
  applyOrgModuleCeiling,
  navAllowlistForPopsRole,
  permissionsForPlatformRole,
  permissionsForPopsRole,
  systemTypeSchema,
  type PlatformRole,
  type SystemType,
} from "@platform/contracts";
import { DRIZZLE } from "../drizzle/drizzle.tokens";
import { SecurityService } from "../security/security.service";
import { PLATFORM_SENTINEL_ORG_ID, type AccessJwtPayload } from "./jwt.types";
import { membershipLoginColumns, orgLoginColumns, userLoginColumns } from "./org-login-columns";
import {
  buildOtpAuthUrl,
  decryptSecret,
  encryptSecret,
  generateTotpSecret,
  verifyTotpCode,
} from "./totp";

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: PlatformPgDb,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly security: SecurityService,
  ) {}

  onModuleInit(): void {
    // Nest runs this before listen() — never await DB seed or Railway /health fails.
    void this.seedIfEmpty().catch((err) => {
      this.logger.warn(`Auth seed skipped: ${err instanceof Error ? err.message : err}`);
    });
  }

  async seedIfEmpty(): Promise<void> {
    const password = this.config.get<string>("SEED_USER_PASSWORD") ?? "Owner@12345";
    const passwordHash = await bcrypt.hash(password, 12);
    // Keep aligned with railway.env.example + launcher DEMO_SUPER_ADMIN_PASSWORD.
    const superPassword =
      this.config.get<string>("SEED_SUPER_ADMIN_PASSWORD") ?? "SuperAdmin@123";
    const superPasswordHash = await bcrypt.hash(superPassword, 12);
    const adminPerms = permissionsForPopsRole("admin");

    const primarySuper =
      this.config.get<string>("SEED_SUPER_ADMIN_EMAIL") ?? "superadmin@pops.platform";
    const secondarySuper =
      this.config.get<string>("SEED_SUPER_ADMIN_EMAIL_2") ?? "owner@pops.platform";

    const superAdmins = [
      { email: primarySuper, name: "Platform Super Admin" },
      { email: secondarySuper, name: "Platform Owner" },
      // Legacy alias kept so older clients / docs keep working.
      { email: "superadmin@platform.local", name: "Super Admin (legacy)" },
    ];

    for (const sa of superAdmins) {
      const email = sa.email.trim().toLowerCase();
      const existing = await this.db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email))
        .limit(1);
      if (existing.length === 0) {
        await this.db.insert(users).values({
          email,
          name: sa.name,
          passwordHash: superPasswordHash,
          lastSetPassword: superPassword,
          platformRole: "super_admin",
          status: "active",
        });
      } else {
        // Re-sync demo super-admin passwords so autofill credentials stay valid.
        await this.db
          .update(users)
          .set({
            platformRole: "super_admin",
            status: "active",
            name: sa.name,
            passwordHash: superPasswordHash,
            lastSetPassword: superPassword,
          })
          .where(eq(users.email, email));
      }
    }

    const systemBusinesses: Array<{
      systemType: SystemType;
      name: string;
      adminEmail: string;
      adminName: string;
      branchCode: string;
      branchName: string;
      city: string;
    }> = [
      {
        systemType: "restaurant",
        name: "POPS Demo Restaurant",
        adminEmail: this.config.get<string>("SEED_USER_EMAIL") ?? "admin.restaurant@pops.demo",
        adminName: "Restaurant Owner",
        branchCode: "REST-HQ",
        branchName: "Restaurant HQ",
        city: "Islamabad",
      },
      {
        systemType: "ice_cream",
        name: "POPS Demo Ice Cream",
        adminEmail: "admin.icecream@pops.demo",
        adminName: "Ice Cream Owner",
        branchCode: "SCOOP-HQ",
        branchName: "Ice Cream Bar",
        city: "Islamabad",
      },
      {
        systemType: "pharmacy",
        name: "POPS Demo Pharmacy",
        adminEmail: "admin.pharmacy@pops.demo",
        adminName: "Pharmacy Owner",
        branchCode: "PHAR-HQ",
        branchName: "Pharmacy HQ",
        city: "Lahore",
      },
      {
        systemType: "distribution",
        name: "POPS Demo Medical Distribution",
        adminEmail: "admin.distribution@pops.demo",
        adminName: "Distribution Owner",
        branchCode: "DIST-HQ",
        branchName: "Distribution HQ",
        city: "Lahore",
      },
      {
        systemType: "general_store",
        name: "POPS Demo General Store",
        adminEmail: "admin.store@pops.demo",
        adminName: "Store Owner",
        branchCode: "STORE-HQ",
        branchName: "Store HQ",
        city: "Karachi",
      },
      {
        systemType: "grocery",
        name: "POPS Demo Grocery",
        adminEmail: "admin.grocery@pops.demo",
        adminName: "Grocery Owner",
        branchCode: "GROC-HQ",
        branchName: "Grocery HQ",
        city: "Islamabad",
      },
      {
        systemType: "retail",
        name: "POPS Demo Retail",
        adminEmail: "admin.retail@pops.demo",
        adminName: "Retail Owner",
        branchCode: "RETL-HQ",
        branchName: "Retail HQ",
        city: "Multan",
      },
      {
        systemType: "education",
        name: "EducationFlow Demo",
        adminEmail: "admin.education@pops.demo",
        adminName: "Education Admin",
        branchCode: "EDU-HQ",
        branchName: "Main Campus",
        city: "Islamabad",
      },
      {
        systemType: "mobizone",
        name: "POPS Demo MobiZone",
        adminEmail: "admin.mobizone@pops.demo",
        adminName: "MobiZone Owner",
        branchCode: "MOBI-HQ",
        branchName: "MobiZone HQ",
        city: "Islamabad",
      },
      {
        systemType: "embroidery",
        name: "Embroidery Factory Demo",
        adminEmail: "admin.embroidery@factory.demo",
        adminName: "Embroidery Admin",
        branchCode: "EMB-HQ",
        branchName: "Factory Floor",
        city: "Faisalabad",
      },
      {
        systemType: "taqreeb",
        name: "Taqreeb Demo Hall",
        adminEmail: "admin.taqreeb@hall.demo",
        adminName: "Taqreeb Admin",
        branchCode: "TQ-HQ",
        branchName: "Main Hall",
        city: "Lahore",
      },
    ];

    for (const biz of systemBusinesses) {
      await this.ensureDemoBusiness({
        ...biz,
        passwordHash,
        plainPassword: password,
        adminPerms,
        alsoBindEmails:
          biz.systemType === "restaurant"
            ? ["admin@platform.local", "restaurant@pops.demo"]
            : undefined,
      });
    }

    await this.ensureEducationDemoStaff().catch((err) => {
      this.logger.warn(
        `Education demo staff seed skipped: ${err instanceof Error ? err.message : err}`,
      );
    });

    const existingModule = await this.db.select({ id: modules.id }).from(modules).where(eq(modules.slug, "sample")).limit(1);
    if (existingModule.length === 0) {
      await this.db.insert(modules).values({
        slug: "sample",
        displayName: "Sample Module",
        description: "Reference microfrontend remote for the launcher host.",
        publisher: "platform",
      });

      const mod = await this.db.select().from(modules).where(eq(modules.slug, "sample")).limit(1);
      const moduleRow = mod[0];
      if (!moduleRow) throw new Error("Failed to seed module");

      await this.db.insert(moduleVersions).values({
        moduleId: moduleRow.id,
        semver: "0.1.0",
        artifactUrl: "http://127.0.0.1:5001/assets/remoteEntry.js",
        digestSha256: "0".repeat(64),
      });
    }
  }

  private async ensureDemoBusiness(input: {
    systemType: SystemType;
    name: string;
    adminEmail: string;
    adminName: string;
    branchCode: string;
    branchName: string;
    city: string;
    passwordHash: string;
    /** Plaintext used only for lastSetPassword + demo autofill alignment. */
    plainPassword: string;
    adminPerms: string[];
    alsoBindEmails?: string[];
  }): Promise<void> {
    const adminEmail = input.adminEmail.trim().toLowerCase();
    // Dedicated demo org only — never pick the first active business of this type
    // (that overwrote Super Admin–created clients with name/plan "demo").
    const demoLicenceKey = `LIC-DEMO-${input.systemType.toUpperCase()}`;
    let orgId: string | undefined;

    const byKey = await this.db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.licenceKey, demoLicenceKey))
      .limit(1);
    orgId = byKey[0]?.id;

    if (!orgId) {
      const [org] = await this.db
        .insert(organizations)
        .values({
          name: input.name,
          systemType: input.systemType,
          status: "active",
          licencePlan: "demo",
          licenceKey: demoLicenceKey,
        })
        .returning({ id: organizations.id });
      orgId = org?.id;
    } else {
      // Respect Super Admin soft-delete — never resurrect LIC-DEMO-* orgs on API boot.
      const existing = await this.db
        .select({ id: organizations.id, status: organizations.status })
        .from(organizations)
        .where(eq(organizations.id, orgId))
        .limit(1);
      if (existing[0]?.status === "deleted") {
        return;
      }
      await this.db
        .update(organizations)
        .set({
          name: input.name,
          licencePlan: "demo",
          updatedAt: new Date(),
        })
        .where(eq(organizations.id, orgId));
    }

    if (!orgId) throw new Error(`Failed to seed organization for ${input.systemType}`);

    const ensureOwner = async (email: string, name: string) => {
      const existing = await this.db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
      let userId = existing[0]?.id;
      if (!userId) {
        const [created] = await this.db
          .insert(users)
          .values({
            email,
            name,
            passwordHash: input.passwordHash,
            lastSetPassword: input.plainPassword,
            status: "active",
          })
          .returning({ id: users.id });
        userId = created?.id;
      } else {
        // Re-sync demo owner passwords so LoginPage autofill stays correct.
        await this.db
          .update(users)
          .set({
            name,
            status: "active",
            passwordHash: input.passwordHash,
            lastSetPassword: input.plainPassword,
          })
          .where(eq(users.id, userId));
      }
      if (!userId) throw new Error(`Failed to seed owner ${email}`);

      const mem = await this.db
        .select({ userId: organizationMemberships.userId })
        .from(organizationMemberships)
        .where(
          and(
            eq(organizationMemberships.organizationId, orgId!),
            eq(organizationMemberships.userId, userId),
          ),
        )
        .limit(1);
      if (mem.length === 0) {
        await this.db.insert(organizationMemberships).values({
          organizationId: orgId!,
          userId,
          role: "owner",
          permissions: input.adminPerms,
          branchScope: "all",
          pinRequired: false,
          active: true,
          lastActivityAt: new Date(),
        });
      } else {
        await this.db
          .update(organizationMemberships)
          .set({
            role: "owner",
            permissions: input.adminPerms,
            branchScope: "all",
            active: true,
          })
          .where(
            and(
              eq(organizationMemberships.organizationId, orgId!),
              eq(organizationMemberships.userId, userId),
            ),
          );
      }

      await this.db.update(organizations).set({ createdBy: userId }).where(eq(organizations.id, orgId!));
      return userId;
    };

    await ensureOwner(adminEmail, input.adminName);
    for (const extra of input.alsoBindEmails ?? []) {
      const email = extra.trim().toLowerCase();
      if (email && email !== adminEmail) {
        await ensureOwner(email, "Restaurant Admin");
      }
    }

    const branch = await this.db
      .select({ id: popsBranches.id })
      .from(popsBranches)
      .where(and(eq(popsBranches.organizationId, orgId), eq(popsBranches.code, input.branchCode)))
      .limit(1);
    if (branch.length === 0) {
      await this.db.insert(popsBranches).values({
        organizationId: orgId,
        code: input.branchCode,
        name: input.branchName,
        city: input.city,
      });
    }
  }

  /** Demo role logins for EducationFlow E2E / QA (Staff@12345). */
  private async ensureEducationDemoStaff(): Promise<void> {
    const org = await this.db
      .select({ id: organizations.id, status: organizations.status })
      .from(organizations)
      .where(eq(organizations.licenceKey, "LIC-DEMO-EDUCATION"))
      .limit(1);
    const orgId = org[0]?.id;
    if (!orgId || org[0]?.status === "deleted") return;

    const staffPassword =
      this.config.get<string>("SEED_STAFF_PASSWORD") ?? "Staff@12345";
    const staffHash = await bcrypt.hash(staffPassword, 12);

    const roleUsers: Array<{
      email: string;
      name: string;
      role: string;
      perms: string[];
    }> = [
      {
        email: "principal.education@pops.demo",
        name: "Principal",
        role: "manager",
        perms: ["pops.read", "pops.inventory.manage", "pops.users.manage", "pops.hr.manage"],
      },
      {
        email: "teacher.education@pops.demo",
        name: "Teacher Demo",
        role: "teacher",
        perms: ["pops.read", "pops.inventory.manage"],
      },
      {
        email: "accountant.education@pops.demo",
        name: "Accountant Demo",
        role: "accountant",
        perms: ["pops.read", "pops.accounting.manage", "finance.view", "finance.post"],
      },
      {
        email: "hr.education@pops.demo",
        name: "HR Demo",
        role: "hr",
        perms: ["pops.read", "pops.hr.manage"],
      },
      {
        email: "reception.education@pops.demo",
        name: "Receptionist",
        role: "cashier",
        perms: ["pops.read"],
      },
      {
        email: "student.education@pops.demo",
        name: "Student Demo",
        role: "student",
        perms: ["pops.read"],
      },
      {
        email: "parent.education@pops.demo",
        name: "Parent Demo",
        role: "parent",
        perms: ["pops.read"],
      },
    ];

    for (const u of roleUsers) {
      const email = u.email.trim().toLowerCase();
      const existing = await this.db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email))
        .limit(1);
      let userId = existing[0]?.id;
      if (!userId) {
        const [created] = await this.db
          .insert(users)
          .values({
            email,
            name: u.name,
            passwordHash: staffHash,
            lastSetPassword: staffPassword,
            status: "active",
          })
          .returning({ id: users.id });
        userId = created?.id;
      } else {
        await this.db
          .update(users)
          .set({
            name: u.name,
            passwordHash: staffHash,
            lastSetPassword: staffPassword,
            status: "active",
          })
          .where(eq(users.id, userId));
      }
      if (!userId) continue;

      const nav = navAllowlistForPopsRole(u.role);
      const mem = await this.db
        .select({ userId: organizationMemberships.userId })
        .from(organizationMemberships)
        .where(
          and(
            eq(organizationMemberships.organizationId, orgId),
            eq(organizationMemberships.userId, userId),
          ),
        )
        .limit(1);
      if (mem.length === 0) {
        await this.db.insert(organizationMemberships).values({
          organizationId: orgId,
          userId,
          role: u.role,
          permissions: u.perms.length ? u.perms : permissionsForPopsRole(u.role),
          branchScope: "all",
          pinRequired: false,
          active: true,
          navAllowlist: nav,
          lastActivityAt: new Date(),
        });
      } else {
        await this.db
          .update(organizationMemberships)
          .set({
            role: u.role,
            permissions: u.perms.length ? u.perms : permissionsForPopsRole(u.role),
            branchScope: "all",
            active: true,
            navAllowlist: nav,
          })
          .where(
            and(
              eq(organizationMemberships.organizationId, orgId),
              eq(organizationMemberships.userId, userId),
            ),
          );
      }
    }
  }

  async login(email: string, password: string) {
    const normalizedEmail = email.trim().toLowerCase();
    try {
      return await this.loginInner(normalizedEmail, password);
    } catch (err) {
      if (err instanceof UnauthorizedException || err instanceof InternalServerErrorException) {
        throw err;
      }
      const msg = err instanceof Error ? err.message : String(err);
      if (/does not exist|relation/i.test(msg)) {
        throw new InternalServerErrorException(
          "Database is still setting up. Wait a minute and try again.",
        );
      }
      throw err;
    }
  }

  /** Optional MFA fields — never fail password login if columns are not migrated yet. */
  private async loadUserTotpState(
    userId: string,
  ): Promise<{ totpSecretEnc: string | null; totpEnabledAt: Date | null } | null> {
    try {
      const rows = await this.db
        .select({
          totpSecretEnc: users.totpSecretEnc,
          totpEnabledAt: users.totpEnabledAt,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      return rows[0] ?? null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/totp_|does not exist|column/i.test(msg)) {
        this.logger.warn(`TOTP columns missing — MFA skipped until schema ensure: ${msg}`);
        return null;
      }
      throw err;
    }
  }

  private async loginInner(normalizedEmail: string, password: string) {
    const row = await this.db
      .select(userLoginColumns)
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);
    // Case-insensitive fallback for older rows stored with mixed case.
    const user =
      row[0] ??
      (
        await this.db
          .select(userLoginColumns)
          .from(users)
          .where(sql`lower(${users.email}) = ${normalizedEmail}`)
          .limit(1)
      )[0];
    if (!user) {
      await this.security.logEvent({
        eventType: "login_failed",
        userEmail: normalizedEmail,
        action: "Login failed",
        detail: "Unknown email",
      });
      throw new UnauthorizedException("Invalid credentials");
    }

    if (
      user.status === "inactive" ||
      user.status === "suspended" ||
      user.status === "deleted" ||
      user.email.toLowerCase().endsWith("@deleted.local")
    ) {
      throw new UnauthorizedException("Account deactivated. Contact an administrator.");
    }

    const ok = await bcrypt.compare(password, user.passwordHash).catch((err: unknown) => {
      console.error(
        "[auth] bcrypt.compare failed:",
        err instanceof Error ? err.message : String(err),
      );
      return false;
    });
    if (!ok) {
      const membership = await this.loadMembershipLite(user.id);

      await this.security.logEvent({
        organizationId: membership?.organizationId ?? null,
        eventType: "login_failed",
        userEmail: normalizedEmail,
        userId: user.id,
        action: "Login failed",
        detail: "Invalid password",
      });
      throw new UnauthorizedException("Invalid credentials");
    }

    // Platform Super Admin — no org membership required.
    if (user.platformRole === "super_admin") {
      const totp = await this.loadUserTotpState(user.id);
      if (totp?.totpEnabledAt && totp.totpSecretEnc) {
        const mfaToken = await this.jwt.signAsync(
          { sub: user.id, purpose: "mfa_pending", email: user.email },
          { expiresIn: "5m" },
        );
        await this.security.logEvent({
          eventType: "login_success",
          userEmail: normalizedEmail,
          userId: user.id,
          action: "MFA challenge",
          detail: "Super Admin password OK — authenticator code required",
        });
        return { mfaRequired: true as const, mfaToken };
      }

      return this.issueSuperAdminTokens(user.id, normalizedEmail);
    }

    // Explicit columns only — never table-star selects (schema lag must not break login).
    const membership = await this.db
      .select({
        membership: membershipLoginColumns,
        org: orgLoginColumns,
      })
      .from(organizationMemberships)
      .innerJoin(organizations, eq(organizations.id, organizationMemberships.organizationId))
      .where(eq(organizationMemberships.userId, user.id))
      .limit(1);

    const row0 = membership[0];
    if (!row0) throw new UnauthorizedException("No organization membership");

    const m = row0.membership;
    let org = row0.org;

    if (org.status === "deleted" || org.status === "suspended" || org.status === "inactive") {
      // Soft-deleted businesses stay deleted (Super Admin Delete). Only reactivate
      // suspended/inactive seed demos on login — never status "deleted".
      const isSeedDemoOrg =
        typeof org.licenceKey === "string" && org.licenceKey.toUpperCase().startsWith("LIC-DEMO-");
      const isDemoEmail =
        normalizedEmail.endsWith("@pops.demo") ||
        normalizedEmail ===
          (this.config.get<string>("SEED_USER_EMAIL") ?? "admin.restaurant@pops.demo").toLowerCase();
      if (org.status !== "deleted" && isSeedDemoOrg && isDemoEmail) {
        const [restored] = await this.db
          .update(organizations)
          .set({ status: "active", updatedAt: new Date() })
          .where(eq(organizations.id, org.id))
          .returning(orgLoginColumns);
        if (restored) org = restored;
      }
    }

    if (org.status === "deleted" || org.status === "suspended" || org.status === "inactive") {
      throw new UnauthorizedException(
        `This business is ${org.status}. Contact the platform administrator.`,
      );
    }

    if (org.licenceExpiresAt && org.licenceExpiresAt.getTime() < Date.now()) {
      throw new UnauthorizedException(
        "Software licence expired. Contact the platform administrator to renew (5-day or monthly).",
      );
    }

    if (m.active === false) {
      await this.security.logEvent({
        organizationId: m.organizationId,
        eventType: "login_failed",
        userEmail: normalizedEmail,
        userId: user.id,
        action: "Login failed",
        detail: "Account deactivated",
      });
      throw new UnauthorizedException("Account deactivated. Contact an administrator.");
    }

    const systemType = parseSystemType(org.systemType);

    await this.touchLastActivity(m.organizationId, user.id);

    await this.security.logEvent({
      organizationId: m.organizationId,
      eventType: "login_success",
      userEmail: normalizedEmail,
      userId: user.id,
      action: "Login success",
      detail: `Session started (${systemType})`,
    });

    try {
      return await this.issueTokens({
        userId: user.id,
        organizationId: m.organizationId,
        permissions: applyOrgModuleCeiling(
          normalizePermissions(m.permissions, m.role),
          org.enabledModules,
        ),
        role: m.role,
        branchScope: m.branchScope ?? "all",
        platformRole: null,
        systemType,
        navAllowlist: Array.isArray(m.navAllowlist) ? m.navAllowlist : null,
      });
    } catch (err) {
      console.error("[auth] issueTokens failed:", err instanceof Error ? err.message : String(err));
      if (err instanceof UnauthorizedException || err instanceof InternalServerErrorException) throw err;
      throw new InternalServerErrorException(
        "Login succeeded but session could not be created. Check JWT_ACCESS_SECRET and DB schema (drizzle push).",
      );
    }
  }

  async pinLogin(branchCode: string, pin: string) {
    const code = branchCode.trim().toUpperCase();
    const branchRows = await this.db
      .select({ organizationId: popsBranches.organizationId })
      .from(popsBranches)
      .where(eq(popsBranches.code, code))
      .limit(1);
    const branch = branchRows[0];
    if (!branch) throw new UnauthorizedException("Branch not found");

    const orgRows = await this.db
      .select(orgLoginColumns)
      .from(organizations)
      .where(eq(organizations.id, branch.organizationId))
      .limit(1);
    const org = orgRows[0];
    if (!org || org.status !== "active") {
      throw new UnauthorizedException("This business is not active.");
    }
    if (org.licenceExpiresAt && org.licenceExpiresAt.getTime() < Date.now()) {
      throw new UnauthorizedException(
        "Software licence expired. Contact the platform administrator to renew.",
      );
    }
    const systemType = parseSystemType(org.systemType);

    const memberships = await this.db
      .select({
        userId: organizationMemberships.userId,
        organizationId: organizationMemberships.organizationId,
        permissions: organizationMemberships.permissions,
        role: organizationMemberships.role,
        branchScope: organizationMemberships.branchScope,
        staffPinHash: organizationMemberships.staffPinHash,
        active: organizationMemberships.active,
        navAllowlist: organizationMemberships.navAllowlist,
        email: users.email,
        userStatus: users.status,
      })
      .from(organizationMemberships)
      .innerJoin(users, eq(users.id, organizationMemberships.userId))
      .where(
        and(
          eq(organizationMemberships.organizationId, branch.organizationId),
          isNotNull(organizationMemberships.staffPinHash),
        ),
      );

    const eligible = memberships.filter(
      (row) =>
        row.active !== false &&
        row.userStatus === "active" &&
        row.staffPinHash &&
        (row.branchScope === "all" || row.branchScope.toUpperCase() === code),
    );

    for (const row of eligible) {
      if (!row.staffPinHash) continue;
      const ok = await bcrypt.compare(pin, row.staffPinHash);
      if (!ok) continue;

      await this.touchLastActivity(row.organizationId, row.userId);

      await this.security.logEvent({
        organizationId: row.organizationId,
        eventType: "login_success",
        userEmail: row.email,
        userId: row.userId,
        action: "PIN login success",
        detail: `Branch ${code}`,
      });

      return this.issueTokens({
        userId: row.userId,
        organizationId: row.organizationId,
        permissions: applyOrgModuleCeiling(
          normalizePermissions(row.permissions, row.role),
          org.enabledModules,
        ),
        role: row.role,
        branchScope: row.branchScope ?? "all",
        platformRole: null,
        systemType,
        navAllowlist: Array.isArray(row.navAllowlist) ? row.navAllowlist : null,
      });
    }

    await this.security.logEvent({
      organizationId: branch.organizationId,
      eventType: "login_failed",
      userEmail: `pin@${code.toLowerCase()}`,
      action: "PIN login failed",
      detail: `Branch ${code}`,
    });
    throw new UnauthorizedException("Invalid PIN for this branch");
  }

  async refresh(refreshToken: string) {
    const tokenHash = sha256Hex(refreshToken);
    const row = await this.db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, tokenHash))
      .limit(1);

    const rt = row[0];
    if (!rt) throw new UnauthorizedException("Invalid refresh token");
    if (rt.expiresAt.getTime() < Date.now()) throw new UnauthorizedException("Refresh expired");

    const userRows = await this.db.select().from(users).where(eq(users.id, rt.userId)).limit(1);
    const user = userRows[0];
    if (!user || user.status !== "active") {
      throw new UnauthorizedException("Account deactivated. Contact an administrator.");
    }

    await this.db.delete(refreshTokens).where(eq(refreshTokens.id, rt.id));

    if (user.platformRole === "super_admin") {
      return this.issueTokens({
        userId: user.id,
        organizationId: PLATFORM_SENTINEL_ORG_ID,
        permissions: permissionsForPlatformRole("super_admin"),
        role: "super_admin",
        branchScope: "all",
        platformRole: "super_admin",
        systemType: null,
        navAllowlist: null,
      });
    }

    const membership = await this.db
      .select({
        membership: membershipLoginColumns,
        org: orgLoginColumns,
      })
      .from(organizationMemberships)
      .innerJoin(organizations, eq(organizations.id, organizationMemberships.organizationId))
      .where(eq(organizationMemberships.userId, rt.userId))
      .limit(1);

    const row0 = membership[0];
    if (!row0) throw new UnauthorizedException("No organization membership");
    const m = row0.membership;
    if (m.active === false) throw new UnauthorizedException("Account deactivated. Contact an administrator.");
    if (row0.org.status !== "active") {
      throw new UnauthorizedException(`This business is ${row0.org.status}.`);
    }
    if (row0.org.licenceExpiresAt && row0.org.licenceExpiresAt.getTime() < Date.now()) {
      throw new UnauthorizedException("Software licence expired. Contact the platform administrator to renew.");
    }

    return this.issueTokens({
      userId: rt.userId,
      organizationId: m.organizationId,
      permissions: applyOrgModuleCeiling(
        normalizePermissions(m.permissions, m.role),
        row0.org.enabledModules,
      ),
      role: m.role,
      branchScope: m.branchScope ?? "all",
      platformRole: null,
      systemType: parseSystemType(row0.org.systemType),
      navAllowlist: Array.isArray(m.navAllowlist) ? m.navAllowlist : null,
    });
  }

  /** Minimal membership lookup (never selects optional columns). */
  private async loadMembershipLite(
    userId: string,
  ): Promise<{ organizationId: string } | undefined> {
    const rows = await this.db
      .select({ organizationId: organizationMemberships.organizationId })
      .from(organizationMemberships)
      .where(eq(organizationMemberships.userId, userId))
      .limit(1);
    return rows[0];
  }

  private async touchLastActivity(organizationId: string, userId: string): Promise<void> {
    try {
      await this.db
        .update(organizationMemberships)
        .set({ lastActivityAt: new Date() })
        .where(
          and(
            eq(organizationMemberships.organizationId, organizationId),
            eq(organizationMemberships.userId, userId),
          ),
        );
    } catch (err) {
      console.warn(
        "[auth] lastActivityAt update skipped:",
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  private async issueTokens(opts: {
    userId: string;
    organizationId: string;
    permissions: string[];
    role: string;
    branchScope: string;
    platformRole: PlatformRole | null;
    systemType: SystemType | null;
    navAllowlist: string[] | null;
  }) {
    let riderId: string | undefined;
    if (opts.role === "rider" && opts.organizationId !== PLATFORM_SENTINEL_ORG_ID) {
      const riders = await this.db
        .select({ id: popsRiders.id })
        .from(popsRiders)
        .where(eq(popsRiders.userId, opts.userId))
        .limit(1);
      riderId = riders[0]?.id;
    }

    const accessPayload: AccessJwtPayload = {
      sub: opts.userId,
      organizationId: opts.organizationId,
      permissions: opts.permissions,
      role: opts.role,
      branchScope: opts.branchScope,
      platformRole: opts.platformRole,
      systemType: opts.systemType,
      navAllowlist: opts.navAllowlist,
      ...(riderId ? { riderId } : {}),
    };

    const accessTtl = this.config.get<string>("JWT_ACCESS_TTL") ?? "15m";
    const refreshTtlDays = Number(this.config.get<string>("JWT_REFRESH_TTL_DAYS") ?? "30");
    const accessExpiresIn = parseExpiresInSeconds(accessTtl);

    let accessToken: string;
    try {
      accessToken = await this.jwt.signAsync(accessPayload, {
        expiresIn: accessExpiresIn,
      });
    } catch (err) {
      console.error(
        "[auth] JWT sign failed:",
        err instanceof Error ? err.message : String(err),
      );
      throw new InternalServerErrorException(
        "Auth token signing failed. Set JWT_ACCESS_SECRET (min 32 chars) on Railway.",
      );
    }

    const refreshToken = randomBytes(48).toString("base64url");
    const refreshHash = sha256Hex(refreshToken);
    const expiresAt = new Date(Date.now() + refreshTtlDays * 86_400_000);

    try {
      await this.db.insert(refreshTokens).values({
        userId: opts.userId,
        tokenHash: refreshHash,
        expiresAt,
      });
    } catch (err) {
      console.warn(
        "[auth] refresh token persist skipped:",
        err instanceof Error ? err.message : String(err),
      );
    }

    return {
      accessToken,
      refreshToken,
      expiresIn: accessExpiresIn,
    };
  }

  private mfaPassphrase(): string {
    return (
      this.config.get<string>("MFA_ENCRYPTION_KEY")?.trim() ||
      this.config.get<string>("JWT_ACCESS_SECRET")?.trim() ||
      "railway-boot-placeholder-min-32-chars!!"
    );
  }

  private async issueSuperAdminTokens(userId: string, email: string) {
    await this.security.logEvent({
      eventType: "login_success",
      userEmail: email,
      userId,
      action: "Login success",
      detail: "Super Admin session started",
    });
    try {
      return await this.issueTokens({
        userId,
        organizationId: PLATFORM_SENTINEL_ORG_ID,
        permissions: permissionsForPlatformRole("super_admin"),
        role: "super_admin",
        branchScope: "all",
        platformRole: "super_admin",
        systemType: null,
        navAllowlist: null,
      });
    } catch (err) {
      console.error("[auth] issueTokens failed:", err instanceof Error ? err.message : String(err));
      if (err instanceof UnauthorizedException || err instanceof InternalServerErrorException) throw err;
      throw new InternalServerErrorException(
        "Login succeeded but session could not be created. Check JWT_ACCESS_SECRET and DB schema (drizzle push).",
      );
    }
  }

  async completeMfaLogin(mfaToken: string, code: string) {
    let payload: { sub?: string; purpose?: string; email?: string };
    try {
      payload = await this.jwt.verifyAsync(mfaToken);
    } catch {
      throw new UnauthorizedException("Authenticator session expired. Sign in again.");
    }
    if (payload.purpose !== "mfa_pending" || !payload.sub) {
      throw new UnauthorizedException("Invalid authenticator session.");
    }

    const rows = await this.db
      .select(userLoginColumns)
      .from(users)
      .where(eq(users.id, payload.sub))
      .limit(1);
    const user = rows[0];
    const totp = user ? await this.loadUserTotpState(user.id) : null;
    if (
      !user ||
      user.platformRole !== "super_admin" ||
      !totp?.totpEnabledAt ||
      !totp.totpSecretEnc
    ) {
      throw new UnauthorizedException("Authenticator is not configured for this account.");
    }
    if (user.status === "inactive" || user.status === "suspended" || user.status === "deleted") {
      throw new UnauthorizedException("Account deactivated. Contact an administrator.");
    }

    let secret: string;
    try {
      secret = decryptSecret(totp.totpSecretEnc, this.mfaPassphrase());
    } catch {
      throw new InternalServerErrorException("Could not read authenticator secret. Contact support.");
    }
    if (!verifyTotpCode(secret, code)) {
      await this.security.logEvent({
        eventType: "login_failed",
        userEmail: user.email,
        userId: user.id,
        action: "MFA failed",
        detail: "Invalid Google Authenticator code",
      });
      throw new UnauthorizedException("Invalid authenticator code.");
    }

    return this.issueSuperAdminTokens(user.id, user.email);
  }

  async getMfaStatus(user: AccessJwtPayload) {
    if (user.platformRole !== "super_admin" && user.role !== "super_admin") {
      throw new ForbiddenException("Only Super Admin can manage authenticator settings.");
    }
    const totp = await this.loadUserTotpState(user.sub);
    if (!totp) {
      return { enabled: false, enabledAt: null };
    }
    return {
      enabled: Boolean(totp.totpEnabledAt),
      enabledAt: totp.totpEnabledAt ? totp.totpEnabledAt.toISOString() : null,
    };
  }

  async setupMfa(user: AccessJwtPayload) {
    if (user.platformRole !== "super_admin" && user.role !== "super_admin") {
      throw new ForbiddenException("Only Super Admin can manage authenticator settings.");
    }
    const rows = await this.db
      .select({ email: users.email, totpEnabledAt: users.totpEnabledAt })
      .from(users)
      .where(eq(users.id, user.sub))
      .limit(1);
    const row = rows[0];
    if (!row) throw new UnauthorizedException("User not found");
    if (row.totpEnabledAt) {
      throw new BadRequestException("Authenticator is already enabled. Disable it first to re-enroll.");
    }

    const secret = generateTotpSecret();
    const pendingEnc = encryptSecret(secret, this.mfaPassphrase());
    await this.db
      .update(users)
      .set({ totpPendingSecretEnc: pendingEnc })
      .where(eq(users.id, user.sub));

    return {
      secret,
      otpauthUrl: buildOtpAuthUrl({
        secret,
        accountName: row.email,
        issuer: "Azra OS Super Admin",
      }),
    };
  }

  async confirmMfa(user: AccessJwtPayload, code: string) {
    if (user.platformRole !== "super_admin" && user.role !== "super_admin") {
      throw new ForbiddenException("Only Super Admin can manage authenticator settings.");
    }
    const rows = await this.db
      .select({
        email: users.email,
        totpPendingSecretEnc: users.totpPendingSecretEnc,
        totpEnabledAt: users.totpEnabledAt,
      })
      .from(users)
      .where(eq(users.id, user.sub))
      .limit(1);
    const row = rows[0];
    if (!row?.totpPendingSecretEnc) {
      throw new BadRequestException("Start authenticator setup first.");
    }
    if (row.totpEnabledAt) {
      throw new BadRequestException("Authenticator is already enabled.");
    }

    let secret: string;
    try {
      secret = decryptSecret(row.totpPendingSecretEnc, this.mfaPassphrase());
    } catch {
      throw new InternalServerErrorException("Could not read pending authenticator secret.");
    }
    if (!verifyTotpCode(secret, code)) {
      throw new UnauthorizedException("Invalid authenticator code. Check Google Authenticator and try again.");
    }

    const enabledAt = new Date();
    await this.db
      .update(users)
      .set({
        totpSecretEnc: row.totpPendingSecretEnc,
        totpPendingSecretEnc: null,
        totpEnabledAt: enabledAt,
      })
      .where(eq(users.id, user.sub));

    await this.security.logEvent({
      eventType: "login_success",
      userEmail: row.email,
      userId: user.sub,
      action: "MFA enabled",
      detail: "Google Authenticator enabled for Super Admin",
    });

    return {
      enabled: true,
      enabledAt: enabledAt.toISOString(),
    };
  }

  async disableMfa(user: AccessJwtPayload, code: string, password: string) {
    if (user.platformRole !== "super_admin" && user.role !== "super_admin") {
      throw new ForbiddenException("Only Super Admin can manage authenticator settings.");
    }
    const rows = await this.db
      .select({
        passwordHash: users.passwordHash,
        totpSecretEnc: users.totpSecretEnc,
        totpEnabledAt: users.totpEnabledAt,
        email: users.email,
      })
      .from(users)
      .where(eq(users.id, user.sub))
      .limit(1);
    const row = rows[0];
    if (!row?.totpEnabledAt || !row.totpSecretEnc) {
      throw new BadRequestException("Authenticator is not enabled.");
    }

    const passwordOk = await bcrypt.compare(password, row.passwordHash).catch(() => false);
    if (!passwordOk) {
      throw new UnauthorizedException("Invalid password.");
    }

    let secret: string;
    try {
      secret = decryptSecret(row.totpSecretEnc, this.mfaPassphrase());
    } catch {
      throw new InternalServerErrorException("Could not read authenticator secret.");
    }
    if (!verifyTotpCode(secret, code)) {
      throw new UnauthorizedException("Invalid authenticator code.");
    }

    await this.db
      .update(users)
      .set({
        totpSecretEnc: null,
        totpPendingSecretEnc: null,
        totpEnabledAt: null,
      })
      .where(eq(users.id, user.sub));

    await this.security.logEvent({
      eventType: "login_success",
      userEmail: row.email,
      userId: user.sub,
      action: "MFA disabled",
      detail: "Google Authenticator disabled for Super Admin",
    });

    return { enabled: false, enabledAt: null };
  }
}

function parseSystemType(value: string): SystemType {
  const parsed = systemTypeSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  // Pass through future slugs (e.g. embroidery) so JWT matches the org before
  // every deploy updates SYSTEM_TYPES. Unknown garbage still falls back.
  if (typeof value === "string" && /^[a-z][a-z0-9_]*$/.test(value)) {
    return value as SystemType;
  }
  return "restaurant";
}

function normalizePermissions(value: unknown, role: string): string[] {
  if (Array.isArray(value)) {
    return value.filter((entry): entry is string => typeof entry === "string");
  }
  return permissionsForPopsRole(role);
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function parseExpiresInSeconds(ttl: string): number {
  const match = /^(\d+)([smhd])$/.exec(ttl.trim());
  if (!match) return 900;
  const n = Number(match[1]);
  const u = match[2];
  const mult = u === "s" ? 1 : u === "m" ? 60 : u === "h" ? 3600 : 86_400;
  return n * mult;
}
