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
  GuestPay,
  GuestPayResponse,
  GuestPaymentMethod,
  GuestServiceRequest,
} from "@platform/contracts";
import {
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHOD_VALUES,
  isRestaurantFamilySystemType,
} from "@platform/contracts";

type GuestPaymentRow = { method: GuestPaymentMethod; amount: number };

function isGuestPaymentMethod(value: unknown): value is GuestPaymentMethod {
  return (
    typeof value === "string" &&
    (PAYMENT_METHOD_VALUES as readonly string[]).includes(value)
  );
}

function asGuestPayments(
  rows: Array<{ method: string; amount: number }> | GuestPaymentRow[],
): GuestPaymentRow[] {
  return rows
    .map((row) => {
      if (!isGuestPaymentMethod(row.method)) return null;
      const amount = Math.floor(Number(row.amount) || 0);
      if (amount < 0) return null;
      return { method: row.method, amount };
    })
    .filter((row): row is GuestPaymentRow => Boolean(row));
}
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

      const billLines = merged.map((l) => ({
        label: l.label,
        qty: l.qty,
        unitPrice: l.unitPrice ?? 0,
      }));

      let totalPkr = 0;
      if (held) {
        const bill = await this.billing.updateBill(ctx.org.id, held.id, {
          lines: billLines,
          notes,
        });
        totalPkr = bill.total;
      } else {
        const bill = await this.billing.createBill(ctx.org.id, {
          branchCode: ctx.branch.code,
          orderRef: openTicket.orderRef,
          tableLabel: stationLabel,
          lines: billLines,
          notes,
          status: "held",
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
      .select({
        id: popsBills.id,
        totalPkr: popsBills.totalPkr,
        status: popsBills.status,
        paymentsJson: popsBills.paymentsJson,
        linesJson: popsBills.linesJson,
        notes: popsBills.notes,
      })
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
    const billStatus =
      bill?.status === "held" ||
      bill?.status === "completed" ||
      bill?.status === "void" ||
      bill?.status === "open"
        ? bill.status
        : null;
    const payments = this.parsePaymentsJson(bill?.paymentsJson ?? null);
    const ticketLines = this.parseTicketLines(ticket.linesJson);
    const billLines = this.parseTicketLines(bill?.linesJson ?? null);
    const lines = (billLines.length > 0 ? billLines : ticketLines).map((line) => ({
      label: line.label,
      qty: line.qty,
      unitPrice: line.unitPrice,
      ...(line.menuItemId ? { menuItemId: line.menuItemId } : {}),
    }));
    const linesTotal = lines.reduce((sum, line) => sum + line.qty * line.unitPrice, 0);
    const totalPkr = bill?.totalPkr && bill.totalPkr > 0 ? bill.totalPkr : linesTotal;
    const rawNotes = (bill?.notes ?? ticket.notes ?? "").trim();
    const notes =
      rawNotes.replace(/^\[Guest QR\]\s*/i, "").trim() || null;

    return {
      guestOrderToken: token,
      orderRef: token,
      tableNumber,
      status,
      statusLabel: STATUS_LABELS[status] ?? status,
      totalPkr,
      createdAt: ticket.createdAt.toISOString(),
      readyHint:
        status === "cooking"
          ? "Usually ready in 15–25 minutes"
          : status === "ready"
            ? "Your order is ready"
            : status === "new"
              ? "Kitchen will start shortly"
              : null,
      lines,
      notes,
      billStatus,
      paid: billStatus === "completed",
      payments,
    };
  }

  async pay(input: GuestPay): Promise<GuestPayResponse> {
    const ctx = await this.resolveGuestContext(input.menuToken, input.tableToken);
    const token = input.guestOrderToken.trim();
    if (!token) throw new NotFoundException("Order not found");

    const [bill] = await this.db
      .select()
      .from(popsBills)
      .where(
        and(
          eq(popsBills.organizationId, ctx.org.id),
          eq(popsBills.branchId, ctx.table.branchId),
          eq(popsBills.orderRef, token),
        ),
      )
      .orderBy(desc(popsBills.createdAt))
      .limit(1);
    if (!bill) throw new NotFoundException("Bill not found for this order");

    const payments = input.payments.map((p) => ({
      method: p.method,
      amount: Math.max(0, Math.floor(p.amount)),
    }));
    const paySum = payments.reduce((s, p) => s + p.amount, 0);
    if (paySum !== bill.totalPkr) {
      throw new BadRequestException(
        `Payments must total Rs ${bill.totalPkr} (got Rs ${paySum})`,
      );
    }

    const planText = payments
      .map((p) => `${PAYMENT_METHOD_LABELS[p.method] ?? p.method} Rs ${p.amount}`)
      .join(" + ");
    const note = input.note?.trim();
    const action = input.action ?? "request_staff";

    if (action === "request_staff") {
      if (bill.status === "completed") {
        return {
          ok: true,
          action: "request_staff",
          paid: true,
          totalPkr: bill.totalPkr,
          payments: this.parsePaymentsJson(bill.paymentsJson),
          message: "This bill is already paid.",
          onlineGatewayReady: false,
        };
      }
      await this.db.insert(popsGuestServiceRequests).values({
        organizationId: ctx.org.id,
        branchId: ctx.table.branchId,
        tableId: ctx.table.id,
        tableNumber: ctx.table.tableNumber,
        kind: "request_bill",
        note: `Guest pay plan: ${planText}${note ? ` · ${note}` : ""}`,
        status: "open",
      });
      return {
        ok: true,
        action: "request_staff",
        paid: false,
        totalPkr: bill.totalPkr,
        payments,
        message: "Staff notified with your payment plan. They will collect at the table.",
        onlineGatewayReady: false,
      };
    }

    if (bill.status === "completed") {
      return {
        ok: true,
        action: "settle",
        paid: true,
        totalPkr: bill.totalPkr,
        payments: this.parsePaymentsJson(bill.paymentsJson),
        message: "Already paid — thank you.",
        onlineGatewayReady: false,
      };
    }
    if (bill.status !== "held") {
      throw new BadRequestException("This bill cannot be settled from the guest menu");
    }

    const completed = await this.billing.completeBill(ctx.org.id, bill.id, { payments });
    await this.db.insert(popsGuestServiceRequests).values({
      organizationId: ctx.org.id,
      branchId: ctx.table.branchId,
      tableId: ctx.table.id,
      tableNumber: ctx.table.tableNumber,
      kind: "request_bill",
      note: `Guest settled: ${planText}${note ? ` · ${note}` : ""}`,
      status: "open",
    });

    return {
      ok: true,
      action: "settle",
      paid: true,
      totalPkr: completed.total,
      payments: asGuestPayments(completed.payments),
      message: "Payment recorded. You can leave feedback when ready.",
      onlineGatewayReady: false,
    };
  }

  private parsePaymentsJson(paymentsJson: string | null): GuestPaymentRow[] {
    if (!paymentsJson) return [];
    try {
      const raw = JSON.parse(paymentsJson) as unknown;
      if (!Array.isArray(raw)) return [];
      return asGuestPayments(
        raw.map((row) => {
          if (!row || typeof row !== "object") return { method: "", amount: 0 };
          const r = row as { method?: string; amount?: number };
          return {
            method: typeof r.method === "string" ? r.method : "",
            amount: typeof r.amount === "number" ? r.amount : 0,
          };
        }),
      );
    } catch {
      return [];
    }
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
    if ("customerQrEnabled" in table && table.customerQrEnabled === false) {
      throw new NotFoundException("This table QR link is inactive");
    }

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
