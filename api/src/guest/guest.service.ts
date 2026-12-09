import { randomBytes } from "node:crypto";
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { and, desc, eq, ne } from "drizzle-orm";
import type {
  GuestCreateOrder,
  GuestCreateOrderResponse,
  GuestFeedback,
  GuestFeedbackResponse,
  GuestOrderStatus,
  GuestServiceRequest,
} from "@platform/contracts";
import { isRestaurantFamilySystemType } from "@platform/contracts";
import {
  organizations,
  platformSettings,
  popsBills,
  popsBranches,
  popsGuestFeedback,
  popsGuestServiceRequests,
  popsKitchenTickets,
  popsTables,
  type PlatformPgDb,
} from "@platform/database-pg";
import { BillingService } from "../billing/billing.service";
import { DRIZZLE } from "../drizzle/drizzle.tokens";
import { KitchenService } from "../kitchen/kitchen.service";
import { dineInTableLabel } from "../tables/table-booking";

const STATUS_LABELS: Record<GuestOrderStatus["status"], string> = {
  new: "Order received",
  cooking: "Preparing in kitchen",
  ready: "Ready — ask staff to serve",
  done: "Completed",
};

function mergeLines(
  existing: { label: string; qty: number; unitPrice: number; menuItemId?: string }[],
  added: { label: string; qty: number; unitPrice: number; menuItemId?: string }[],
) {
  const out = existing.map((l) => ({ ...l }));
  for (const line of added) {
    const key = `${line.menuItemId ?? ""}|${line.label}|${line.unitPrice}`;
    const hit = out.find((l) => `${l.menuItemId ?? ""}|${l.label}|${l.unitPrice}` === key);
    if (hit) hit.qty += line.qty;
    else out.push({ ...line });
  }
  return out;
}

@Injectable()
export class GuestService {
  constructor(
    @Inject(DRIZZLE) private readonly db: PlatformPgDb,
    private readonly kitchen: KitchenService,
    private readonly billing: BillingService,
  ) {}

  async createOrder(input: GuestCreateOrder): Promise<GuestCreateOrderResponse> {
    const ctx = await this.resolveGuestContext(input.menuToken, input.tableToken);
    const stationLabel = dineInTableLabel(ctx.table.tableNumber);
    const guestNote = input.notes?.trim();
    const notes = guestNote ? `[Guest QR] ${guestNote}` : "[Guest QR]";

    const lines = input.lines.map((l) => ({
      label: l.label.trim(),
      qty: l.qty,
      unitPrice: l.unitPrice,
      ...(l.menuItemId ? { menuItemId: l.menuItemId } : {}),
    }));

    const openTicket = await this.findOpenTicketForTable(ctx.table.branchId, stationLabel);
    if (openTicket?.orderRef && openTicket.status !== "done") {
      const existingLines = this.parseTicketLines(openTicket.linesJson);
      const merged = mergeLines(existingLines, lines);
      const ticket = await this.kitchen.updateTicket(ctx.org.id, openTicket.id, {
        lines: merged,
        notes,
      });

      const [held] = await this.db
        .select({ id: popsBills.id })
        .from(popsBills)
        .where(
          and(
            eq(popsBills.branchId, ctx.table.branchId),
            eq(popsBills.orderRef, openTicket.orderRef),
            eq(popsBills.status, "held"),
          ),
        )
        .limit(1);

      let totalPkr = 0;
      if (held) {
        const bill = await this.billing.updateBill(ctx.org.id, held.id, {
          lines: merged.map((l) => ({
            label: l.label,
            qty: l.qty,
            unitPrice: l.unitPrice ?? 0,
          })),
          notes,
        });
        totalPkr = bill.total;
      }

      return {
        guestOrderToken: openTicket.orderRef,
        orderRef: openTicket.orderRef,
        tableNumber: ctx.table.tableNumber,
        totalPkr,
        kitchenStatus: this.asKitchenStatus(ticket.status),
      };
    }

    const orderRef = `G-${randomBytes(5).toString("hex").toUpperCase()}`;
    const ticket = await this.kitchen.createTicket(ctx.org.id, {
      branchCode: ctx.branch.code,
      orderRef,
      stationLabel,
      lines,
      notes,
      priority: "normal",
    });

    const bill = await this.billing.createBill(ctx.org.id, {
      branchCode: ctx.branch.code,
      orderRef: ticket.orderRef ?? orderRef,
      tableLabel: stationLabel,
      lines: lines.map((l) => ({
        label: l.label,
        qty: l.qty,
        unitPrice: l.unitPrice,
      })),
      notes,
      status: "held",
    });

    const guestOrderToken = ticket.orderRef ?? orderRef;
    return {
      guestOrderToken,
      orderRef: guestOrderToken,
      tableNumber: ctx.table.tableNumber,
      totalPkr: bill.total,
      kitchenStatus: this.asKitchenStatus(ticket.status),
    };
  }

  private asKitchenStatus(status: string): GuestCreateOrderResponse["kitchenStatus"] {
    if (status === "cooking" || status === "ready" || status === "done") return status;
    return "new";
  }

  private async findOpenTicketForTable(branchId: string, stationLabel: string) {
    const rows = await this.db
      .select()
      .from(popsKitchenTickets)
      .where(and(eq(popsKitchenTickets.branchId, branchId), ne(popsKitchenTickets.status, "done")))
      .orderBy(desc(popsKitchenTickets.createdAt));
    const want = stationLabel.trim().replace(/\s+/g, " ").toLowerCase();
    return (
      rows.find((r) => r.stationLabel.trim().replace(/\s+/g, " ").toLowerCase() === want) ?? null
    );
  }

  private parseTicketLines(linesJson: string | null): {
    label: string;
    qty: number;
    unitPrice: number;
    menuItemId?: string;
  }[] {
    if (!linesJson) return [];
    try {
      const raw = JSON.parse(linesJson) as unknown;
      if (!Array.isArray(raw)) return [];
      return raw
        .map((row) => {
          if (!row || typeof row !== "object") return null;
          const r = row as Record<string, unknown>;
          const label = typeof r.label === "string" ? r.label : null;
          const qty = typeof r.qty === "number" ? r.qty : Number(r.qty);
          const unitPrice =
            typeof r.unitPrice === "number" ? r.unitPrice : Number(r.unitPrice ?? 0);
          if (!label || !Number.isFinite(qty) || qty <= 0) return null;
          return {
            label,
            qty: Math.floor(qty),
            unitPrice: Number.isFinite(unitPrice) ? Math.max(0, Math.floor(unitPrice)) : 0,
            ...(typeof r.menuItemId === "string" ? { menuItemId: r.menuItemId } : {}),
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));
    } catch {
      return [];
    }
  }

  async getOrderStatus(guestOrderToken: string): Promise<GuestOrderStatus> {
    const token = guestOrderToken.trim();
    if (!token) throw new NotFoundException("Order not found");

    const [ticket] = await this.db
      .select()
      .from(popsKitchenTickets)
      .where(eq(popsKitchenTickets.orderRef, token))
      .orderBy(desc(popsKitchenTickets.createdAt))
      .limit(1);
    if (!ticket) throw new NotFoundException("Order not found");

    const [bill] = await this.db
      .select({ totalPkr: popsBills.totalPkr })
      .from(popsBills)
      .where(
        and(
          eq(popsBills.branchId, ticket.branchId),
          eq(popsBills.orderRef, token),
        ),
      )
      .orderBy(desc(popsBills.createdAt))
      .limit(1);

    const status = (ticket.status as GuestOrderStatus["status"]) ?? "new";
    const tableNumber = ticket.stationLabel.replace(/^table\s+/i, "").trim() || ticket.stationLabel;

    return {
      guestOrderToken: token,
      orderRef: token,
      tableNumber,
      status,
      statusLabel: STATUS_LABELS[status] ?? status,
      totalPkr: bill?.totalPkr ?? 0,
      createdAt: ticket.createdAt.toISOString(),
      readyHint:
        status === "cooking"
          ? "Usually ready in 15–25 minutes"
          : status === "ready"
            ? "Your order is ready"
            : status === "new"
              ? "Kitchen will start shortly"
              : null,
    };
  }

  async createServiceRequest(input: GuestServiceRequest): Promise<{ ok: true; id: string }> {
    const ctx = await this.resolveGuestContext(input.menuToken, input.tableToken);
    const [row] = await this.db
      .insert(popsGuestServiceRequests)
      .values({
        organizationId: ctx.org.id,
        branchId: ctx.table.branchId,
        tableId: ctx.table.id,
        tableNumber: ctx.table.tableNumber,
        kind: input.kind ?? "call_waiter",
        note: input.note?.trim() || null,
        status: "open",
      })
      .returning({ id: popsGuestServiceRequests.id });
    if (!row) throw new BadRequestException("Could not create service request");
    return { ok: true, id: row.id };
  }

  async submitFeedback(input: GuestFeedback): Promise<GuestFeedbackResponse> {
    const ctx = await this.resolveGuestContext(input.menuToken, input.tableToken);
    await this.db.insert(popsGuestFeedback).values({
      organizationId: ctx.org.id,
      branchId: ctx.table.branchId,
      tableId: ctx.table.id,
      tableNumber: ctx.table.tableNumber,
      orderRef: input.orderRef?.trim() || null,
      rating: input.rating,
      comment: input.comment?.trim() || null,
    });

    const googleReviewUrl =
      input.rating >= 4 ? await this.readGoogleReviewUrl(ctx.org.id) : null;

    return {
      ok: true,
      googleReviewUrl,
      thankYouMessage:
        input.rating >= 4
          ? "Thanks! If you loved your visit, leave us a Google review."
          : "Thanks for your feedback — we’ll use it to improve.",
    };
  }

  private async resolveGuestContext(menuToken: string, tableToken: string) {
    const token = menuToken.trim();
    const tToken = tableToken.trim();
    if (!token || !tToken) throw new NotFoundException("Menu or table not found");

    const [org] = await this.db
      .select({
        id: organizations.id,
        name: organizations.name,
        status: organizations.status,
        systemType: organizations.systemType,
        publicMenuSlug: organizations.publicMenuSlug,
      })
      .from(organizations)
      .where(eq(organizations.publicMenuSlug, token))
      .limit(1);

    if (!org || org.status === "deleted" || org.status === "suspended") {
      throw new NotFoundException("Menu not found");
    }
    if (!isRestaurantFamilySystemType(org.systemType)) {
      throw new NotFoundException("Menu not found");
    }

    let table: typeof popsTables.$inferSelect | null = null;
    try {
      const [row] = await this.db
        .select()
        .from(popsTables)
        .where(
          and(
            eq(popsTables.organizationId, org.id),
            eq(popsTables.publicQrToken, tToken),
            eq(popsTables.isActive, true),
          ),
        )
        .limit(1);
      table = row ?? null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/public_qr_token|does not exist/i.test(msg)) throw err;
    }
    if (!table) throw new NotFoundException("Table QR not found");

    const [branch] = await this.db
      .select({ id: popsBranches.id, code: popsBranches.code, name: popsBranches.name })
      .from(popsBranches)
      .where(eq(popsBranches.id, table.branchId))
      .limit(1);
    if (!branch) throw new NotFoundException("Branch not found");

    return { org, table, branch };
  }

  private async readGoogleReviewUrl(organizationId: string): Promise<string | null> {
    try {
      const [row] = await this.db
        .select({ value: platformSettings.value })
        .from(platformSettings)
        .where(eq(platformSettings.key, `org.${organizationId}.google_review_url`))
        .limit(1);
      const v = row?.value;
      if (typeof v === "string" && /^https?:\/\//i.test(v.trim())) return v.trim();
      if (v && typeof v === "object" && "url" in v && typeof (v as { url: unknown }).url === "string") {
        const url = String((v as { url: string }).url).trim();
        return /^https?:\/\//i.test(url) ? url : null;
      }
    } catch {
      /* optional */
    }
    return null;
  }
}
