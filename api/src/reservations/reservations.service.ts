import { randomBytes } from "node:crypto";
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { and, asc, desc, eq, gt, inArray, lt, ne, sql } from "drizzle-orm";
import type { ExtractTablesWithRelations } from "drizzle-orm";
import type { NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import type { PgTransaction } from "drizzle-orm/pg-core";
import type {
  GuestSecuritySettings,
  PublicCreateReservation,
  PublicCreateReservationResponse,
  PublicReservationInfo,
  PublicReservationStatus,
  ReservationDishLine,
  ReservationStatus,
  RestaurantReservationQr,
  StaffReservation,
  UpdateGuestSecuritySettings,
  UpdateStaffReservation,
} from "@platform/contracts";
import { isRestaurantFamilySystemType, reservationDishLineSchema } from "@platform/contracts";
import {
  organizations,
  popsBranches,
  popsTableReservations,
  popsTables,
  type PlatformPgDb,
} from "@platform/database-pg";
import { BillingService } from "../billing/billing.service";
import { DRIZZLE } from "../drizzle/drizzle.tokens";
import { hashGuestOrderPin, localDateYmd } from "../guest/guest-security";
import { KitchenService } from "../kitchen/kitchen.service";
import { dineInTableLabel } from "../tables/table-booking";

function parsePreorderLines(raw: string | null | undefined): ReservationDishLine[] {
  if (!raw?.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((row) => reservationDishLineSchema.safeParse(row))
      .filter((r): r is { success: true; data: ReservationDishLine } => r.success)
      .map((r) => r.data)
      .slice(0, 40);
  } catch {
    return [];
  }
}

function serializePreorderLines(lines: ReservationDishLine[] | undefined): string | null {
  if (!lines?.length) return null;
  const cleaned = lines
    .map((row) => reservationDishLineSchema.safeParse(row))
    .filter((r): r is { success: true; data: ReservationDishLine } => r.success)
    .map((r) => r.data)
    .slice(0, 40);
  return cleaned.length ? JSON.stringify(cleaned) : null;
}

const ACTIVE_HOLD_STATUSES: ReservationStatus[] = [
  "confirmed",
  "checked_in",
  "seated",
];

const STATUS_MESSAGES: Record<ReservationStatus, string> = {
  pending: "Request received — staff will call you to confirm.",
  contacted: "Staff contacted you — waiting for confirmation.",
  confirmed: "Reservation confirmed. See you soon!",
  checked_in: "Checked in — please wait to be seated.",
  seated: "You have been seated. Enjoy your meal!",
  completed: "Visit completed. Thank you!",
  cancelled: "Reservation cancelled.",
  rejected: "Sorry — we could not accommodate this request.",
  no_show: "Marked as no-show.",
};

function newReservationSlug(): string {
  return randomBytes(9).toString("base64url");
}

function newReservationRef(): string {
  return `R-${randomBytes(4).toString("hex").toUpperCase()}`;
}

type DbTx = PgTransaction<
  NodePgQueryResultHKT,
  Record<string, unknown>,
  ExtractTablesWithRelations<Record<string, unknown>>
>;

@Injectable()
export class ReservationsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: PlatformPgDb,
    private readonly kitchen: KitchenService,
    private readonly billing: BillingService,
  ) {}

  async ensureReservationQr(
    organizationId: string,
    preferredBranchCode?: string,
  ): Promise<RestaurantReservationQr> {
    const org = await this.requireRestaurantOrg(organizationId);
    const slug = await this.ensurePublicReservationSlug(org.id);
    const branch = await this.resolveBranch(organizationId, preferredBranchCode);
    const enabled = await this.readReservationEnabled(organizationId);
    return {
      reservationToken: slug,
      restaurantName: org.name,
      branchCode: branch.code,
      branchName: branch.name,
      path: `/r/${slug}`,
      enabled,
    };
  }

  async setReservationEnabled(
    organizationId: string,
    enabled: boolean,
  ): Promise<RestaurantReservationQr> {
    await this.requireRestaurantOrg(organizationId);
    await this.db
      .update(organizations)
      .set({ publicReservationEnabled: enabled, updatedAt: new Date() })
      .where(eq(organizations.id, organizationId));
    return this.ensureReservationQr(organizationId);
  }

  async getGuestSecuritySettings(
    organizationId: string,
    branchCode: string,
  ): Promise<GuestSecuritySettings> {
    await this.requireRestaurantOrg(organizationId);
    const branch = await this.resolveBranch(organizationId, branchCode);
    const [org] = await this.db
      .select({
        guestOrderPinHash: organizations.guestOrderPinHash,
        guestOrderPinDate: organizations.guestOrderPinDate,
        guestGeoRadiusM: organizations.guestGeoRadiusM,
        guestOrderCooldownSec: organizations.guestOrderCooldownSec,
        guestMaxOrdersPerHour: organizations.guestMaxOrdersPerHour,
      })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);

    const timezone = branch.timezone || "Asia/Karachi";
    const today = localDateYmd(timezone);
    const pinDate = org?.guestOrderPinDate ?? null;
    const pinSet = Boolean(org?.guestOrderPinHash && pinDate === today);

    return {
      pinSet,
      pinDate: pinSet ? pinDate : pinDate,
      geoRadiusM: org?.guestGeoRadiusM ?? 100,
      orderCooldownSec: org?.guestOrderCooldownSec ?? 45,
      maxOrdersPerHour: org?.guestMaxOrdersPerHour ?? 12,
      branchLatitude: branch.latitude ?? null,
      branchLongitude: branch.longitude ?? null,
      timezone,
    };
  }

  async updateGuestSecuritySettings(
    organizationId: string,
    branchCode: string,
    input: UpdateGuestSecuritySettings,
  ): Promise<GuestSecuritySettings> {
    await this.requireRestaurantOrg(organizationId);
    const branch = await this.resolveBranch(organizationId, branchCode);
    const timezone = input.timezone?.trim() || branch.timezone || "Asia/Karachi";
    const today = localDateYmd(timezone);

    const orgPatch: Record<string, unknown> = { updatedAt: new Date() };
    if (input.geoRadiusM != null) orgPatch.guestGeoRadiusM = input.geoRadiusM;
    if (input.orderCooldownSec != null) orgPatch.guestOrderCooldownSec = input.orderCooldownSec;
    if (input.maxOrdersPerHour != null) orgPatch.guestMaxOrdersPerHour = input.maxOrdersPerHour;

    if (input.pin === null) {
      orgPatch.guestOrderPinHash = null;
      orgPatch.guestOrderPinDate = null;
    } else if (typeof input.pin === "string") {
      orgPatch.guestOrderPinHash = await hashGuestOrderPin(input.pin);
      orgPatch.guestOrderPinDate = today;
    }

    if (Object.keys(orgPatch).length > 1) {
      await this.db
        .update(organizations)
        .set(orgPatch)
        .where(eq(organizations.id, organizationId));
    }

    const branchPatch: Record<string, unknown> = {};
    if (input.branchLatitude !== undefined) {
      branchPatch.latitude =
        input.branchLatitude == null || !String(input.branchLatitude).trim()
          ? null
          : String(input.branchLatitude).trim();
    }
    if (input.branchLongitude !== undefined) {
      branchPatch.longitude =
        input.branchLongitude == null || !String(input.branchLongitude).trim()
          ? null
          : String(input.branchLongitude).trim();
    }
    if (input.timezone?.trim()) {
      branchPatch.timezone = input.timezone.trim();
    }
    if (Object.keys(branchPatch).length > 0) {
      await this.db.update(popsBranches).set(branchPatch).where(eq(popsBranches.id, branch.id));
    }

    return this.getGuestSecuritySettings(organizationId, branch.code);
  }

  async getPublicInfo(reservationToken: string): Promise<PublicReservationInfo> {
    const ctx = await this.resolvePublicReservationContext(reservationToken);
    const menuToken =
      ctx.menuToken || (await this.ensurePublicMenuSlug(ctx.org.id));
    return {
      reservationToken: ctx.slug,
      restaurantName: ctx.org.name,
      branchCode: ctx.branch.code,
      branchName: ctx.branch.name,
      enabled: true,
      path: `/r/${ctx.slug}`,
      maxGuests: 20,
      defaultDurationMinutes: 90,
      menuToken: menuToken || undefined,
    };
  }

  async createPublicReservation(
    input: PublicCreateReservation,
  ): Promise<PublicCreateReservationResponse> {
    const ctx = await this.resolvePublicReservationContext(input.reservationToken);
    const preferredAt = new Date(input.preferredAt);
    if (Number.isNaN(preferredAt.getTime())) {
      throw new BadRequestException("Invalid preferred date/time");
    }
    if (preferredAt.getTime() < Date.now() - 5 * 60_000) {
      throw new BadRequestException("Preferred time must be in the future");
    }
    const durationMinutes = input.durationMinutes ?? 90;
    const endsAt = new Date(preferredAt.getTime() + durationMinutes * 60_000);
    const reference = newReservationRef();
    const lines = (input.lines ?? [])
      .map((row) => reservationDishLineSchema.safeParse(row))
      .filter((r): r is { success: true; data: ReservationDishLine } => r.success)
      .map((r) => r.data)
      .slice(0, 40);

    // Public submissions are ALWAYS pending — never auto-confirm or assign tables.
    await this.db.insert(popsTableReservations).values({
      organizationId: ctx.org.id,
      branchId: ctx.branch.id,
      reference,
      status: "pending",
      guestName: input.guestName.trim(),
      guestPhone: input.guestPhone.trim(),
      guestCount: input.guestCount,
      preferredAt,
      durationMinutes,
      endsAt,
      partyNotes: input.partyNotes?.trim() || null,
      preorderLinesJson: serializePreorderLines(lines),
      tableId: null,
      tableNumber: null,
    });

    return {
      reference,
      status: "pending",
      preferredAt: preferredAt.toISOString(),
      guestCount: input.guestCount,
      lines,
      message:
        "Request submitted. The restaurant will call you to confirm availability and assign a table. This is not a confirmed booking yet.",
    };
  }

  async getPublicStatus(
    reservationToken: string,
    reference: string,
  ): Promise<PublicReservationStatus> {
    const ctx = await this.resolvePublicReservationContext(reservationToken);
    const [row] = await this.db
      .select()
      .from(popsTableReservations)
      .where(
        and(
          eq(popsTableReservations.organizationId, ctx.org.id),
          eq(popsTableReservations.reference, reference.trim()),
        ),
      )
      .limit(1);
    if (!row) throw new NotFoundException("Reservation not found");
    const status = this.asStatus(row.status);
    return {
      reference: row.reference,
      status,
      guestName: row.guestName,
      guestPhone: row.guestPhone,
      guestCount: row.guestCount,
      preferredAt: row.preferredAt.toISOString(),
      durationMinutes: row.durationMinutes,
      endsAt: row.endsAt.toISOString(),
      partyNotes: row.partyNotes,
      tableNumber: row.tableNumber,
      lines: parsePreorderLines(row.preorderLinesJson),
      message: STATUS_MESSAGES[status],
    };
  }

  async listStaff(
    organizationId: string,
    branchCode: string,
    status?: string,
  ): Promise<StaffReservation[]> {
    const branch = await this.resolveBranch(organizationId, branchCode);
    const rows = await this.db
      .select()
      .from(popsTableReservations)
      .where(
        and(
          eq(popsTableReservations.organizationId, organizationId),
          eq(popsTableReservations.branchId, branch.id),
        ),
      )
      .orderBy(desc(popsTableReservations.preferredAt))
      .limit(200);

    return rows
      .filter((r) => !status || r.status === status)
      .map((r) => this.toStaff(r));
  }

  async updateStaff(
    organizationId: string,
    reservationId: string,
    input: UpdateStaffReservation,
  ): Promise<StaffReservation> {
    return this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(popsTableReservations)
        .where(
          and(
            eq(popsTableReservations.id, reservationId),
            eq(popsTableReservations.organizationId, organizationId),
          ),
        )
        .limit(1);
      if (!existing) throw new NotFoundException("Reservation not found");

      // Lock overlapping rows for this branch while we validate table assignment.
      await tx.execute(
        sql`SELECT id FROM pops_table_reservations WHERE branch_id = ${existing.branchId} AND status IN ('confirmed','checked_in','seated') FOR UPDATE`,
      );

      let preferredAt = existing.preferredAt;
      let durationMinutes = existing.durationMinutes;
      let endsAt = existing.endsAt;
      if (input.preferredAt) {
        preferredAt = new Date(input.preferredAt);
        if (Number.isNaN(preferredAt.getTime())) {
          throw new BadRequestException("Invalid preferred date/time");
        }
      }
      if (input.durationMinutes != null) {
        durationMinutes = input.durationMinutes;
      }
      endsAt = new Date(preferredAt.getTime() + durationMinutes * 60_000);

      let tableId = existing.tableId;
      let tableNumber = existing.tableNumber;
      if (input.tableId !== undefined) {
        if (input.tableId == null) {
          tableId = null;
          tableNumber = null;
        } else {
          const [table] = await tx
            .select()
            .from(popsTables)
            .where(
              and(
                eq(popsTables.id, input.tableId),
                eq(popsTables.organizationId, organizationId),
                eq(popsTables.branchId, existing.branchId),
                eq(popsTables.isActive, true),
              ),
            )
            .limit(1);
          if (!table) throw new BadRequestException("Table not found on this branch");
          if (existing.guestCount > table.seats) {
            throw new BadRequestException(
              `Table ${table.tableNumber} seats ${table.seats}, party is ${existing.guestCount}`,
            );
          }
          tableId = table.id;
          tableNumber = table.tableNumber;
        }
      }

      const nextStatus = input.status ?? this.asStatus(existing.status);
      if (
        (nextStatus === "confirmed" ||
          nextStatus === "checked_in" ||
          nextStatus === "seated") &&
        !tableId
      ) {
        throw new BadRequestException("Assign a table before confirming or seating");
      }

      if (tableId && ACTIVE_HOLD_STATUSES.includes(nextStatus)) {
        await this.assertNoTableOverlap(tx, {
          branchId: existing.branchId,
          tableId,
          preferredAt,
          endsAt,
          excludeId: existing.id,
        });
      }

      const now = new Date();
      const patch: Record<string, unknown> = {
        preferredAt,
        durationMinutes,
        endsAt,
        tableId,
        tableNumber,
        status: nextStatus,
        updatedAt: now,
      };
      if (input.staffNotes !== undefined) patch.staffNotes = input.staffNotes;
      if (nextStatus === "contacted") patch.contactedAt = existing.contactedAt ?? now;
      if (nextStatus === "confirmed") patch.confirmedAt = existing.confirmedAt ?? now;
      if (nextStatus === "checked_in") patch.checkedInAt = existing.checkedInAt ?? now;
      if (nextStatus === "seated") patch.seatedAt = existing.seatedAt ?? now;
      if (nextStatus === "completed") patch.completedAt = existing.completedAt ?? now;
      if (nextStatus === "cancelled") patch.cancelledAt = existing.cancelledAt ?? now;
      if (nextStatus === "rejected") patch.rejectedAt = existing.rejectedAt ?? now;
      if (nextStatus === "no_show") patch.noShowAt = existing.noShowAt ?? now;

      let seatedOrderRef = existing.seatedOrderRef;
      if (
        input.seatAndOpenOrder &&
        nextStatus === "seated" &&
        tableNumber &&
        !seatedOrderRef
      ) {
        const [branch] = await tx
          .select({ code: popsBranches.code })
          .from(popsBranches)
          .where(eq(popsBranches.id, existing.branchId))
          .limit(1);
        if (!branch) throw new BadRequestException("Branch not found");
        const orderRef = `G-R${randomBytes(4).toString("hex").toUpperCase()}`;
        const stationLabel = dineInTableLabel(tableNumber);
        const notes = `[Guest QR] [Dine-in] Reservation ${existing.reference} · ${existing.guestName}`;
        const preorder = parsePreorderLines(existing.preorderLinesJson);
        const orderLines =
          preorder.length > 0
            ? preorder.map((l) => ({
                label: l.label,
                qty: l.qty,
                unitPrice: l.unitPrice,
                menuItemId: l.menuItemId,
              }))
            : [
                {
                  label: `Reservation party (${existing.guestCount})`,
                  qty: 1,
                  unitPrice: 0,
                },
              ];
        // Reuse Kitchen + Billing — no separate order pipeline.
        await this.kitchen.createTicket(organizationId, {
          branchCode: branch.code,
          orderRef,
          stationLabel,
          lines: orderLines,
          notes,
          priority: "normal",
        });
        await this.billing.createBill(organizationId, {
          branchCode: branch.code,
          orderRef,
          tableLabel: stationLabel,
          lines: orderLines,
          notes,
          status: "held",
        });
        seatedOrderRef = orderRef;
        patch.seatedOrderRef = orderRef;
      }

      await tx
        .update(popsTableReservations)
        .set(patch)
        .where(eq(popsTableReservations.id, existing.id));

      const [updated] = await tx
        .select()
        .from(popsTableReservations)
        .where(eq(popsTableReservations.id, existing.id))
        .limit(1);
      return this.toStaff(updated!);
    });
  }

  private async assertNoTableOverlap(
    tx: DbTx | PlatformPgDb,
    opts: {
      branchId: string;
      tableId: string;
      preferredAt: Date;
      endsAt: Date;
      excludeId: string;
    },
  ): Promise<void> {
    const conflicts = await tx
      .select({
        id: popsTableReservations.id,
        reference: popsTableReservations.reference,
        preferredAt: popsTableReservations.preferredAt,
        endsAt: popsTableReservations.endsAt,
      })
      .from(popsTableReservations)
      .where(
        and(
          eq(popsTableReservations.branchId, opts.branchId),
          eq(popsTableReservations.tableId, opts.tableId),
          inArray(popsTableReservations.status, ACTIVE_HOLD_STATUSES),
          ne(popsTableReservations.id, opts.excludeId),
          lt(popsTableReservations.preferredAt, opts.endsAt),
          gt(popsTableReservations.endsAt, opts.preferredAt),
        ),
      )
      .limit(1);
    if (conflicts[0]) {
      throw new BadRequestException(
        `Table already reserved for overlapping time (${conflicts[0].reference})`,
      );
    }
  }

  private toStaff(row: typeof popsTableReservations.$inferSelect): StaffReservation {
    return {
      id: row.id,
      branchId: row.branchId,
      reference: row.reference,
      status: this.asStatus(row.status),
      guestName: row.guestName,
      guestPhone: row.guestPhone,
      guestCount: row.guestCount,
      preferredAt: row.preferredAt.toISOString(),
      durationMinutes: row.durationMinutes,
      endsAt: row.endsAt.toISOString(),
      tableId: row.tableId,
      tableNumber: row.tableNumber,
      partyNotes: row.partyNotes,
      lines: parsePreorderLines(row.preorderLinesJson),
      staffNotes: row.staffNotes,
      contactedAt: row.contactedAt?.toISOString() ?? null,
      confirmedAt: row.confirmedAt?.toISOString() ?? null,
      checkedInAt: row.checkedInAt?.toISOString() ?? null,
      seatedAt: row.seatedAt?.toISOString() ?? null,
      completedAt: row.completedAt?.toISOString() ?? null,
      cancelledAt: row.cancelledAt?.toISOString() ?? null,
      rejectedAt: row.rejectedAt?.toISOString() ?? null,
      noShowAt: row.noShowAt?.toISOString() ?? null,
      seatedOrderRef: row.seatedOrderRef,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private asStatus(raw: string): ReservationStatus {
    const allowed = reservationStatusValues();
    return (allowed.includes(raw as ReservationStatus)
      ? raw
      : "pending") as ReservationStatus;
  }

  private async resolvePublicReservationContext(token: string) {
    const trimmed = token.trim();
    if (!trimmed) throw new NotFoundException("Reservation link not found");
    const [org] = await this.db
      .select({
        id: organizations.id,
        name: organizations.name,
        status: organizations.status,
        systemType: organizations.systemType,
        publicReservationSlug: organizations.publicReservationSlug,
        publicReservationEnabled: organizations.publicReservationEnabled,
        publicMenuSlug: organizations.publicMenuSlug,
      })
      .from(organizations)
      .where(eq(organizations.publicReservationSlug, trimmed))
      .limit(1);
    if (!org || org.status === "deleted" || org.status === "suspended") {
      throw new NotFoundException("Reservation link not found");
    }
    if (!isRestaurantFamilySystemType(org.systemType)) {
      throw new NotFoundException("Reservation link not found");
    }
    if (org.publicReservationEnabled === false) {
      throw new NotFoundException("Reservation link is inactive");
    }
    const slug = org.publicReservationSlug ?? trimmed;
    const branch = await this.resolveBranch(org.id);
    const menuToken = org.publicMenuSlug?.trim() || "";
    return { org, slug, branch, menuToken };
  }

  private async ensurePublicReservationSlug(organizationId: string): Promise<string> {
    const [row] = await this.db
      .select({ publicReservationSlug: organizations.publicReservationSlug })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);
    if (row?.publicReservationSlug?.trim()) return row.publicReservationSlug.trim();
    const slug = newReservationSlug();
    await this.db
      .update(organizations)
      .set({ publicReservationSlug: slug, updatedAt: new Date() })
      .where(eq(organizations.id, organizationId));
    return slug;
  }

  private async ensurePublicMenuSlug(organizationId: string): Promise<string> {
    const [row] = await this.db
      .select({ publicMenuSlug: organizations.publicMenuSlug })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);
    if (row?.publicMenuSlug?.trim()) return row.publicMenuSlug.trim();
    const slug = newReservationSlug();
    await this.db
      .update(organizations)
      .set({ publicMenuSlug: slug, updatedAt: new Date() })
      .where(eq(organizations.id, organizationId));
    return slug;
  }

  private async readReservationEnabled(organizationId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ publicReservationEnabled: organizations.publicReservationEnabled })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);
    return row?.publicReservationEnabled !== false;
  }

  private async requireRestaurantOrg(organizationId: string) {
    const [org] = await this.db
      .select({
        id: organizations.id,
        name: organizations.name,
        systemType: organizations.systemType,
      })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);
    if (!org) throw new NotFoundException("Business not found");
    if (!isRestaurantFamilySystemType(org.systemType)) {
      throw new BadRequestException("Reservations are only for restaurant businesses");
    }
    return org;
  }

  private async resolveBranch(organizationId: string, preferredBranchCode?: string) {
    if (preferredBranchCode?.trim()) {
      const [hit] = await this.db
        .select()
        .from(popsBranches)
        .where(
          and(
            eq(popsBranches.organizationId, organizationId),
            eq(popsBranches.code, preferredBranchCode.trim()),
          ),
        )
        .limit(1);
      if (hit) return hit;
    }
    const [first] = await this.db
      .select()
      .from(popsBranches)
      .where(eq(popsBranches.organizationId, organizationId))
      .orderBy(asc(popsBranches.code))
      .limit(1);
    if (!first) throw new NotFoundException("No branch found");
    return first;
  }
}

function reservationStatusValues(): ReservationStatus[] {
  return [
    "pending",
    "contacted",
    "confirmed",
    "checked_in",
    "seated",
    "completed",
    "cancelled",
    "rejected",
    "no_show",
  ];
}
