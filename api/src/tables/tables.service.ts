import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from "@nestjs/common";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import type {
  CreateRestaurantTable,
  CreateSeatingSection,
  TableCustomerQr,
  UpdateRestaurantTable,
  UpdateSeatingSection,
} from "@platform/contracts";
import {
  organizations,
  popsBranches,
  popsSeatingSections,
  popsTables,
  type PlatformPgDb,
} from "@platform/database-pg";
import { DRIZZLE } from "../drizzle/drizzle.tokens";
import { dineInTableLabel, loadBranchTableBookings, normalizeTableLabel } from "./table-booking";

function newTableQrToken(): string {
  return randomBytes(9).toString("base64url");
}

/** Avoid SELECT * 500s when Railway schema lags behind Drizzle (public_qr_token). */
const tableFloorColumns = {
  id: popsTables.id,
  organizationId: popsTables.organizationId,
  branchId: popsTables.branchId,
  sectionId: popsTables.sectionId,
  tableNumber: popsTables.tableNumber,
  seats: popsTables.seats,
  sortOrder: popsTables.sortOrder,
  isActive: popsTables.isActive,
  createdAt: popsTables.createdAt,
} as const;

const DEFAULT_FLOOR: { section: string; tables: { number: string; seats: number }[] }[] = [
  {
    section: "Main dining",
    tables: [
      { number: "T1", seats: 4 },
      { number: "T2", seats: 2 },
      { number: "T3", seats: 6 },
      { number: "T4", seats: 4 },
    ],
  },
  {
    section: "Rooftop",
    tables: [
      { number: "R1", seats: 4 },
      { number: "R2", seats: 6 },
      { number: "R3", seats: 4 },
    ],
  },
  {
    section: "Outside",
    tables: [
      { number: "O1", seats: 4 },
      { number: "O2", seats: 2 },
    ],
  },
];

@Injectable()
export class TablesService implements OnModuleInit {
  private publicQrColumnReady: boolean | null = null;

  constructor(@Inject(DRIZZLE) private readonly db: PlatformPgDb) {}

  onModuleInit(): void {
    void this.ensurePublicQrColumn()
      .then(() => this.seedDefaultFloor())
      .catch(() => {
        /* schema may not be ready yet */
      });
  }

  /** Add public_qr_token if missing so Drizzle selects do not 500. */
  private async ensurePublicQrColumn(): Promise<boolean> {
    if (this.publicQrColumnReady === true) return true;
    try {
      await this.db.execute(sql`ALTER TABLE pops_tables ADD COLUMN IF NOT EXISTS public_qr_token text`);
      await this.db.execute(
        sql`CREATE UNIQUE INDEX IF NOT EXISTS pops_tables_public_qr_token_uidx ON pops_tables (public_qr_token) WHERE public_qr_token IS NOT NULL`,
      );
      this.publicQrColumnReady = true;
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/already exists/i.test(msg)) {
        this.publicQrColumnReady = true;
        return true;
      }
      this.publicQrColumnReady = false;
      return false;
    }
  }

  private async listTablesForBranch(branchId: string, activeOnly: boolean) {
    const qrReady = await this.ensurePublicQrColumn();
    const where = activeOnly
      ? and(eq(popsTables.branchId, branchId), eq(popsTables.isActive, true))
      : eq(popsTables.branchId, branchId);

    if (qrReady) {
      return this.db
        .select()
        .from(popsTables)
        .where(where)
        .orderBy(asc(popsTables.sortOrder), asc(popsTables.tableNumber));
    }

    const rows = await this.db
      .select(tableFloorColumns)
      .from(popsTables)
      .where(where)
      .orderBy(asc(popsTables.sortOrder), asc(popsTables.tableNumber));
    return rows.map((row) => ({ ...row, publicQrToken: null as string | null }));
  }

  async getBranchFloor(organizationId: string, branchCode: string) {
    const branch = await this.resolveBranch(organizationId, branchCode);
    await this.seedBranchFloorIfEmpty(branch);
    const menuToken = await this.readPublicMenuSlug(organizationId);

    const sections = await this.db
      .select()
      .from(popsSeatingSections)
      .where(
        and(
          eq(popsSeatingSections.branchId, branch.id),
          eq(popsSeatingSections.isActive, true),
        ),
      )
      .orderBy(asc(popsSeatingSections.sortOrder), asc(popsSeatingSections.name));

    const tables = await this.listTablesForBranch(branch.id, true);
    const bookings = await loadBranchTableBookings(this.db, branch.id);

    return {
      branchCode: branch.code,
      sections: sections.map((s) => this.mapSection(s)),
      tables: tables.map((t) => this.mapTable(t, bookings, menuToken)),
    };
  }

  async getBranchFloorAdmin(organizationId: string, branchCode: string) {
    const branch = await this.resolveBranch(organizationId, branchCode);
    await this.seedBranchFloorIfEmpty(branch);
    await this.ensurePublicQrColumn();
    await this.ensureTablePublicQrTokens(organizationId, branch.id);
    const menuToken = await this.readPublicMenuSlug(organizationId);

    const sections = await this.db
      .select()
      .from(popsSeatingSections)
      .where(eq(popsSeatingSections.branchId, branch.id))
      .orderBy(asc(popsSeatingSections.sortOrder), asc(popsSeatingSections.name));

    const tables = await this.listTablesForBranch(branch.id, false);
    const bookings = await loadBranchTableBookings(this.db, branch.id);

    return {
      branchCode: branch.code,
      sections: sections.map((s) => this.mapSection(s)),
      tables: tables.map((t) => this.mapTable(t, bookings, menuToken)),
    };
  }

  /** Staff: ensure tokens + return printable customer path for one table. */
  async getTableCustomerQr(organizationId: string, tableId: string): Promise<TableCustomerQr> {
    const qrReady = await this.ensurePublicQrColumn();
    if (!qrReady) {
      throw new BadRequestException("Table QR column is still setting up — retry in a moment");
    }
    await this.ensureTablePublicQrTokens(organizationId);
    let table = await this.getTable(organizationId, tableId);
    let token = table.publicQrToken?.trim() || null;
    if (!token) {
      for (let attempt = 0; attempt < 6; attempt++) {
        const candidate = newTableQrToken();
        try {
          const [updated] = await this.db
            .update(popsTables)
            .set({ publicQrToken: candidate })
            .where(and(eq(popsTables.id, tableId), isNull(popsTables.publicQrToken)))
            .returning();
          if (updated?.publicQrToken) {
            table = updated;
            token = updated.publicQrToken;
            break;
          }
          table = await this.getTable(organizationId, tableId);
          token = table.publicQrToken?.trim() || null;
          if (token) break;
        } catch {
          /* unique collision */
        }
      }
    }
    if (!token) throw new BadRequestException("Could not assign table QR token");

    const [org] = await this.db
      .select({ name: organizations.name, publicMenuSlug: organizations.publicMenuSlug })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);
    if (!org) throw new NotFoundException("Business not found");

    let menuToken = org.publicMenuSlug?.trim() ?? null;
    if (!menuToken) {
      const candidate = randomBytes(9).toString("base64url");
      const [assigned] = await this.db
        .update(organizations)
        .set({ publicMenuSlug: candidate, updatedAt: new Date() })
        .where(and(eq(organizations.id, organizationId), isNull(organizations.publicMenuSlug)))
        .returning({ publicMenuSlug: organizations.publicMenuSlug });
      menuToken = assigned?.publicMenuSlug?.trim() ?? null;
      if (!menuToken) {
        const [fresh] = await this.db
          .select({ publicMenuSlug: organizations.publicMenuSlug })
          .from(organizations)
          .where(eq(organizations.id, organizationId))
          .limit(1);
        menuToken = fresh?.publicMenuSlug?.trim() ?? candidate;
      }
    }

    const [branch] = await this.db
      .select({ code: popsBranches.code, name: popsBranches.name })
      .from(popsBranches)
      .where(eq(popsBranches.id, table.branchId))
      .limit(1);
    if (!branch) throw new NotFoundException("Branch not found");

    return {
      tableId: table.id,
      tableNumber: table.tableNumber,
      menuToken,
      tableToken: token,
      path: `/m/${menuToken}/t/${token}`,
      restaurantName: org.name,
      branchCode: branch.code,
      branchName: branch.name,
    };
  }

  async createSection(organizationId: string, input: CreateSeatingSection) {
    const branch = await this.resolveBranch(organizationId, input.branchCode);
    const [row] = await this.db
      .insert(popsSeatingSections)
      .values({
        organizationId,
        branchId: branch.id,
        name: input.name.trim(),
        sortOrder: input.sortOrder ?? 0,
      })
      .returning();
    if (!row) throw new BadRequestException("Failed to create seating section");
    return this.mapSection(row);
  }

  async updateSection(organizationId: string, sectionId: string, input: UpdateSeatingSection) {
    await this.getSection(organizationId, sectionId);
    const [row] = await this.db
      .update(popsSeatingSections)
      .set({
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      })
      .where(eq(popsSeatingSections.id, sectionId))
      .returning();
    if (!row) throw new NotFoundException("Seating section not found");
    return this.mapSection(row);
  }

  async deleteSection(organizationId: string, sectionId: string) {
    const section = await this.getSection(organizationId, sectionId);
    const tableCount = await this.db
      .select({ id: popsTables.id })
      .from(popsTables)
      .where(eq(popsTables.sectionId, section.id));
    if (tableCount.length > 0) {
      throw new BadRequestException("Remove or reassign tables in this section first.");
    }
    await this.db.delete(popsSeatingSections).where(eq(popsSeatingSections.id, sectionId));
    return { ok: true };
  }

  async createTable(organizationId: string, input: CreateRestaurantTable) {
    const branch = await this.resolveBranch(organizationId, input.branchCode);
    await this.getSection(organizationId, input.sectionId);
    const qrReady = await this.ensurePublicQrColumn();

    const [row] = await this.db
      .insert(popsTables)
      .values({
        organizationId,
        branchId: branch.id,
        sectionId: input.sectionId,
        tableNumber: input.tableNumber.trim().toUpperCase(),
        seats: input.seats ?? 4,
        sortOrder: input.sortOrder ?? 0,
        ...(qrReady ? { publicQrToken: newTableQrToken() } : {}),
      })
      .returning();
    if (!row) throw new BadRequestException("Failed to create table");
    return this.mapTable(row);
  }

  /** Ensure every active table has a public QR token (idempotent). */
  async ensureTablePublicQrTokens(organizationId: string, branchId?: string): Promise<void> {
    try {
      const where = branchId
        ? and(eq(popsTables.organizationId, organizationId), eq(popsTables.branchId, branchId), isNull(popsTables.publicQrToken))
        : and(eq(popsTables.organizationId, organizationId), isNull(popsTables.publicQrToken));
      const missing = await this.db.select({ id: popsTables.id }).from(popsTables).where(where);
      for (const row of missing) {
        for (let attempt = 0; attempt < 6; attempt++) {
          try {
            await this.db
              .update(popsTables)
              .set({ publicQrToken: newTableQrToken() })
              .where(and(eq(popsTables.id, row.id), isNull(popsTables.publicQrToken)));
            break;
          } catch {
            /* unique collision */
          }
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/public_qr_token|does not exist/i.test(msg)) throw err;
    }
  }

  async resolveTableByPublicToken(organizationId: string, tableToken: string) {
    const token = tableToken.trim();
    if (!token) return null;
    try {
      const [row] = await this.db
        .select()
        .from(popsTables)
        .where(
          and(
            eq(popsTables.organizationId, organizationId),
            eq(popsTables.publicQrToken, token),
            eq(popsTables.isActive, true),
          ),
        )
        .limit(1);
      return row ?? null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/public_qr_token|does not exist/i.test(msg)) return null;
      throw err;
    }
  }

  async updateTable(organizationId: string, tableId: string, input: UpdateRestaurantTable) {
    await this.getTable(organizationId, tableId);
    if (input.sectionId) await this.getSection(organizationId, input.sectionId);

    const [row] = await this.db
      .update(popsTables)
      .set({
        ...(input.tableNumber !== undefined
          ? { tableNumber: input.tableNumber.trim().toUpperCase() }
          : {}),
        ...(input.seats !== undefined ? { seats: input.seats } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.sectionId !== undefined ? { sectionId: input.sectionId } : {}),
      })
      .where(eq(popsTables.id, tableId))
      .returning();
    if (!row) throw new NotFoundException("Table not found");
    return this.mapTable(row);
  }

  async deleteTable(organizationId: string, tableId: string) {
    await this.getTable(organizationId, tableId);
    await this.db.delete(popsTables).where(eq(popsTables.id, tableId));
    return { ok: true };
  }

  private async seedDefaultFloor(): Promise<void> {
    const branches = await this.db.select().from(popsBranches);
    for (const branch of branches) {
      await this.seedBranchFloorIfEmpty(branch);
    }
  }

  private async seedBranchFloorIfEmpty(branch: typeof popsBranches.$inferSelect): Promise<void> {
    const existing = await this.db
      .select({ id: popsSeatingSections.id })
      .from(popsSeatingSections)
      .where(eq(popsSeatingSections.branchId, branch.id))
      .limit(1);
    if (existing.length > 0) return;

    for (let si = 0; si < DEFAULT_FLOOR.length; si++) {
      const def = DEFAULT_FLOOR[si];
      const [section] = await this.db
        .insert(popsSeatingSections)
        .values({
          organizationId: branch.organizationId,
          branchId: branch.id,
          name: def.section,
          sortOrder: si,
        })
        .returning();
      if (!section) continue;

      for (let ti = 0; ti < def.tables.length; ti++) {
        const t = def.tables[ti];
        const qrReady = await this.ensurePublicQrColumn();
        await this.db.insert(popsTables).values({
          organizationId: branch.organizationId,
          branchId: branch.id,
          sectionId: section.id,
          tableNumber: t.number,
          seats: t.seats,
          sortOrder: ti,
          ...(qrReady ? { publicQrToken: newTableQrToken() } : {}),
        });
      }
    }
  }

  private async readPublicMenuSlug(organizationId: string): Promise<string | null> {
    try {
      const [org] = await this.db
        .select({ publicMenuSlug: organizations.publicMenuSlug })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);
      return org?.publicMenuSlug?.trim() || null;
    } catch {
      return null;
    }
  }

  private mapSection(row: typeof popsSeatingSections.$inferSelect) {
    return {
      id: row.id,
      name: row.name,
      sortOrder: row.sortOrder,
      isActive: row.isActive,
    };
  }

  async setCustomerQrEnabled(organizationId: string, tableId: string, enabled: boolean) {
    await this.ensurePublicQrColumn();
    try {
      await this.db.execute(
        sql`ALTER TABLE pops_tables ADD COLUMN IF NOT EXISTS customer_qr_enabled boolean NOT NULL DEFAULT true`,
      );
    } catch {
      /* optional */
    }
    const table = await this.getTable(organizationId, tableId);
    const [row] = await this.db
      .update(popsTables)
      .set({ customerQrEnabled: enabled })
      .where(eq(popsTables.id, table.id))
      .returning();
    if (!row) throw new NotFoundException("Table not found");
    const menuToken = await this.readPublicMenuSlug(organizationId);
    return this.mapTable(row, undefined, menuToken);
  }

  private mapTable(
    row: typeof popsTables.$inferSelect | (Omit<typeof popsTables.$inferSelect, "publicQrToken" | "customerQrEnabled"> & {
      publicQrToken?: string | null;
      customerQrEnabled?: boolean | null;
    }),
    bookings?: Map<string, { orderRef: string | null }>,
    menuToken?: string | null,
  ) {
    const booking = bookings?.get(normalizeTableLabel(dineInTableLabel(row.tableNumber)));
    const publicQrToken =
      "publicQrToken" in row && typeof row.publicQrToken === "string" ? row.publicQrToken : null;
    const customerPath =
      menuToken && publicQrToken ? `/m/${menuToken}/t/${publicQrToken}` : null;
    const customerQrEnabled =
      !("customerQrEnabled" in row) || row.customerQrEnabled == null
        ? true
        : Boolean(row.customerQrEnabled);
    return {
      id: row.id,
      sectionId: row.sectionId,
      tableNumber: row.tableNumber,
      seats: row.seats,
      sortOrder: row.sortOrder,
      isActive: row.isActive,
      bookingStatus: booking ? ("booked" as const) : ("free" as const),
      bookedOrderRef: booking?.orderRef ?? null,
      publicQrToken,
      customerPath,
      customerQrEnabled,
    };
  }

  private async resolveBranch(organizationId: string, branchCode: string) {
    const code = branchCode.trim();
    const rows = await this.db
      .select()
      .from(popsBranches)
      .where(and(eq(popsBranches.organizationId, organizationId), eq(popsBranches.code, code)))
      .limit(1);
    const branch = rows[0];
    if (!branch) throw new NotFoundException(`Branch not found: ${code}`);
    return branch;
  }

  private async getSection(organizationId: string, sectionId: string) {
    const rows = await this.db
      .select()
      .from(popsSeatingSections)
      .where(eq(popsSeatingSections.id, sectionId))
      .limit(1);
    const row = rows[0];
    if (!row || row.organizationId !== organizationId) {
      throw new NotFoundException("Seating section not found");
    }
    return row;
  }

  private async getTable(organizationId: string, tableId: string) {
    await this.ensurePublicQrColumn();
    const rows = await this.db
      .select()
      .from(popsTables)
      .where(eq(popsTables.id, tableId))
      .limit(1);
    const row = rows[0];
    if (!row || row.organizationId !== organizationId) {
      throw new NotFoundException("Table not found");
    }
    return row;
  }
}
