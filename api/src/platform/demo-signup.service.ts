import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { desc, eq, isNull, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import {
  AZRA_MARKETING_SETTINGS_KEYS,
  LICENCE_PLAN_META,
  type DemoSignup,
  type DemoSignupList,
  type DemoSignupStatus,
  type PublicDemoSignup,
  type PublicDemoSignupResult,
  type UpdateDemoSignup,
} from "@platform/contracts";
import {
  demoSignups,
  popsBranches,
  popsMenuCategories,
  popsMenuItems,
  popsSeatingSections,
  popsTables,
  users,
  type PlatformPgDb,
} from "@platform/database-pg";
import { DRIZZLE } from "../drizzle/drizzle.tokens";
import type { AccessJwtPayload } from "../auth/jwt.types";
import { PLATFORM_SENTINEL_ORG_ID } from "../auth/jwt.types";
import { MailService } from "../mail/mail.service";
import { assertPublicRateLimit } from "../guest/guest-security";
import { PlatformService } from "./platform.service";

const DEMO_PLAN = "demo" as const;

function asBool(value: unknown, fallback: boolean): boolean {
  if (value === undefined || value === null || value === "") return fallback;
  if (value === true || value === "true" || value === 1 || value === "1") return true;
  if (value === false || value === "false" || value === 0 || value === "0") return false;
  return fallback;
}

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function makeTempPassword(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(8);
  let raw = "";
  for (const b of bytes) raw += alphabet[b % alphabet.length];
  return `Azra-${raw.slice(0, 4)}-${raw.slice(4)}`;
}

function addDaysIso(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

@Injectable()
export class DemoSignupService {
  private readonly logger = new Logger(DemoSignupService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: PlatformPgDb,
    private readonly platform: PlatformService,
    private readonly mail: MailService,
  ) {}

  async isMarketingEnabled(): Promise<boolean> {
    const { entries } = await this.platform.getSettings();
    return asBool(entries[AZRA_MARKETING_SETTINGS_KEYS.enabled], true);
  }

  async isStaffLinksEnabled(): Promise<boolean> {
    const { entries } = await this.platform.getSettings();
    return asBool(entries[AZRA_MARKETING_SETTINGS_KEYS.staffLinks], false);
  }

  async getMarketingPublic(): Promise<{
    marketingEnabled: boolean;
    marketingPhone: string | null;
    marketingEmail: string | null;
    marketingStaffLinks: boolean;
  }> {
    const { entries } = await this.platform.getSettings();
    const support = asText(entries.support_email);
    return {
      marketingEnabled: asBool(entries[AZRA_MARKETING_SETTINGS_KEYS.enabled], true),
      marketingPhone: asText(entries[AZRA_MARKETING_SETTINGS_KEYS.phone]),
      marketingEmail: asText(entries[AZRA_MARKETING_SETTINGS_KEYS.email]) ?? support,
      marketingStaffLinks: asBool(entries[AZRA_MARKETING_SETTINGS_KEYS.staffLinks], false),
    };
  }

  async submitPublic(
    input: PublicDemoSignup,
    meta: { ip?: string | null; userAgent?: string | null },
  ): Promise<PublicDemoSignupResult> {
    if (!(await this.isMarketingEnabled())) {
      throw new ForbiddenException("Azra OS demo signup is currently closed.");
    }
    if (input.website && input.website.trim()) {
      throw new BadRequestException("Could not submit this request.");
    }

    const ip = (meta.ip ?? "unknown").split(",")[0]?.trim() || "unknown";
    assertPublicRateLimit(`demo-signup:${ip}`, 5, 60 * 60 * 1000);
    assertPublicRateLimit(`demo-signup-email:${input.email.toLowerCase()}`, 3, 60 * 60 * 1000);

    const email = input.email.trim().toLowerCase();
    const tempPassword = makeTempPassword();
    const actor = await this.resolveProvisionActor();
    const days = LICENCE_PLAN_META[DEMO_PLAN].days ?? 14;

    let business;
    try {
      business = await this.platform.createBusiness(actor, {
        name: input.restaurantName.trim(),
        systemType: "restaurant",
        adminName: input.fullName.trim(),
        adminEmail: email,
        adminPassword: tempPassword,
        licencePlan: DEMO_PLAN,
        licenceExpiresAt: addDaysIso(days),
      });
    } catch (err) {
      if (err instanceof ConflictException) {
        throw new ConflictException(
          "This email already has an Azra OS account. Please log in with your existing password.",
        );
      }
      throw err;
    }

    const [admin] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    await this.seedStarterRestaurant(business.id, input.city?.trim() || "Main");

    const [row] = await this.db
      .insert(demoSignups)
      .values({
        organizationId: business.id,
        userId: admin?.id ?? null,
        fullName: input.fullName.trim(),
        restaurantName: input.restaurantName.trim(),
        email,
        phone: input.phone.trim(),
        city: input.city?.trim() || null,
        country: input.country?.trim() || null,
        address: input.address?.trim() || null,
        roleTitle: input.roleTitle?.trim() || null,
        restaurantType: input.restaurantType?.trim() || null,
        currentSystem: input.currentSystem?.trim() || null,
        preferredContact: input.preferredContact?.trim() || null,
        branchCount: input.branchCount ?? null,
        tableCount: input.tableCount ?? null,
        staffCount: input.staffCount ?? null,
        interests: input.interests?.length ? input.interests.join(", ") : null,
        message: input.message?.trim() || null,
        tempPassword,
        status: "new",
        ip,
        userAgent: meta.userAgent?.slice(0, 400) ?? null,
      })
      .returning();

    const publicInfo = await this.platform.getPublicInfo();
    void this.mail
      .sendDemoAccess({
        to: email,
        fullName: input.fullName.trim(),
        restaurantName: input.restaurantName.trim(),
        password: tempPassword,
        loginUrl: "https://universal-application-system.vercel.app/login?system=restaurant&role=admin",
      })
      .catch((err) => this.logger.warn(`Demo access email failed: ${String(err)}`));

    const notifyTo = publicInfo.marketingEmail ?? publicInfo.supportEmail;
    if (notifyTo) {
      void this.mail
        .sendDemoLeadAlert({
          to: notifyTo,
          fullName: input.fullName.trim(),
          restaurantName: input.restaurantName.trim(),
          email,
          phone: input.phone.trim(),
          city: input.city?.trim() || null,
          country: input.country?.trim() || null,
          address: input.address?.trim() || null,
          roleTitle: input.roleTitle?.trim() || null,
          restaurantType: input.restaurantType?.trim() || null,
          currentSystem: input.currentSystem?.trim() || null,
          preferredContact: input.preferredContact?.trim() || null,
          branchCount: input.branchCount ?? null,
          tableCount: input.tableCount ?? null,
          staffCount: input.staffCount ?? null,
          interests: input.interests?.length ? input.interests.join(", ") : null,
          message: input.message?.trim() || null,
        })
        .catch((err) => this.logger.warn(`Demo lead alert failed: ${String(err)}`));
    }

    this.logger.log(
      `Demo signup ${row?.id ?? "?"} · ${input.restaurantName.trim()} · ${email} · org ${business.id}`,
    );

    return {
      ok: true,
      restaurantName: business.name,
      email,
      tempPassword,
      licencePlan: DEMO_PLAN,
      licenceExpiresAt: business.licenceExpiresAt,
      loginPath: "/login?system=restaurant&role=admin",
    };
  }

  async list(): Promise<DemoSignupList> {
    const rows = await this.db.select().from(demoSignups).orderBy(desc(demoSignups.createdAt)).limit(500);
    const unread = await this.unreadCount();
    return {
      items: rows.map((row) => this.toDto(row)),
      unreadCount: unread,
      marketingEnabled: await this.isMarketingEnabled(),
      staffLinksEnabled: await this.isStaffLinksEnabled(),
    };
  }

  async unreadCount(): Promise<number> {
    const [row] = await this.db
      .select({ value: sql<number>`count(*)` })
      .from(demoSignups)
      .where(isNull(demoSignups.seenAt));
    return Number(row?.value ?? 0);
  }

  async update(id: string, input: UpdateDemoSignup): Promise<DemoSignup> {
    const [existing] = await this.db.select().from(demoSignups).where(eq(demoSignups.id, id)).limit(1);
    if (!existing) throw new NotFoundException("Demo request not found");

    const [updated] = await this.db
      .update(demoSignups)
      .set({
        ...(input.status ? { status: input.status } : {}),
        ...(input.seen === true ? { seenAt: existing.seenAt ?? new Date() } : {}),
        ...(input.seen === false ? { seenAt: null } : {}),
        updatedAt: new Date(),
      })
      .where(eq(demoSignups.id, id))
      .returning();

    if (!updated) throw new NotFoundException("Demo request not found");
    return this.toDto(updated);
  }

  async markAllSeen(): Promise<{ unreadCount: number }> {
    await this.db
      .update(demoSignups)
      .set({ seenAt: new Date(), updatedAt: new Date() })
      .where(isNull(demoSignups.seenAt));
    return { unreadCount: 0 };
  }

  private async resolveProvisionActor(): Promise<AccessJwtPayload> {
    const [sa] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.platformRole, "super_admin"))
      .limit(1);
    if (!sa) {
      throw new BadRequestException("Azra OS is not ready to create demo accounts yet.");
    }
    return {
      sub: sa.id,
      organizationId: PLATFORM_SENTINEL_ORG_ID,
      permissions: ["platform.businesses.manage"],
      role: "super_admin",
      branchScope: "all",
      platformRole: "super_admin",
    };
  }

  private async seedStarterRestaurant(organizationId: string, city: string): Promise<void> {
    try {
      const [branch] = await this.db
        .select({ id: popsBranches.id })
        .from(popsBranches)
        .where(eq(popsBranches.organizationId, organizationId))
        .limit(1);
      if (!branch) return;

      if (city && city !== "Main") {
        await this.db
          .update(popsBranches)
          .set({ city })
          .where(eq(popsBranches.id, branch.id));
      }

      const [section] = await this.db
        .insert(popsSeatingSections)
        .values({
          organizationId,
          branchId: branch.id,
          name: "Main Hall",
          sortOrder: 0,
        })
        .returning({ id: popsSeatingSections.id });

      if (section) {
        await this.db.insert(popsTables).values(
          [1, 2, 3, 4, 5, 6].map((n) => ({
            organizationId,
            branchId: branch.id,
            sectionId: section.id,
            tableNumber: String(n),
            seats: n <= 2 ? 2 : 4,
            sortOrder: n,
          })),
        );
      }

      const catalog: Array<{ name: string; items: Array<{ name: string; pricePkr: number }> }> = [
        {
          name: "Starters",
          items: [
            { name: "Chicken Soup", pricePkr: 450 },
            { name: "French Fries", pricePkr: 350 },
            { name: "Chicken Wings", pricePkr: 790 },
          ],
        },
        {
          name: "Mains",
          items: [
            { name: "Chicken Karahi", pricePkr: 1850 },
            { name: "Mutton Karahi", pricePkr: 2650 },
            { name: "Chicken Biryani", pricePkr: 650 },
            { name: "Beef Burger", pricePkr: 890 },
          ],
        },
        {
          name: "BBQ",
          items: [
            { name: "Chicken Tikka", pricePkr: 720 },
            { name: "Malai Boti", pricePkr: 980 },
            { name: "Seekh Kabab", pricePkr: 690 },
          ],
        },
        {
          name: "Drinks",
          items: [
            { name: "Soft Drink", pricePkr: 120 },
            { name: "Fresh Lime", pricePkr: 220 },
            { name: "Mineral Water", pricePkr: 80 },
          ],
        },
      ];

      let catOrder = 0;
      for (const cat of catalog) {
        const [created] = await this.db
          .insert(popsMenuCategories)
          .values({
            organizationId,
            branchId: branch.id,
            name: cat.name,
            sortOrder: catOrder++,
          })
          .returning({ id: popsMenuCategories.id });
        if (!created) continue;
        await this.db.insert(popsMenuItems).values(
          cat.items.map((item, idx) => ({
            organizationId,
            branchId: branch.id,
            categoryId: created.id,
            name: item.name,
            pricePkr: item.pricePkr,
            sortOrder: idx,
          })),
        );
      }
    } catch (err) {
      this.logger.warn(`Starter restaurant seed skipped for ${organizationId}: ${String(err)}`);
    }
  }

  private toDto(row: typeof demoSignups.$inferSelect): DemoSignup {
    const status = (["new", "contacted", "converted", "closed"] as DemoSignupStatus[]).includes(
      row.status as DemoSignupStatus,
    )
      ? (row.status as DemoSignupStatus)
      : "new";
    return {
      id: row.id,
      organizationId: row.organizationId,
      userId: row.userId,
      fullName: row.fullName,
      restaurantName: row.restaurantName,
      email: row.email,
      phone: row.phone,
      city: row.city,
      country: row.country,
      address: row.address,
      roleTitle: row.roleTitle,
      restaurantType: row.restaurantType,
      currentSystem: row.currentSystem,
      preferredContact: row.preferredContact,
      branchCount: row.branchCount,
      tableCount: row.tableCount,
      staffCount: row.staffCount,
      interests: row.interests,
      message: row.message,
      tempPassword: row.tempPassword,
      status,
      seenAt: row.seenAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
