import { randomBytes } from "node:crypto";
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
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
  GuestStaffServiceRequest,
  UpdateGuestStaffServiceRequest,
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
import { dineInTableLabel, findTableBooking } from "../tables/table-booking";

const STATUS_LABELS: Record<GuestOrderStatus["status"], string> = {
  new: "Order received",
  cooking: "Preparing in kitchen",
  ready: "Ready — waiting for waiter",
  done: "Delivered",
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
    const orderMode = input.orderMode === "takeaway" ? "takeaway" : "dine-in";
    const stationLabel =
      orderMode === "takeaway"
        ? `Takeaway · Table ${ctx.table.tableNumber}`
        : dineInTableLabel(ctx.table.tableNumber);
    const guestNote = input.notes?.trim();
    const modeTag = orderMode === "takeaway" ? "Takeaway" : "Dine-in";
    const notes = guestNote
      ? `[Guest QR] [${modeTag}] ${guestNote}`
      : `[Guest QR] [${modeTag}]`;
    const sessionToken = input.guestOrderToken?.trim() || null;

    const lines = input.lines.map((l) => ({
      label: l.label.trim(),
      qty: l.qty,
      unitPrice: l.unitPrice,
      ...(l.menuItemId ? { menuItemId: l.menuItemId } : {}),
    }));

    // Dine-in: table stays uniquely booked until pay — only the same guestOrderToken may add-more.
    if (orderMode === "dine-in") {
      const booking = await findTableBooking(
        this.db,
        ctx.table.branchId,
        dineInTableLabel(ctx.table.tableNumber),
      );
      if (booking) {
        const bookedRef = booking.orderRef?.trim() || null;
        if (!sessionToken || !bookedRef || sessionToken !== bookedRef) {
          throw new BadRequestException(
            bookedRef
              ? `Table ${ctx.table.tableNumber} is booked by order ${bookedRef}. Browse the menu, or continue from the phone that placed that order. New orders unlock after payment.`
              : `Table ${ctx.table.tableNumber} is booked. Browse the menu, or continue from the phone that placed the order. New orders unlock after payment.`,
          );
        }
      }
    }

    const openTicket = await this.findOpenTicketForTable(ctx.table.branchId, stationLabel);
    if (openTicket?.orderRef && openTicket.status !== "done") {
      const ticketRef = openTicket.orderRef.trim();
      if (orderMode === "dine-in" && sessionToken && sessionToken !== ticketRef) {
        throw new BadRequestException(
          `Table ${ctx.table.tableNumber} is booked by order ${ticketRef}. Continue from that session after payment for a new order.`,
        );
      }
      if (orderMode === "dine-in" && !sessionToken) {
        throw new BadRequestException(
          `Table ${ctx.table.tableNumber} is booked by order ${ticketRef}. Browse only — new orders unlock after payment.`,
        );
      }

      const existingLines = this.parseTicketLines(openTicket.linesJson);
      const merged = mergeLines(existingLines, lines);
      // Second (or later) send from the same customer → kitchen priority.
      const ticket = await this.kitchen.updateTicket(ctx.org.id, openTicket.id, {
        lines: merged,
        notes,
        priority: "priority",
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
        orderMode,
        priority: "priority",
        totalPkr,
        kitchenStatus: this.asKitchenStatus(ticket.status),
      };
    }

    // Held bill without open KOT still books the table for dine-in.
    let continueOrderRef: string | null = null;
    if (orderMode === "dine-in") {
      const booking = await findTableBooking(
        this.db,
        ctx.table.branchId,
        dineInTableLabel(ctx.table.tableNumber),
      );
      if (booking?.orderRef?.trim()) {
        const bookedRef = booking.orderRef.trim();
        if (!sessionToken || sessionToken !== bookedRef) {
          throw new BadRequestException(
            `Table ${ctx.table.tableNumber} is booked by order ${bookedRef}. New orders unlock after payment.`,
          );
        }
        continueOrderRef = bookedRef;
      }
    }

    // Same guest after kitchen marked done but before pay: reopen that ticket, keep unique ref.
    if (continueOrderRef) {
      const [prior] = await this.db
        .select()
        .from(popsKitchenTickets)
        .where(
          and(
            eq(popsKitchenTickets.branchId, ctx.table.branchId),
            eq(popsKitchenTickets.orderRef, continueOrderRef),
          ),
        )
        .orderBy(desc(popsKitchenTickets.createdAt))
        .limit(1);
      if (prior) {
        const existingLines = this.parseTicketLines(prior.linesJson);
        const merged = mergeLines(existingLines, lines);
        const ticket = await this.kitchen.updateTicket(ctx.org.id, prior.id, {
          lines: merged,
          notes,
          priority: "priority",
          status: prior.status === "done" ? "new" : this.asKitchenStatus(prior.status),
        });

        const [held] = await this.db
          .select({ id: popsBills.id, linesJson: popsBills.linesJson })
          .from(popsBills)
          .where(
            and(
              eq(popsBills.branchId, ctx.table.branchId),
              eq(popsBills.orderRef, continueOrderRef),
              eq(popsBills.status, "held"),
            ),
          )
          .limit(1);

        let totalPkr = 0;
        if (held) {
          const prev = this.parseTicketLines(held.linesJson);
          const bill = await this.billing.updateBill(ctx.org.id, held.id, {
            lines: mergeLines(prev, lines).map((l) => ({
              label: l.label,
              qty: l.qty,
              unitPrice: l.unitPrice ?? 0,
            })),
            notes,
          });
          totalPkr = bill.total;
        } else {
          const bill = await this.billing.createBill(ctx.org.id, {
            branchCode: ctx.branch.code,
            orderRef: continueOrderRef,
            tableLabel: stationLabel,
            lines: merged.map((l) => ({
              label: l.label,
              qty: l.qty,
              unitPrice: l.unitPrice ?? 0,
            })),
            notes,
            status: "held",
          });
          totalPkr = bill.total;
        }

        return {
          guestOrderToken: continueOrderRef,
          orderRef: continueOrderRef,
          tableNumber: ctx.table.tableNumber,
          orderMode,
          priority: "priority",
          totalPkr,
          kitchenStatus: this.asKitchenStatus(ticket.status),
        };
      }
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
      orderMode,
      priority: "normal",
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
    const station = ticket.stationLabel.trim();
    const orderMode = /^takeaway/i.test(station) ? ("takeaway" as const) : ("dine-in" as const);
    const tableNumber =
      station.match(/table\s+(.+)$/i)?.[1]?.trim() ||
      station.replace(/^table\s+/i, "").trim() ||
      station;
    const priority = ticket.priority === "priority" ? ("priority" as const) : ("normal" as const);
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
    const rawNotes = (bill?.notes ?? "").trim();
    const notes =
      rawNotes
        .replace(/^\[Guest QR\]\s*/i, "")
        .replace(/^\[(Dine-in|Takeaway)\]\s*/i, "")
        .trim() || null;

    const staffCall = await this.latestOpenStaffCall(ticket.branchId, tableNumber);

    return {
      guestOrderToken: token,
      orderRef: token,
      tableNumber,
      orderMode,
      priority,
      status,
      statusLabel: STATUS_LABELS[status] ?? status,
      totalPkr,
      createdAt: ticket.createdAt.toISOString(),
      readyHint:
        status === "cooking"
          ? "Usually ready in 15–25 minutes"
          : status === "ready"
            ? orderMode === "takeaway"
              ? "Ready for pickup — waiter will mark Delivered"
              : "Ready — waiter will bring it and mark Delivered"
            : status === "new"
              ? "Kitchen will start shortly"
              : status === "done"
                ? "Delivered to your table"
                : null,
      lines,
      notes,
      billStatus,
      paid: billStatus === "completed",
      payments,
      staffCall,
    };
  }

  private async latestOpenStaffCall(branchId: string, tableNumber: string) {
    await this.ensureServiceRequestColumns();
    const want = tableNumber.trim().toLowerCase();
    const rows = await this.db
      .select()
      .from(popsGuestServiceRequests)
      .where(
        and(
          eq(popsGuestServiceRequests.branchId, branchId),
          inArray(popsGuestServiceRequests.status, ["open", "acked"]),
        ),
      )
      .orderBy(desc(popsGuestServiceRequests.createdAt))
      .limit(40);
    const hit = rows.find((r) => r.tableNumber.trim().toLowerCase() === want);
    if (!hit) return null;
    const kind: "request_bill" | "water" | "help" | "call_waiter" =
      hit.kind === "request_bill" ||
      hit.kind === "water" ||
      hit.kind === "help" ||
      hit.kind === "call_waiter"
        ? hit.kind
        : "call_waiter";
    const status = hit.status === "acked" ? ("acked" as const) : ("open" as const);
    return {
      id: hit.id,
      kind,
      status,
      note: hit.note,
      createdAt: hit.createdAt.toISOString(),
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
      const collectNote = `Guest pay plan: ${planText}${note ? ` · ${note}` : ""}`;
      // Payment collect request (shows as “ready to pay”) + waiter call so floor gets the same ping.
      await this.recordServiceRequest({
        organizationId: ctx.org.id,
        branchId: ctx.table.branchId,
        tableId: ctx.table.id,
        tableNumber: ctx.table.tableNumber,
        kind: "request_bill",
        note: collectNote,
      });
      await this.recordServiceRequest({
        organizationId: ctx.org.id,
        branchId: ctx.table.branchId,
        tableId: ctx.table.id,
        tableNumber: ctx.table.tableNumber,
        kind: "call_waiter",
        note: `Please collect payment · ${planText}${note ? ` · ${note}` : ""}`,
      });
      return {
        ok: true,
        action: "request_staff",
        paid: false,
        totalPkr: bill.totalPkr,
        payments,
        message:
          "Waiter called to collect your payment. Staff will come to the table with your plan.",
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
    await this.recordServiceRequest({
      organizationId: ctx.org.id,
      branchId: ctx.table.branchId,
      tableId: ctx.table.id,
      tableNumber: ctx.table.tableNumber,
      kind: "request_bill",
      note: `Guest settled: ${planText}${note ? ` · ${note}` : ""}`,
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
    const id = await this.recordServiceRequest({
      organizationId: ctx.org.id,
      branchId: ctx.table.branchId,
      tableId: ctx.table.id,
      tableNumber: ctx.table.tableNumber,
      kind: input.kind ?? "call_waiter",
      note: input.note?.trim() || null,
    });
    return { ok: true, id };
  }

  async listServiceRequests(
    organizationId: string,
    branchCode: string,
  ): Promise<GuestStaffServiceRequest[]> {
    await this.ensureServiceRequestColumns();
    const code = branchCode.trim();
    if (!code) throw new BadRequestException("branchCode is required");
    const [branch] = await this.db
      .select({ id: popsBranches.id })
      .from(popsBranches)
      .where(and(eq(popsBranches.organizationId, organizationId), eq(popsBranches.code, code)))
      .limit(1);
    if (!branch) throw new NotFoundException("Branch not found");

    const rows = await this.db
      .select()
      .from(popsGuestServiceRequests)
      .where(
        and(
          eq(popsGuestServiceRequests.organizationId, organizationId),
          eq(popsGuestServiceRequests.branchId, branch.id),
          inArray(popsGuestServiceRequests.status, ["open", "acked"]),
        ),
      )
      .orderBy(desc(popsGuestServiceRequests.createdAt))
      .limit(80);

    return rows.map((row) => this.mapStaffServiceRequest(row));
  }

  async updateServiceRequest(
    organizationId: string,
    requestId: string,
    input: UpdateGuestStaffServiceRequest,
  ): Promise<GuestStaffServiceRequest> {
    await this.ensureServiceRequestColumns();
    const [existing] = await this.db
      .select()
      .from(popsGuestServiceRequests)
      .where(
        and(
          eq(popsGuestServiceRequests.id, requestId),
          eq(popsGuestServiceRequests.organizationId, organizationId),
        ),
      )
      .limit(1);
    if (!existing) throw new NotFoundException("Service request not found");

    const now = new Date();
    const [row] = await this.db
      .update(popsGuestServiceRequests)
      .set({
        status: input.status,
        acknowledgedAt:
          input.status === "acked" || input.status === "done"
            ? existing.acknowledgedAt ?? now
            : existing.acknowledgedAt,
        resolvedAt: input.status === "done" ? now : existing.resolvedAt,
      })
      .where(eq(popsGuestServiceRequests.id, requestId))
      .returning();
    if (!row) throw new NotFoundException("Service request not found");
    return this.mapStaffServiceRequest(row);
  }

  private mapStaffServiceRequest(
    row: typeof popsGuestServiceRequests.$inferSelect,
  ): GuestStaffServiceRequest {
    const kind =
      row.kind === "request_bill" || row.kind === "water" || row.kind === "help"
        ? row.kind
        : "call_waiter";
    const status = row.status === "acked" || row.status === "done" ? row.status : "open";
    const routeTarget = row.routeTarget === "waiter" ? "waiter" : "system";
    return {
      id: row.id,
      tableId: row.tableId,
      tableNumber: row.tableNumber,
      kind,
      note: row.note,
      status,
      routeTarget,
      assignedWaiterId: row.assignedWaiterId ?? null,
      assignedWaiterName: row.assignedWaiterName ?? null,
      createdAt: row.createdAt.toISOString(),
      acknowledgedAt: row.acknowledgedAt?.toISOString() ?? null,
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
    };
  }

  private async recordServiceRequest(input: {
    organizationId: string;
    branchId: string;
    tableId: string;
    tableNumber: string;
    kind: string;
    note: string | null;
  }): Promise<string> {
    await this.ensureServiceRequestColumns();
    const assignee = await this.resolveTableWaiter(input.branchId, input.tableNumber);
    const [row] = await this.db
      .insert(popsGuestServiceRequests)
      .values({
        organizationId: input.organizationId,
        branchId: input.branchId,
        tableId: input.tableId,
        tableNumber: input.tableNumber,
        kind: input.kind,
        note: input.note,
        status: "open",
        assignedWaiterId: assignee?.id ?? null,
        assignedWaiterName: assignee?.name ?? null,
        routeTarget: assignee ? "waiter" : "system",
      })
      .returning({ id: popsGuestServiceRequests.id });
    if (!row) throw new BadRequestException("Could not create service request");
    return row.id;
  }

  /** Prefer open KOT creator, else held-bill waiter for this table. */
  private async resolveTableWaiter(
    branchId: string,
    tableNumber: string,
  ): Promise<{ id: string; name: string } | null> {
    const stationLabel = dineInTableLabel(tableNumber);
    const want = stationLabel.trim().replace(/\s+/g, " ").toLowerCase();

    const openTickets = await this.db
      .select({
        createdByUserId: popsKitchenTickets.createdByUserId,
        createdByName: popsKitchenTickets.createdByName,
        stationLabel: popsKitchenTickets.stationLabel,
      })
      .from(popsKitchenTickets)
      .where(and(eq(popsKitchenTickets.branchId, branchId), ne(popsKitchenTickets.status, "done")))
      .orderBy(desc(popsKitchenTickets.createdAt))
      .limit(40);

    const ticket = openTickets.find(
      (t) => t.stationLabel.trim().replace(/\s+/g, " ").toLowerCase() === want,
    );
    if (ticket?.createdByUserId) {
      return {
        id: ticket.createdByUserId,
        name: ticket.createdByName?.trim() || "Waiter",
      };
    }

    const heldBills = await this.db
      .select({
        waiterId: popsBills.waiterId,
        waiterName: popsBills.waiterName,
        tableLabel: popsBills.tableLabel,
      })
      .from(popsBills)
      .where(and(eq(popsBills.branchId, branchId), eq(popsBills.status, "held")))
      .orderBy(desc(popsBills.createdAt))
      .limit(40);

    const bill = heldBills.find(
      (b) => b.tableLabel.trim().replace(/\s+/g, " ").toLowerCase() === want,
    );
    if (bill?.waiterId) {
      return {
        id: bill.waiterId,
        name: bill.waiterName?.trim() || "Waiter",
      };
    }

    return null;
  }

  private serviceColumnsReady = false;

  private async ensureServiceRequestColumns(): Promise<void> {
    if (this.serviceColumnsReady) return;
    try {
      await this.db.execute(
        sql`ALTER TABLE pops_guest_service_requests ADD COLUMN IF NOT EXISTS assigned_waiter_id uuid`,
      );
      await this.db.execute(
        sql`ALTER TABLE pops_guest_service_requests ADD COLUMN IF NOT EXISTS assigned_waiter_name text`,
      );
      await this.db.execute(
        sql`ALTER TABLE pops_guest_service_requests ADD COLUMN IF NOT EXISTS route_target text NOT NULL DEFAULT 'system'`,
      );
      await this.db.execute(
        sql`ALTER TABLE pops_guest_service_requests ADD COLUMN IF NOT EXISTS acknowledged_at timestamptz`,
      );
      await this.db.execute(
        sql`ALTER TABLE pops_guest_service_requests ADD COLUMN IF NOT EXISTS resolved_at timestamptz`,
      );
      this.serviceColumnsReady = true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/already exists|duplicate/i.test(msg)) {
        // Table may not exist yet on brand-new DBs — insert will surface that.
        this.serviceColumnsReady = true;
      }
    }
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
