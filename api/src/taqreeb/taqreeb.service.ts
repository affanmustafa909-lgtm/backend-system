import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  createTaqreebAttendanceSchema,
  createTaqreebBookingSchema,
  createTaqreebCommunicationSchema,
  createTaqreebCustomerSchema,
  createTaqreebEmployeeSchema,
  createTaqreebExpenseSchema,
  createTaqreebHallSchema,
  createTaqreebInvoiceSchema,
  createTaqreebLeaveSchema,
  createTaqreebPaymentSchema,
  createTaqreebPayrollSchema,
  createTaqreebDayMarkSchema,
  createTaqreebKitchenTicketSchema,
  createTaqreebPerformanceSchema,
  createTaqreebPosItemSchema,
  createTaqreebPosSaleSchema,
  sendTaqreebNotificationSchema,
  updateTaqreebBookingSchema,
  updateTaqreebCustomerSchema,
  updateTaqreebEmployeeSchema,
  updateTaqreebExpenseSchema,
  updateTaqreebHallSchema,
  updateTaqreebKitchenTicketSchema,
  updateTaqreebPaymentSchema,
  updateTaqreebPosItemSchema,
  type CreateTaqreebAttendance,
  type CreateTaqreebBooking,
  type CreateTaqreebCommunication,
  type CreateTaqreebCustomer,
  type CreateTaqreebDayMark,
  type CreateTaqreebEmployee,
  type CreateTaqreebExpense,
  type CreateTaqreebHall,
  type CreateTaqreebInvoice,
  type CreateTaqreebKitchenTicket,
  type CreateTaqreebLeave,
  type CreateTaqreebPayment,
  type CreateTaqreebPayroll,
  type CreateTaqreebPerformance,
  type CreateTaqreebPosItem,
  type CreateTaqreebPosSale,
  type UpdateTaqreebKitchenTicket,
  type UpdateTaqreebPosItem,
} from "@platform/contracts";
import {
  taqreebAttendance,
  taqreebBookings,
  taqreebCommunications,
  taqreebCustomers,
  taqreebDayMarks,
  taqreebEmployees,
  taqreebExpenses,
  taqreebHalls,
  taqreebInvoices,
  taqreebKitchenTickets,
  taqreebLeave,
  taqreebNotifications,
  taqreebPayments,
  taqreebPayroll,
  taqreebPerformance,
  taqreebPosItems,
  taqreebPosSaleLines,
  taqreebPosSales,
  type PlatformPgDb,
} from "@platform/database-pg";
import { SQL, and, desc, eq, gt, gte, like, lt, lte, ne, sql } from "drizzle-orm";
import { DRIZZLE } from "../drizzle/drizzle.tokens";
import { dispatchTaqreebNotification } from "./taqreeb-notify.adapter";

function iso(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  return d instanceof Date ? d.toISOString() : String(d);
}

function num(v: string | number | null | undefined): number {
  if (v == null) return 0;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

const AI_INTENTS = [
  "hall_overview",
  "bookings_today",
  "upcoming_events",
  "revenue_collections",
  "hall_availability",
  "expense_summary",
  "staff_attendance",
  "profit_cashflow",
] as const;

type AiIntent = (typeof AI_INTENTS)[number];

@Injectable()
export class TaqreebService {
  constructor(@Inject(DRIZZLE) private readonly db: PlatformPgDb) {}

  // ── Dashboard ────────────────────────────────────────────

  async getDashboard(organizationId: string, branchId?: string) {
    const hallConds: SQL[] = [eq(taqreebHalls.organizationId, organizationId)];
    if (branchId) hallConds.push(eq(taqreebHalls.branchId, branchId));

    const bookingConds: SQL[] = [eq(taqreebBookings.organizationId, organizationId)];
    if (branchId) bookingConds.push(eq(taqreebBookings.branchId, branchId));

    const [halls, customers, bookings, paymentsSum, expensesSum] = await Promise.all([
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(taqreebHalls)
        .where(and(...hallConds)),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(taqreebCustomers)
        .where(eq(taqreebCustomers.organizationId, organizationId)),
      this.db
        .select({
          total: sql<number>`count(*)::int`,
          confirmed: sql<number>`count(*) filter (where ${taqreebBookings.status} = 'confirmed')::int`,
          inquiry: sql<number>`count(*) filter (where ${taqreebBookings.status} = 'inquiry')::int`,
        })
        .from(taqreebBookings)
        .where(and(...bookingConds)),
      this.db
        .select({ total: sql<string>`coalesce(sum(${taqreebPayments.amountPkr}), 0)` })
        .from(taqreebPayments)
        .where(eq(taqreebPayments.organizationId, organizationId)),
      this.db
        .select({ total: sql<string>`coalesce(sum(${taqreebExpenses.amountPkr}), 0)` })
        .from(taqreebExpenses)
        .where(eq(taqreebExpenses.organizationId, organizationId)),
    ]);

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayEnd = new Date();
    todayEnd.setHours(23, 59, 59, 999);

    const [todayBookings] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(taqreebBookings)
      .where(
        and(
          ...bookingConds,
          gte(taqreebBookings.startsAt, todayStart),
          lte(taqreebBookings.startsAt, todayEnd),
          ne(taqreebBookings.status, "cancelled"),
        ),
      );

    const now = new Date();
    const [upcomingRow] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(taqreebBookings)
      .where(
        and(
          ...bookingConds,
          gte(taqreebBookings.startsAt, now),
          ne(taqreebBookings.status, "cancelled"),
        ),
      );

    const [activeHallsRow] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(taqreebHalls)
      .where(and(...hallConds, eq(taqreebHalls.active, true)));

    const [pendingPay] = await this.db
      .select({ total: sql<string>`coalesce(sum(${taqreebPayments.amountPkr}), 0)` })
      .from(taqreebPayments)
      .where(
        and(
          eq(taqreebPayments.organizationId, organizationId),
          sql`${taqreebPayments.status} in ('pending', 'partial')`,
        ),
      );

    const hallRows = await this.listHalls(organizationId, branchId);
    const recentBookings = await this.listBookings(organizationId, {
      branchId,
      from: undefined,
      to: undefined,
    });

    const paymentsPkr = num(paymentsSum[0]?.total);
    const expensesPkr = num(expensesSum[0]?.total);

    return {
      halls: halls[0]?.count ?? 0,
      hallCount: halls[0]?.count ?? 0,
      activeHalls: activeHallsRow?.count ?? 0,
      customers: customers[0]?.count ?? 0,
      bookingsTotal: bookings[0]?.total ?? 0,
      bookingCount: bookings[0]?.total ?? 0,
      bookingsConfirmed: bookings[0]?.confirmed ?? 0,
      confirmedCount: bookings[0]?.confirmed ?? 0,
      bookingsInquiry: bookings[0]?.inquiry ?? 0,
      bookingsToday: todayBookings?.count ?? 0,
      upcomingCount: upcomingRow?.count ?? 0,
      paymentsPkr,
      collectedPkr: paymentsPkr,
      revenuePkr: paymentsPkr,
      pendingPkr: num(pendingPay?.total),
      expensesPkr,
      expensePkr: expensesPkr,
      profitPkr: paymentsPkr - expensesPkr,
      hallsList: hallRows,
      recentBookings: recentBookings.slice(0, 12),
    };
  }

  // ── Halls ────────────────────────────────────────────────

  async listHalls(organizationId: string, branchId?: string) {
    const conds: SQL[] = [eq(taqreebHalls.organizationId, organizationId)];
    if (branchId) conds.push(eq(taqreebHalls.branchId, branchId));
    const rows = await this.db
      .select()
      .from(taqreebHalls)
      .where(and(...conds))
      .orderBy(desc(taqreebHalls.createdAt));
    return rows.map((r) => this.mapHall(r));
  }

  async createHall(organizationId: string, input: CreateTaqreebHall) {
    const data = createTaqreebHallSchema.parse(input);
    const [row] = await this.db
      .insert(taqreebHalls)
      .values({
        organizationId,
        branchId: data.branchId ?? null,
        name: data.name,
        capacity: data.capacity ?? 0,
        ratePkr: String(data.ratePkr ?? 0),
        active: data.active ?? true,
        notes: data.notes ?? null,
      })
      .returning();
    if (!row) throw new BadRequestException("Failed to create hall");
    return this.mapHall(row);
  }

  async updateHall(organizationId: string, id: string, input: unknown) {
    const data = updateTaqreebHallSchema.parse(input);
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (data.branchId !== undefined) patch.branchId = data.branchId;
    if (data.name !== undefined) patch.name = data.name;
    if (data.capacity !== undefined) patch.capacity = data.capacity;
    if (data.ratePkr !== undefined) patch.ratePkr = String(data.ratePkr);
    if (data.active !== undefined) patch.active = data.active;
    if (data.notes !== undefined) patch.notes = data.notes;
    const [row] = await this.db
      .update(taqreebHalls)
      .set(patch)
      .where(and(eq(taqreebHalls.id, id), eq(taqreebHalls.organizationId, organizationId)))
      .returning();
    if (!row) throw new NotFoundException("Hall not found");
    return this.mapHall(row);
  }

  async deleteHall(organizationId: string, id: string) {
    const [row] = await this.db
      .delete(taqreebHalls)
      .where(and(eq(taqreebHalls.id, id), eq(taqreebHalls.organizationId, organizationId)))
      .returning({ id: taqreebHalls.id });
    if (!row) throw new NotFoundException("Hall not found");
    return { deleted: true, id: row.id };
  }

  // ── Customers ──────────────────────────────────────────

  async listCustomers(organizationId: string) {
    const rows = await this.db
      .select()
      .from(taqreebCustomers)
      .where(eq(taqreebCustomers.organizationId, organizationId))
      .orderBy(desc(taqreebCustomers.createdAt));
    return rows.map((r) => this.mapCustomer(r));
  }

  async createCustomer(organizationId: string, input: CreateTaqreebCustomer) {
    const data = createTaqreebCustomerSchema.parse(input);
    const email = data.email === "" ? null : (data.email ?? null);
    const [row] = await this.db
      .insert(taqreebCustomers)
      .values({
        organizationId,
        name: data.name,
        phone: data.phone ?? null,
        email,
        preferences: data.preferences ?? null,
        notes: data.notes ?? null,
      })
      .returning();
    if (!row) throw new BadRequestException("Failed to create customer");
    return this.mapCustomer(row);
  }

  async updateCustomer(organizationId: string, id: string, input: unknown) {
    const data = updateTaqreebCustomerSchema.parse(input);
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (data.name !== undefined) patch.name = data.name;
    if (data.phone !== undefined) patch.phone = data.phone;
    if (data.email !== undefined) patch.email = data.email === "" ? null : data.email;
    if (data.preferences !== undefined) patch.preferences = data.preferences;
    if (data.notes !== undefined) patch.notes = data.notes;
    const [row] = await this.db
      .update(taqreebCustomers)
      .set(patch)
      .where(and(eq(taqreebCustomers.id, id), eq(taqreebCustomers.organizationId, organizationId)))
      .returning();
    if (!row) throw new NotFoundException("Customer not found");
    return this.mapCustomer(row);
  }

  async deleteCustomer(organizationId: string, id: string) {
    const [row] = await this.db
      .delete(taqreebCustomers)
      .where(and(eq(taqreebCustomers.id, id), eq(taqreebCustomers.organizationId, organizationId)))
      .returning({ id: taqreebCustomers.id });
    if (!row) throw new NotFoundException("Customer not found");
    return { deleted: true, id: row.id };
  }

  // ── Bookings ─────────────────────────────────────────────

  private parseBookingTimes(startsAt: string, endsAt: string) {
    const start = new Date(startsAt);
    const end = new Date(endsAt);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new BadRequestException("Invalid startsAt or endsAt");
    }
    if (end <= start) throw new BadRequestException("endsAt must be after startsAt");
    return { start, end };
  }

  private async assertNoHallOverlap(
    organizationId: string,
    hallId: string,
    startsAt: Date,
    endsAt: Date,
    excludeBookingId?: string,
  ) {
    const conds: SQL[] = [
      eq(taqreebBookings.organizationId, organizationId),
      eq(taqreebBookings.hallId, hallId),
      ne(taqreebBookings.status, "cancelled"),
      lt(taqreebBookings.startsAt, endsAt),
      gt(taqreebBookings.endsAt, startsAt),
    ];
    if (excludeBookingId) conds.push(ne(taqreebBookings.id, excludeBookingId));
    const [conflict] = await this.db
      .select({ id: taqreebBookings.id })
      .from(taqreebBookings)
      .where(and(...conds))
      .limit(1);
    if (conflict) {
      throw new ConflictException("Hall is already booked for the selected time");
    }
  }

  async listBookings(
    organizationId: string,
    opts: {
      branchId?: string;
      hallId?: string;
      status?: string;
      from?: string;
      to?: string;
    },
  ) {
    const conds: SQL[] = [eq(taqreebBookings.organizationId, organizationId)];
    if (opts.branchId) conds.push(eq(taqreebBookings.branchId, opts.branchId));
    if (opts.hallId) conds.push(eq(taqreebBookings.hallId, opts.hallId));
    if (opts.status) conds.push(eq(taqreebBookings.status, opts.status));
    if (opts.from) {
      const from = new Date(opts.from);
      if (!Number.isNaN(from.getTime())) conds.push(gte(taqreebBookings.startsAt, from));
    }
    if (opts.to) {
      const to = new Date(opts.to);
      if (!Number.isNaN(to.getTime())) conds.push(lte(taqreebBookings.endsAt, to));
    }
    const rows = await this.db
      .select()
      .from(taqreebBookings)
      .where(and(...conds))
      .orderBy(desc(taqreebBookings.startsAt));
    return rows.map((r) => this.mapBooking(r));
  }

  async getBooking(organizationId: string, id: string) {
    const [row] = await this.db
      .select()
      .from(taqreebBookings)
      .where(and(eq(taqreebBookings.id, id), eq(taqreebBookings.organizationId, organizationId)))
      .limit(1);
    if (!row) throw new NotFoundException("Booking not found");
    return this.mapBooking(row);
  }

  async createBooking(organizationId: string, input: CreateTaqreebBooking) {
    const data = createTaqreebBookingSchema.parse(input);
    const { start, end } = this.parseBookingTimes(data.startsAt, data.endsAt);
    if (data.status !== "cancelled") {
      await this.assertNoHallOverlap(organizationId, data.hallId, start, end);
    }
    const [row] = await this.db
      .insert(taqreebBookings)
      .values({
        organizationId,
        branchId: data.branchId ?? null,
        hallId: data.hallId,
        customerId: data.customerId,
        title: data.title,
        startsAt: start,
        endsAt: end,
        guestCount: data.guestCount ?? 0,
        packageName: data.packageName ?? null,
        packageAmountPkr: String(data.packageAmountPkr ?? 0),
        status: data.status ?? "inquiry",
        notes: data.notes ?? null,
      })
      .returning();
    if (!row) throw new BadRequestException("Failed to create booking");
    return this.mapBooking(row);
  }

  async updateBooking(organizationId: string, id: string, input: unknown) {
    const data = updateTaqreebBookingSchema.parse(input);
    const existing = await this.getBooking(organizationId, id);
    const hallId = data.hallId ?? existing.hallId;
    const startsAtStr = data.startsAt ?? existing.startsAt;
    const endsAtStr = data.endsAt ?? existing.endsAt;
    const status = data.status ?? existing.status;
    if (!startsAtStr || !endsAtStr) throw new BadRequestException("Booking times required");
    const { start, end } = this.parseBookingTimes(startsAtStr, endsAtStr);
    if (status !== "cancelled") {
      await this.assertNoHallOverlap(organizationId, hallId, start, end, id);
    }
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (data.branchId !== undefined) patch.branchId = data.branchId;
    if (data.hallId !== undefined) patch.hallId = data.hallId;
    if (data.customerId !== undefined) patch.customerId = data.customerId;
    if (data.title !== undefined) patch.title = data.title;
    if (data.startsAt !== undefined) patch.startsAt = start;
    if (data.endsAt !== undefined) patch.endsAt = end;
    if (data.guestCount !== undefined) patch.guestCount = data.guestCount;
    if (data.packageName !== undefined) patch.packageName = data.packageName;
    if (data.packageAmountPkr !== undefined) patch.packageAmountPkr = String(data.packageAmountPkr);
    if (data.status !== undefined) patch.status = data.status;
    if (data.notes !== undefined) patch.notes = data.notes;
    const [row] = await this.db
      .update(taqreebBookings)
      .set(patch)
      .where(and(eq(taqreebBookings.id, id), eq(taqreebBookings.organizationId, organizationId)))
      .returning();
    if (!row) throw new NotFoundException("Booking not found");
    return this.mapBooking(row);
  }

  // ── Schedule & availability ──────────────────────────────

  async getSchedule(
    organizationId: string,
    opts: { from: string; to: string; hallId?: string },
  ) {
    const halls = await this.listHalls(organizationId);
    const filteredHalls = opts.hallId ? halls.filter((h) => h.id === opts.hallId) : halls;
    const bookings = await this.listBookings(organizationId, {
      hallId: opts.hallId,
      from: opts.from,
      to: opts.to,
    });
    const byHall = new Map<string, typeof bookings>();
    for (const b of bookings) {
      const list = byHall.get(b.hallId) ?? [];
      list.push(b);
      byHall.set(b.hallId, list);
    }
    return filteredHalls.map((h) => ({
      hallId: h.id,
      hallName: h.name,
      bookings: byHall.get(h.id) ?? [],
    }));
  }

  async checkAvailability(
    organizationId: string,
    opts: {
      hallId: string;
      startsAt: string;
      endsAt: string;
      excludeBookingId?: string;
    },
  ) {
    const { start, end } = this.parseBookingTimes(opts.startsAt, opts.endsAt);
    const conds: SQL[] = [
      eq(taqreebBookings.organizationId, organizationId),
      eq(taqreebBookings.hallId, opts.hallId),
      ne(taqreebBookings.status, "cancelled"),
      lt(taqreebBookings.startsAt, end),
      gt(taqreebBookings.endsAt, start),
    ];
    if (opts.excludeBookingId) conds.push(ne(taqreebBookings.id, opts.excludeBookingId));
    const conflicts = await this.db
      .select()
      .from(taqreebBookings)
      .where(and(...conds))
      .orderBy(taqreebBookings.startsAt);
    return {
      available: conflicts.length === 0,
      hallId: opts.hallId,
      startsAt: start.toISOString(),
      endsAt: end.toISOString(),
      conflicts: conflicts.map((r) => this.mapBooking(r)),
    };
  }

  // ── Payments & expenses ──────────────────────────────────

  async listPayments(organizationId: string, bookingId?: string) {
    const conds: SQL[] = [eq(taqreebPayments.organizationId, organizationId)];
    if (bookingId) conds.push(eq(taqreebPayments.bookingId, bookingId));
    const rows = await this.db
      .select()
      .from(taqreebPayments)
      .where(and(...conds))
      .orderBy(desc(taqreebPayments.createdAt));
    return rows.map((r) => this.mapPayment(r));
  }

  async createPayment(organizationId: string, input: CreateTaqreebPayment) {
    const data = createTaqreebPaymentSchema.parse(input);
    await this.getBooking(organizationId, data.bookingId);
    const [row] = await this.db
      .insert(taqreebPayments)
      .values({
        organizationId,
        bookingId: data.bookingId,
        amountPkr: String(data.amountPkr),
        method: data.method ?? "cash",
        status: data.status ?? "paid",
        dueDate: data.dueDate ?? null,
        note: data.note ?? null,
      })
      .returning();
    if (!row) throw new BadRequestException("Failed to record payment");
    return this.mapPayment(row);
  }

  async updatePayment(organizationId: string, id: string, input: unknown) {
    const data = updateTaqreebPaymentSchema.parse(input);
    const patch: Record<string, unknown> = {};
    if (data.amountPkr !== undefined) patch.amountPkr = String(data.amountPkr);
    if (data.status !== undefined) patch.status = data.status;
    if (data.note !== undefined) patch.note = data.note;
    const [row] = await this.db
      .update(taqreebPayments)
      .set(patch)
      .where(and(eq(taqreebPayments.id, id), eq(taqreebPayments.organizationId, organizationId)))
      .returning();
    if (!row) throw new NotFoundException("Payment not found");
    return this.mapPayment(row);
  }

  async listExpenses(
    organizationId: string,
    opts: { bookingId?: string; branchId?: string },
  ) {
    const conds: SQL[] = [eq(taqreebExpenses.organizationId, organizationId)];
    if (opts.bookingId) conds.push(eq(taqreebExpenses.bookingId, opts.bookingId));
    if (opts.branchId) conds.push(eq(taqreebExpenses.branchId, opts.branchId));
    const rows = await this.db
      .select()
      .from(taqreebExpenses)
      .where(and(...conds))
      .orderBy(desc(taqreebExpenses.createdAt));
    return rows.map((r) => this.mapExpense(r));
  }

  async createExpense(organizationId: string, input: CreateTaqreebExpense) {
    const data = createTaqreebExpenseSchema.parse(input);
    if (data.bookingId) await this.getBooking(organizationId, data.bookingId);
    const [row] = await this.db
      .insert(taqreebExpenses)
      .values({
        organizationId,
        branchId: data.branchId ?? null,
        bookingId: data.bookingId ?? null,
        category: data.category,
        amountPkr: String(data.amountPkr),
        expenseDate: data.expenseDate ?? null,
        receiptUrl: data.receiptUrl ?? null,
        note: data.note ?? null,
      })
      .returning();
    if (!row) throw new BadRequestException("Failed to create expense");
    return this.mapExpense(row);
  }

  async updateExpense(organizationId: string, id: string, input: unknown) {
    const data = updateTaqreebExpenseSchema.parse(input);
    const patch: Record<string, unknown> = {};
    if (data.category !== undefined) patch.category = data.category;
    if (data.amountPkr !== undefined) patch.amountPkr = String(data.amountPkr);
    if (data.note !== undefined) patch.note = data.note;
    const [row] = await this.db
      .update(taqreebExpenses)
      .set(patch)
      .where(and(eq(taqreebExpenses.id, id), eq(taqreebExpenses.organizationId, organizationId)))
      .returning();
    if (!row) throw new NotFoundException("Expense not found");
    return this.mapExpense(row);
  }

  // ── Invoices ─────────────────────────────────────────────

  private async nextInvoiceNo(organizationId: string): Promise<string> {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    const prefix = `TQ-${y}${m}${d}-`;
    const rows = await this.db
      .select({ invoiceNo: taqreebInvoices.invoiceNo })
      .from(taqreebInvoices)
      .where(
        and(
          eq(taqreebInvoices.organizationId, organizationId),
          like(taqreebInvoices.invoiceNo, `${prefix}%`),
        ),
      )
      .orderBy(desc(taqreebInvoices.invoiceNo))
      .limit(1);
    let seq = 1;
    const last = rows[0]?.invoiceNo;
    if (last) {
      const part = last.slice(prefix.length);
      const parsed = Number.parseInt(part, 10);
      if (Number.isFinite(parsed)) seq = parsed + 1;
    }
    return `${prefix}${String(seq).padStart(4, "0")}`;
  }

  async listInvoices(organizationId: string, bookingId?: string) {
    const conds: SQL[] = [eq(taqreebInvoices.organizationId, organizationId)];
    if (bookingId) conds.push(eq(taqreebInvoices.bookingId, bookingId));
    const rows = await this.db
      .select()
      .from(taqreebInvoices)
      .where(and(...conds))
      .orderBy(desc(taqreebInvoices.createdAt));
    return rows.map((r) => this.mapInvoice(r));
  }

  async getInvoice(organizationId: string, id: string) {
    const [row] = await this.db
      .select()
      .from(taqreebInvoices)
      .where(and(eq(taqreebInvoices.id, id), eq(taqreebInvoices.organizationId, organizationId)))
      .limit(1);
    if (!row) throw new NotFoundException("Invoice not found");
    return this.mapInvoice(row);
  }

  async createInvoice(organizationId: string, input: CreateTaqreebInvoice) {
    const data = createTaqreebInvoiceSchema.parse(input);
    const booking = await this.getBooking(organizationId, data.bookingId);
    const payRows = await this.db
      .select({ total: sql<string>`coalesce(sum(${taqreebPayments.amountPkr}), 0)` })
      .from(taqreebPayments)
      .where(
        and(
          eq(taqreebPayments.organizationId, organizationId),
          eq(taqreebPayments.bookingId, data.bookingId),
        ),
      );
    const paidPkr = num(payRows[0]?.total);
    const totalPkr = booking.packageAmountPkr;
    const invoiceNo = await this.nextInvoiceNo(organizationId);
    const [row] = await this.db
      .insert(taqreebInvoices)
      .values({
        organizationId,
        bookingId: data.bookingId,
        invoiceNo,
        totalPkr: String(totalPkr),
        paidPkr: String(paidPkr),
        linesJson: JSON.stringify([
          {
            label: booking.packageName || booking.title,
            amountPkr: totalPkr,
          },
        ]),
        note: data.note ?? null,
      })
      .returning();
    if (!row) throw new BadRequestException("Failed to create invoice");
    return this.mapInvoice(row);
  }

  // ── Reports ──────────────────────────────────────────────

  private paymentDateFilter(from?: string, to?: string): SQL[] {
    const conds: SQL[] = [];
    if (from) {
      const d = new Date(from);
      if (!Number.isNaN(d.getTime())) conds.push(gte(taqreebPayments.createdAt, d));
    }
    if (to) {
      const d = new Date(to);
      if (!Number.isNaN(d.getTime())) conds.push(lte(taqreebPayments.createdAt, d));
    }
    return conds;
  }

  private expenseDateFilter(from?: string, to?: string): SQL[] {
    const conds: SQL[] = [];
    if (from) conds.push(gte(taqreebExpenses.expenseDate, from));
    if (to) conds.push(lte(taqreebExpenses.expenseDate, to));
    return conds;
  }

  async reportProfit(organizationId: string, from?: string, to?: string) {
    const payConds = [eq(taqreebPayments.organizationId, organizationId), ...this.paymentDateFilter(from, to)];
    const expConds = [eq(taqreebExpenses.organizationId, organizationId), ...this.expenseDateFilter(from, to)];
    const [rev, exp] = await Promise.all([
      this.db
        .select({ total: sql<string>`coalesce(sum(${taqreebPayments.amountPkr}), 0)` })
        .from(taqreebPayments)
        .where(and(...payConds)),
      this.db
        .select({ total: sql<string>`coalesce(sum(${taqreebExpenses.amountPkr}), 0)` })
        .from(taqreebExpenses)
        .where(and(...expConds)),
    ]);
    const revenue = num(rev[0]?.total);
    const expenses = num(exp[0]?.total);
    return { from: from ?? null, to: to ?? null, revenuePkr: revenue, expensesPkr: expenses, profitPkr: revenue - expenses };
  }

  async reportCashflow(organizationId: string, from?: string, to?: string) {
    const payConds = [eq(taqreebPayments.organizationId, organizationId), ...this.paymentDateFilter(from, to)];
    const expConds = [eq(taqreebExpenses.organizationId, organizationId), ...this.expenseDateFilter(from, to)];
    const [inflow, outflow] = await Promise.all([
      this.db
        .select({ total: sql<string>`coalesce(sum(${taqreebPayments.amountPkr}), 0)` })
        .from(taqreebPayments)
        .where(and(...payConds)),
      this.db
        .select({ total: sql<string>`coalesce(sum(${taqreebExpenses.amountPkr}), 0)` })
        .from(taqreebExpenses)
        .where(and(...expConds)),
    ]);
    const inPkr = num(inflow[0]?.total);
    const outPkr = num(outflow[0]?.total);
    return { from: from ?? null, to: to ?? null, inflowPkr: inPkr, outflowPkr: outPkr, netPkr: inPkr - outPkr };
  }

  async reportAnalytics(organizationId: string) {
    const byStatus = await this.db
      .select({
        status: taqreebBookings.status,
        count: sql<number>`count(*)::int`,
      })
      .from(taqreebBookings)
      .where(eq(taqreebBookings.organizationId, organizationId))
      .groupBy(taqreebBookings.status);

    const byHall = await this.db
      .select({
        hallId: taqreebBookings.hallId,
        count: sql<number>`count(*)::int`,
        revenue: sql<string>`coalesce(sum(${taqreebBookings.packageAmountPkr}), 0)`,
      })
      .from(taqreebBookings)
      .where(and(eq(taqreebBookings.organizationId, organizationId), ne(taqreebBookings.status, "cancelled")))
      .groupBy(taqreebBookings.hallId);

    return { bookingsByStatus: byStatus, bookingsByHall: byHall.map((h) => ({ ...h, revenuePkr: num(h.revenue) })) };
  }

  // ── HR ───────────────────────────────────────────────────

  async listEmployees(organizationId: string, branchId?: string) {
    const conds: SQL[] = [eq(taqreebEmployees.organizationId, organizationId)];
    if (branchId) conds.push(eq(taqreebEmployees.branchId, branchId));
    const rows = await this.db
      .select()
      .from(taqreebEmployees)
      .where(and(...conds))
      .orderBy(desc(taqreebEmployees.createdAt));
    return rows.map((r) => this.mapEmployee(r));
  }

  async createEmployee(organizationId: string, input: CreateTaqreebEmployee) {
    const data = createTaqreebEmployeeSchema.parse(input);
    const [row] = await this.db
      .insert(taqreebEmployees)
      .values({
        organizationId,
        branchId: data.branchId ?? null,
        name: data.name,
        jobTitle: data.jobTitle ?? null,
        roleKey: data.roleKey ?? null,
        phone: data.phone ?? null,
        salaryPkr: String(data.salaryPkr ?? 0),
        active: data.active ?? true,
        notes: data.notes ?? null,
      })
      .returning();
    if (!row) throw new BadRequestException("Failed to create employee");
    return this.mapEmployee(row);
  }

  async updateEmployee(organizationId: string, id: string, input: unknown) {
    const data = updateTaqreebEmployeeSchema.parse(input);
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (data.branchId !== undefined) patch.branchId = data.branchId;
    if (data.name !== undefined) patch.name = data.name;
    if (data.jobTitle !== undefined) patch.jobTitle = data.jobTitle;
    if (data.roleKey !== undefined) patch.roleKey = data.roleKey;
    if (data.phone !== undefined) patch.phone = data.phone;
    if (data.salaryPkr !== undefined) patch.salaryPkr = String(data.salaryPkr);
    if (data.active !== undefined) patch.active = data.active;
    if (data.notes !== undefined) patch.notes = data.notes;
    const [row] = await this.db
      .update(taqreebEmployees)
      .set(patch)
      .where(and(eq(taqreebEmployees.id, id), eq(taqreebEmployees.organizationId, organizationId)))
      .returning();
    if (!row) throw new NotFoundException("Employee not found");
    return this.mapEmployee(row);
  }

  async listAttendance(
    organizationId: string,
    opts: { employeeId?: string; from?: string; to?: string },
  ) {
    const conds: SQL[] = [eq(taqreebAttendance.organizationId, organizationId)];
    if (opts.employeeId) conds.push(eq(taqreebAttendance.employeeId, opts.employeeId));
    if (opts.from) conds.push(gte(taqreebAttendance.workDate, opts.from));
    if (opts.to) conds.push(lte(taqreebAttendance.workDate, opts.to));
    const rows = await this.db
      .select()
      .from(taqreebAttendance)
      .where(and(...conds))
      .orderBy(desc(taqreebAttendance.workDate));
    return rows.map((r) => this.mapAttendance(r));
  }

  async createAttendance(organizationId: string, input: CreateTaqreebAttendance) {
    const data = createTaqreebAttendanceSchema.parse(input);
    const [row] = await this.db
      .insert(taqreebAttendance)
      .values({
        organizationId,
        employeeId: data.employeeId,
        workDate: data.workDate,
        status: data.status ?? "present",
        note: data.note ?? null,
      })
      .returning();
    if (!row) throw new BadRequestException("Failed to record attendance");
    return this.mapAttendance(row);
  }

  async listLeave(organizationId: string, employeeId?: string) {
    const conds: SQL[] = [eq(taqreebLeave.organizationId, organizationId)];
    if (employeeId) conds.push(eq(taqreebLeave.employeeId, employeeId));
    const rows = await this.db
      .select()
      .from(taqreebLeave)
      .where(and(...conds))
      .orderBy(desc(taqreebLeave.createdAt));
    return rows.map((r) => this.mapLeave(r));
  }

  async createLeave(organizationId: string, input: CreateTaqreebLeave) {
    const data = createTaqreebLeaveSchema.parse(input);
    const [row] = await this.db
      .insert(taqreebLeave)
      .values({
        organizationId,
        employeeId: data.employeeId,
        fromDate: data.fromDate,
        toDate: data.toDate,
        reason: data.reason ?? null,
        status: "pending",
      })
      .returning();
    if (!row) throw new BadRequestException("Failed to create leave request");
    return this.mapLeave(row);
  }

  async approveLeave(organizationId: string, id: string) {
    const [row] = await this.db
      .update(taqreebLeave)
      .set({ status: "approved" })
      .where(and(eq(taqreebLeave.id, id), eq(taqreebLeave.organizationId, organizationId)))
      .returning();
    if (!row) throw new NotFoundException("Leave request not found");
    return this.mapLeave(row);
  }

  async listPayroll(organizationId: string, employeeId?: string) {
    const conds: SQL[] = [eq(taqreebPayroll.organizationId, organizationId)];
    if (employeeId) conds.push(eq(taqreebPayroll.employeeId, employeeId));
    const rows = await this.db
      .select()
      .from(taqreebPayroll)
      .where(and(...conds))
      .orderBy(desc(taqreebPayroll.createdAt));
    return rows.map((r) => this.mapPayroll(r));
  }

  async createPayroll(organizationId: string, input: CreateTaqreebPayroll) {
    const data = createTaqreebPayrollSchema.parse(input);
    const [row] = await this.db
      .insert(taqreebPayroll)
      .values({
        organizationId,
        employeeId: data.employeeId,
        periodLabel: data.periodLabel,
        amountPkr: String(data.amountPkr),
        note: data.note ?? null,
      })
      .returning();
    if (!row) throw new BadRequestException("Failed to create payroll entry");
    return this.mapPayroll(row);
  }

  async listPerformance(organizationId: string, employeeId?: string) {
    const conds: SQL[] = [eq(taqreebPerformance.organizationId, organizationId)];
    if (employeeId) conds.push(eq(taqreebPerformance.employeeId, employeeId));
    const rows = await this.db
      .select()
      .from(taqreebPerformance)
      .where(and(...conds))
      .orderBy(desc(taqreebPerformance.createdAt));
    return rows.map((r) => this.mapPerformance(r));
  }

  async createPerformance(organizationId: string, input: CreateTaqreebPerformance) {
    const data = createTaqreebPerformanceSchema.parse(input);
    const [row] = await this.db
      .insert(taqreebPerformance)
      .values({
        organizationId,
        employeeId: data.employeeId,
        rating: data.rating,
        note: data.note ?? null,
      })
      .returning();
    if (!row) throw new BadRequestException("Failed to record performance");
    return this.mapPerformance(row);
  }

  // ── Calendar day marks (mark / unmark) ───────────────────

  async listDayMarks(
    organizationId: string,
    opts: { from?: string; to?: string; hallId?: string; branchId?: string },
  ) {
    const conds: SQL[] = [eq(taqreebDayMarks.organizationId, organizationId)];
    if (opts.from) conds.push(gte(taqreebDayMarks.markDate, opts.from.slice(0, 10)));
    if (opts.to) conds.push(lte(taqreebDayMarks.markDate, opts.to.slice(0, 10)));
    if (opts.hallId) conds.push(eq(taqreebDayMarks.hallId, opts.hallId));
    if (opts.branchId) conds.push(eq(taqreebDayMarks.branchId, opts.branchId));
    const rows = await this.db
      .select()
      .from(taqreebDayMarks)
      .where(and(...conds))
      .orderBy(taqreebDayMarks.markDate);
    return rows.map((r) => ({
      id: r.id,
      branchId: r.branchId,
      hallId: r.hallId,
      markDate: r.markDate,
      kind: r.kind,
      note: r.note,
      createdAt: iso(r.createdAt),
    }));
  }

  async createDayMark(organizationId: string, input: CreateTaqreebDayMark) {
    const data = createTaqreebDayMarkSchema.parse(input);
    const markDate = data.markDate.slice(0, 10);
    const hallId = data.hallId ?? null;
    const existing = await this.db
      .select({ id: taqreebDayMarks.id })
      .from(taqreebDayMarks)
      .where(
        and(
          eq(taqreebDayMarks.organizationId, organizationId),
          eq(taqreebDayMarks.markDate, markDate),
          eq(taqreebDayMarks.kind, data.kind),
          hallId
            ? eq(taqreebDayMarks.hallId, hallId)
            : sql`${taqreebDayMarks.hallId} is null`,
        ),
      )
      .limit(1);
    if (existing[0]) {
      const [row] = await this.db
        .update(taqreebDayMarks)
        .set({ note: data.note ?? null, branchId: data.branchId ?? null })
        .where(eq(taqreebDayMarks.id, existing[0].id))
        .returning();
      return {
        id: row!.id,
        branchId: row!.branchId,
        hallId: row!.hallId,
        markDate: row!.markDate,
        kind: row!.kind,
        note: row!.note,
        createdAt: iso(row!.createdAt),
        updated: true,
      };
    }
    const [row] = await this.db
      .insert(taqreebDayMarks)
      .values({
        organizationId,
        branchId: data.branchId ?? null,
        hallId,
        markDate,
        kind: data.kind,
        note: data.note ?? null,
      })
      .returning();
    if (!row) throw new BadRequestException("Failed to mark day");
    return {
      id: row.id,
      branchId: row.branchId,
      hallId: row.hallId,
      markDate: row.markDate,
      kind: row.kind,
      note: row.note,
      createdAt: iso(row.createdAt),
      updated: false,
    };
  }

  async deleteDayMark(organizationId: string, id: string) {
    const [row] = await this.db
      .delete(taqreebDayMarks)
      .where(and(eq(taqreebDayMarks.id, id), eq(taqreebDayMarks.organizationId, organizationId)))
      .returning({ id: taqreebDayMarks.id });
    if (!row) throw new NotFoundException("Day mark not found");
    return { deleted: true, id: row.id };
  }

  async unmarkDay(
    organizationId: string,
    opts: { markDate: string; kind?: string; hallId?: string | null },
  ) {
    const markDate = opts.markDate.slice(0, 10);
    const conds: SQL[] = [
      eq(taqreebDayMarks.organizationId, organizationId),
      eq(taqreebDayMarks.markDate, markDate),
    ];
    if (opts.kind) conds.push(eq(taqreebDayMarks.kind, opts.kind));
    if (opts.hallId) conds.push(eq(taqreebDayMarks.hallId, opts.hallId));
    else if (opts.hallId === null) conds.push(sql`${taqreebDayMarks.hallId} is null`);
    const rows = await this.db
      .delete(taqreebDayMarks)
      .where(and(...conds))
      .returning({ id: taqreebDayMarks.id });
    return { deleted: rows.length, ids: rows.map((r) => r.id) };
  }

  // ── Communications & notifications ───────────────────────

  async listCommunications(organizationId: string, customerId: string) {
    const rows = await this.db
      .select()
      .from(taqreebCommunications)
      .where(
        and(
          eq(taqreebCommunications.organizationId, organizationId),
          eq(taqreebCommunications.customerId, customerId),
        ),
      )
      .orderBy(desc(taqreebCommunications.createdAt));
    return rows.map((r) => this.mapCommunication(r));
  }

  async createCommunication(
    organizationId: string,
    customerId: string,
    input: CreateTaqreebCommunication,
  ) {
    const data = createTaqreebCommunicationSchema.parse(input);
    const [cust] = await this.db
      .select({ id: taqreebCustomers.id })
      .from(taqreebCustomers)
      .where(and(eq(taqreebCustomers.id, customerId), eq(taqreebCustomers.organizationId, organizationId)))
      .limit(1);
    if (!cust) throw new NotFoundException("Customer not found");
    const [row] = await this.db
      .insert(taqreebCommunications)
      .values({
        organizationId,
        customerId,
        channel: data.channel ?? "note",
        summary: data.summary,
      })
      .returning();
    if (!row) throw new BadRequestException("Failed to log communication");
    return this.mapCommunication(row);
  }

  async listNotifications(organizationId: string, limit = 50) {
    const rows = await this.db
      .select()
      .from(taqreebNotifications)
      .where(eq(taqreebNotifications.organizationId, organizationId))
      .orderBy(desc(taqreebNotifications.createdAt))
      .limit(Math.min(100, Math.max(1, limit)));
    return rows.map((r) => ({
      id: r.id,
      channel: r.channel,
      templateKey: r.templateKey,
      recipient: r.recipient,
      status: r.status,
      payloadJson: r.payloadJson,
      sentAt: iso(r.sentAt),
      createdAt: iso(r.createdAt),
    }));
  }

  async sendNotificationStub(
    organizationId: string,
    input: ReturnType<typeof sendTaqreebNotificationSchema.parse>,
  ) {
    const data = sendTaqreebNotificationSchema.parse(input);
    const delivery = await dispatchTaqreebNotification({
      channel: data.channel,
      templateKey: data.templateKey,
      recipient: data.recipient ?? null,
      payloadJson: data.payloadJson ?? null,
    });
    const status =
      delivery.status === "failed" ? "failed" : delivery.status === "stub" ? "sent" : delivery.status;
    const sentAt = delivery.status === "failed" ? null : new Date();
    const [row] = await this.db
      .insert(taqreebNotifications)
      .values({
        organizationId,
        channel: data.channel,
        templateKey: data.templateKey,
        recipient: data.recipient ?? null,
        payloadJson: data.payloadJson ?? null,
        status,
        sentAt: sentAt ?? undefined,
      })
      .returning();
    if (!row) throw new BadRequestException("Failed to queue notification");
    return {
      id: row.id,
      status: row.status,
      channel: row.channel,
      templateKey: row.templateKey,
      recipient: row.recipient,
      sentAt: iso(row.sentAt),
      provider: delivery.provider,
      externalId: delivery.externalId ?? null,
      detail: delivery.detail ?? null,
      stub: delivery.provider === "console",
    };
  }

  /** Queue event_reminder notifications for confirmed bookings in the next 24h. */
  async scheduleEventReminders(organizationId: string) {
    const from = new Date();
    const to = new Date(from.getTime() + 24 * 60 * 60 * 1000);
    const rows = await this.db
      .select({
        id: taqreebBookings.id,
        title: taqreebBookings.title,
        startsAt: taqreebBookings.startsAt,
        customerId: taqreebBookings.customerId,
      })
      .from(taqreebBookings)
      .where(
        and(
          eq(taqreebBookings.organizationId, organizationId),
          eq(taqreebBookings.status, "confirmed"),
          gte(taqreebBookings.startsAt, from),
          lte(taqreebBookings.startsAt, to),
        ),
      )
      .limit(50);

    const results: unknown[] = [];
    for (const b of rows) {
      const [cust] = await this.db
        .select({ name: taqreebCustomers.name, phone: taqreebCustomers.phone })
        .from(taqreebCustomers)
        .where(eq(taqreebCustomers.id, b.customerId))
        .limit(1);
      results.push(
        await this.sendNotificationStub(organizationId, {
          channel: "whatsapp",
          templateKey: "event_reminder",
          recipient: cust?.phone ?? null,
          payloadJson: JSON.stringify({
            customerName: cust?.name ?? "Guest",
            title: b.title,
            startsAt: iso(b.startsAt),
            bookingId: b.id,
          }),
        }),
      );
    }
    return { scanned: rows.length, queued: results.length, results };
  }

  // ── AI query (8 intents) ─────────────────────────────────

  private resolveAiIntent(question: string): AiIntent {
    const q = question.toLowerCase();
    if (/today|tonight/.test(q) && /book|event|function/.test(q)) return "bookings_today";
    if (/upcoming|next|future/.test(q)) return "upcoming_events";
    if (/revenue|payment|collect|received/.test(q)) return "revenue_collections";
    if (/available|availability|free|vacant/.test(q)) return "hall_availability";
    if (/expense|cost|spend/.test(q)) return "expense_summary";
    if (/attendance|absent|present|staff/.test(q)) return "staff_attendance";
    if (/profit|cashflow|margin/.test(q)) return "profit_cashflow";
    if (/overview|summary|dashboard|hall/.test(q)) return "hall_overview";
    return "hall_overview";
  }

  async aiQuery(organizationId: string, input: { question: string }) {
    const intent = this.resolveAiIntent(input.question);
    const dashboard = await this.getDashboard(organizationId);
    let answer: Record<string, unknown> = { intent, question: input.question };

    switch (intent) {
      case "hall_overview":
        answer = { ...answer, summary: dashboard, message: "Hall operations overview for your organization." };
        break;
      case "bookings_today": {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const tomorrow = new Date(today);
        tomorrow.setDate(tomorrow.getDate() + 1);
        const rows = await this.listBookings(organizationId, {
          from: today.toISOString(),
          to: tomorrow.toISOString(),
        });
        answer = { ...answer, count: rows.length, bookings: rows };
        break;
      }
      case "upcoming_events": {
        const from = new Date();
        const rows = await this.db
          .select()
          .from(taqreebBookings)
          .where(
            and(
              eq(taqreebBookings.organizationId, organizationId),
              gte(taqreebBookings.startsAt, from),
              ne(taqreebBookings.status, "cancelled"),
            ),
          )
          .orderBy(taqreebBookings.startsAt)
          .limit(20);
        answer = { ...answer, bookings: rows.map((r) => this.mapBooking(r)) };
        break;
      }
      case "revenue_collections":
        answer = {
          ...answer,
          paymentsPkr: dashboard.paymentsPkr,
          message: "Total recorded payments for this organization.",
        };
        break;
      case "hall_availability": {
        const halls = await this.listHalls(organizationId);
        answer = { ...answer, halls, hint: "Use GET /availability with hallId, startsAt, endsAt for a specific slot." };
        break;
      }
      case "expense_summary":
        answer = { ...answer, expensesPkr: dashboard.expensesPkr };
        break;
      case "staff_attendance": {
        const recent = await this.listAttendance(organizationId, {});
        answer = { ...answer, recentCount: recent.length, recent: recent.slice(0, 15) };
        break;
      }
      case "profit_cashflow": {
        const profit = await this.reportProfit(organizationId);
        const cashflow = await this.reportCashflow(organizationId);
        answer = { ...answer, profit, cashflow };
        break;
      }
      default:
        break;
    }

    const message =
      typeof answer.message === "string"
        ? answer.message
        : `Intent ${intent}: ${JSON.stringify(answer, null, 2).slice(0, 1200)}`;

    return {
      intentsSupported: [...AI_INTENTS],
      answer: message,
      ...answer,
    };
  }

  // ── Mappers ──────────────────────────────────────────────

  private mapHall(row: typeof taqreebHalls.$inferSelect) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      branchId: row.branchId,
      name: row.name,
      capacity: row.capacity,
      ratePkr: num(row.ratePkr),
      active: row.active,
      notes: row.notes,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    };
  }

  private mapCustomer(row: typeof taqreebCustomers.$inferSelect) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      name: row.name,
      phone: row.phone,
      email: row.email,
      preferences: row.preferences,
      notes: row.notes,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    };
  }

  private mapBooking(row: typeof taqreebBookings.$inferSelect) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      branchId: row.branchId,
      hallId: row.hallId,
      customerId: row.customerId,
      title: row.title,
      startsAt: iso(row.startsAt),
      endsAt: iso(row.endsAt),
      guestCount: row.guestCount,
      packageName: row.packageName,
      packageAmountPkr: num(row.packageAmountPkr),
      status: row.status,
      notes: row.notes,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    };
  }

  private mapPayment(row: typeof taqreebPayments.$inferSelect) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      bookingId: row.bookingId,
      amountPkr: num(row.amountPkr),
      method: row.method,
      status: row.status,
      dueDate: row.dueDate,
      note: row.note,
      createdAt: iso(row.createdAt),
    };
  }

  private mapExpense(row: typeof taqreebExpenses.$inferSelect) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      branchId: row.branchId,
      bookingId: row.bookingId,
      category: row.category,
      amountPkr: num(row.amountPkr),
      expenseDate: row.expenseDate,
      receiptUrl: row.receiptUrl,
      note: row.note,
      createdAt: iso(row.createdAt),
    };
  }

  private mapInvoice(row: typeof taqreebInvoices.$inferSelect) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      bookingId: row.bookingId,
      invoiceNo: row.invoiceNo,
      totalPkr: num(row.totalPkr),
      paidPkr: num(row.paidPkr),
      linesJson: row.linesJson,
      note: row.note,
      createdAt: iso(row.createdAt),
    };
  }

  private mapEmployee(row: typeof taqreebEmployees.$inferSelect) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      branchId: row.branchId,
      name: row.name,
      jobTitle: row.jobTitle,
      roleKey: row.roleKey,
      phone: row.phone,
      salaryPkr: num(row.salaryPkr),
      active: row.active,
      notes: row.notes,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    };
  }

  private mapAttendance(row: typeof taqreebAttendance.$inferSelect) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      employeeId: row.employeeId,
      workDate: row.workDate,
      status: row.status,
      note: row.note,
      createdAt: iso(row.createdAt),
    };
  }

  private mapLeave(row: typeof taqreebLeave.$inferSelect) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      employeeId: row.employeeId,
      fromDate: row.fromDate,
      toDate: row.toDate,
      reason: row.reason,
      status: row.status,
      createdAt: iso(row.createdAt),
    };
  }

  private mapPayroll(row: typeof taqreebPayroll.$inferSelect) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      employeeId: row.employeeId,
      periodLabel: row.periodLabel,
      amountPkr: num(row.amountPkr),
      note: row.note,
      createdAt: iso(row.createdAt),
    };
  }

  private mapPerformance(row: typeof taqreebPerformance.$inferSelect) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      employeeId: row.employeeId,
      rating: row.rating,
      note: row.note,
      createdAt: iso(row.createdAt),
    };
  }

  private mapCommunication(row: typeof taqreebCommunications.$inferSelect) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      customerId: row.customerId,
      channel: row.channel,
      summary: row.summary,
      createdAt: iso(row.createdAt),
    };
  }

  // ── Banquet POS ──────────────────────────────────────────

  private static readonly DEFAULT_POS_ITEMS: Array<{
    name: string;
    category: string;
    pricePkr: number;
    kitchenFlag: boolean;
    sortOrder: number;
  }> = [
    { name: "Decor add-on", category: "decor", pricePkr: 25000, kitchenFlag: false, sortOrder: 1 },
    { name: "Extra guests (per 50)", category: "guests", pricePkr: 35000, kitchenFlag: true, sortOrder: 2 },
    { name: "Stage lights", category: "av", pricePkr: 15000, kitchenFlag: false, sortOrder: 3 },
    { name: "Soft drinks tray", category: "catering", pricePkr: 8000, kitchenFlag: true, sortOrder: 4 },
    { name: "Live BBQ station", category: "catering", pricePkr: 55000, kitchenFlag: true, sortOrder: 5 },
    { name: "Custom amount", category: "misc", pricePkr: 0, kitchenFlag: false, sortOrder: 6 },
  ];

  async ensureDefaultPosItems(organizationId: string, _branchId?: string | null) {
    const existing = await this.db
      .select({ id: taqreebPosItems.id })
      .from(taqreebPosItems)
      .where(eq(taqreebPosItems.organizationId, organizationId))
      .limit(1);
    if (existing[0]) return;
    for (const item of TaqreebService.DEFAULT_POS_ITEMS) {
      await this.db.insert(taqreebPosItems).values({
        organizationId,
        // Org-wide catalog so every branch can sell the same banquet extras.
        branchId: null,
        name: item.name,
        category: item.category,
        pricePkr: String(item.pricePkr),
        kitchenFlag: item.kitchenFlag,
        active: true,
        sortOrder: item.sortOrder,
      });
    }
  }

  async listPosItems(organizationId: string, branchId?: string) {
    await this.ensureDefaultPosItems(organizationId, branchId);
    const conds: SQL[] = [eq(taqreebPosItems.organizationId, organizationId)];
    if (branchId) {
      conds.push(
        sql`(${taqreebPosItems.branchId} is null or ${taqreebPosItems.branchId} = ${branchId})`,
      );
    }
    const rows = await this.db
      .select()
      .from(taqreebPosItems)
      .where(and(...conds))
      .orderBy(taqreebPosItems.sortOrder);
    return rows.map((r) => this.mapPosItem(r));
  }

  private async requireHall(organizationId: string, hallId: string) {
    const [row] = await this.db
      .select()
      .from(taqreebHalls)
      .where(and(eq(taqreebHalls.id, hallId), eq(taqreebHalls.organizationId, organizationId)))
      .limit(1);
    if (!row) throw new NotFoundException("Hall not found");
    return this.mapHall(row);
  }

  async createPosItem(organizationId: string, input: CreateTaqreebPosItem) {
    const data = createTaqreebPosItemSchema.parse(input);
    const [row] = await this.db
      .insert(taqreebPosItems)
      .values({
        organizationId,
        branchId: data.branchId ?? null,
        name: data.name,
        category: data.category ?? "extras",
        pricePkr: String(data.pricePkr ?? 0),
        kitchenFlag: data.kitchenFlag ?? false,
        active: data.active ?? true,
        sortOrder: data.sortOrder ?? 0,
      })
      .returning();
    if (!row) throw new BadRequestException("Failed to create POS item");
    return this.mapPosItem(row);
  }

  async updatePosItem(organizationId: string, id: string, input: UpdateTaqreebPosItem) {
    const data = updateTaqreebPosItemSchema.parse(input);
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (data.name !== undefined) patch.name = data.name;
    if (data.category !== undefined) patch.category = data.category;
    if (data.pricePkr !== undefined) patch.pricePkr = String(data.pricePkr);
    if (data.kitchenFlag !== undefined) patch.kitchenFlag = data.kitchenFlag;
    if (data.active !== undefined) patch.active = data.active;
    if (data.sortOrder !== undefined) patch.sortOrder = data.sortOrder;
    if (data.branchId !== undefined) patch.branchId = data.branchId;
    const [row] = await this.db
      .update(taqreebPosItems)
      .set(patch)
      .where(and(eq(taqreebPosItems.id, id), eq(taqreebPosItems.organizationId, organizationId)))
      .returning();
    if (!row) throw new NotFoundException("POS item not found");
    return this.mapPosItem(row);
  }

  async listPosSales(
    organizationId: string,
    opts: { hallId?: string; bookingId?: string; branchId?: string },
  ) {
    const conds: SQL[] = [eq(taqreebPosSales.organizationId, organizationId)];
    if (opts.hallId) conds.push(eq(taqreebPosSales.hallId, opts.hallId));
    if (opts.bookingId) conds.push(eq(taqreebPosSales.bookingId, opts.bookingId));
    if (opts.branchId) conds.push(eq(taqreebPosSales.branchId, opts.branchId));
    const rows = await this.db
      .select()
      .from(taqreebPosSales)
      .where(and(...conds))
      .orderBy(desc(taqreebPosSales.createdAt))
      .limit(100);
    const out = [];
    for (const row of rows) {
      out.push(await this.getPosSale(organizationId, row.id));
    }
    return out;
  }

  async getPosSale(organizationId: string, id: string) {
    const [row] = await this.db
      .select()
      .from(taqreebPosSales)
      .where(and(eq(taqreebPosSales.id, id), eq(taqreebPosSales.organizationId, organizationId)))
      .limit(1);
    if (!row) throw new NotFoundException("POS sale not found");
    const lines = await this.db
      .select()
      .from(taqreebPosSaleLines)
      .where(eq(taqreebPosSaleLines.saleId, id));
    const hall = await this.requireHall(organizationId, row.hallId);
    return {
      ...this.mapPosSale(row),
      hallName: hall.name,
      lines: lines.map((l) => this.mapPosSaleLine(l)),
    };
  }

  async createPosSale(organizationId: string, input: CreateTaqreebPosSale) {
    const data = createTaqreebPosSaleSchema.parse(input);
    await this.requireHall(organizationId, data.hallId);
    let customerName = data.customerName ?? null;
    if (data.bookingId) {
      const booking = await this.getBooking(organizationId, data.bookingId);
      if (booking.hallId !== data.hallId) {
        throw new BadRequestException("Booking does not belong to selected hall");
      }
      if (!customerName) customerName = booking.title;
    }
    const total = data.lines.reduce((sum, line) => sum + line.qty * line.unitPricePkr, 0);
    const paymentMethod = data.paymentMethod ?? "cash";
    const payBits = [`Paid ${paymentMethod}`];
    if (data.cashReceivedPkr != null && data.cashReceivedPkr > 0) {
      payBits.push(`tendered ${data.cashReceivedPkr}`);
    }
    const saleNote = [data.note?.trim() || null, payBits.join(" · ")].filter(Boolean).join(" · ") || null;
    const [sale] = await this.db
      .insert(taqreebPosSales)
      .values({
        organizationId,
        branchId: data.branchId ?? null,
        hallId: data.hallId,
        bookingId: data.bookingId ?? null,
        customerName,
        totalPkr: String(total),
        status: "paid",
        note: saleNote,
      })
      .returning();
    if (!sale) throw new BadRequestException("Failed to create POS sale");

    for (const line of data.lines) {
      await this.db.insert(taqreebPosSaleLines).values({
        organizationId,
        saleId: sale.id,
        itemId: line.itemId ?? null,
        label: line.label,
        qty: line.qty,
        unitPricePkr: String(line.unitPricePkr),
        kitchenFlag: line.kitchenFlag ?? false,
      });
    }

    let paymentId: string | null = null;
    if (data.recordPayment !== false && data.bookingId && total > 0) {
      const payment = await this.createPayment(organizationId, {
        bookingId: data.bookingId,
        amountPkr: total,
        method: paymentMethod,
        status: "paid",
        note: `POS sale ${sale.id.slice(0, 8)}`,
      });
      paymentId = payment.id;
    }

    let kitchenTicket: {
      id: string;
      hallId: string;
      title: string;
      status: string;
      hallName?: string | null;
    } | null = null;
    const kitchenLines = data.lines.filter((l) => l.kitchenFlag);
    if (data.sendToKitchen !== false && kitchenLines.length > 0) {
      kitchenTicket = await this.createKitchenTicket(organizationId, {
        hallId: data.hallId,
        bookingId: data.bookingId ?? null,
        saleId: sale.id,
        title: customerName ? `POS · ${customerName}` : `POS · Hall extras`,
        notes: data.note ?? null,
        branchId: data.branchId ?? null,
        items: kitchenLines.map((l) => ({ label: l.label, qty: l.qty })),
      });
    }

    const full = await this.getPosSale(organizationId, sale.id);
    return { ...full, paymentId, kitchenTicket };
  }

  // ── Kitchen tickets ──────────────────────────────────────

  async listKitchenTickets(
    organizationId: string,
    opts: { hallId?: string; status?: string; from?: string; to?: string; branchId?: string },
  ) {
    const conds: SQL[] = [eq(taqreebKitchenTickets.organizationId, organizationId)];
    if (opts.hallId) conds.push(eq(taqreebKitchenTickets.hallId, opts.hallId));
    if (opts.status) conds.push(eq(taqreebKitchenTickets.status, opts.status));
    if (opts.branchId) conds.push(eq(taqreebKitchenTickets.branchId, opts.branchId));
    if (opts.from) {
      const d = new Date(opts.from);
      if (!Number.isNaN(d.getTime())) conds.push(gte(taqreebKitchenTickets.createdAt, d));
    }
    if (opts.to) {
      const d = new Date(opts.to);
      if (!Number.isNaN(d.getTime())) conds.push(lte(taqreebKitchenTickets.createdAt, d));
    }
    const rows = await this.db
      .select()
      .from(taqreebKitchenTickets)
      .where(and(...conds))
      .orderBy(desc(taqreebKitchenTickets.createdAt))
      .limit(200);
    const halls = await this.listHalls(organizationId);
    const hallMap = new Map(halls.map((h) => [h.id, h.name]));
    return rows.map((r) => ({
      ...this.mapKitchenTicket(r),
      hallName: hallMap.get(r.hallId) ?? null,
    }));
  }

  async createKitchenTicket(organizationId: string, input: CreateTaqreebKitchenTicket) {
    const data = createTaqreebKitchenTicketSchema.parse(input);
    await this.requireHall(organizationId, data.hallId);
    if (data.bookingId) await this.getBooking(organizationId, data.bookingId);
    const [row] = await this.db
      .insert(taqreebKitchenTickets)
      .values({
        organizationId,
        branchId: data.branchId ?? null,
        hallId: data.hallId,
        bookingId: data.bookingId ?? null,
        saleId: data.saleId ?? null,
        title: data.title,
        notes: data.notes ?? null,
        status: "queued",
        itemsJson: JSON.stringify(data.items),
      })
      .returning();
    if (!row) throw new BadRequestException("Failed to create kitchen ticket");
    const hall = await this.requireHall(organizationId, row.hallId);
    return { ...this.mapKitchenTicket(row), hallName: hall.name };
  }

  async updateKitchenTicket(organizationId: string, id: string, input: UpdateTaqreebKitchenTicket) {
    const data = updateTaqreebKitchenTicketSchema.parse(input);
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (data.status !== undefined) patch.status = data.status;
    if (data.notes !== undefined) patch.notes = data.notes;
    const [row] = await this.db
      .update(taqreebKitchenTickets)
      .set(patch)
      .where(
        and(eq(taqreebKitchenTickets.id, id), eq(taqreebKitchenTickets.organizationId, organizationId)),
      )
      .returning();
    if (!row) throw new NotFoundException("Kitchen ticket not found");
    const hall = await this.requireHall(organizationId, row.hallId);
    return { ...this.mapKitchenTicket(row), hallName: hall.name };
  }

  private mapPosItem(row: typeof taqreebPosItems.$inferSelect) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      branchId: row.branchId,
      name: row.name,
      category: row.category,
      pricePkr: num(row.pricePkr),
      kitchenFlag: row.kitchenFlag,
      active: row.active,
      sortOrder: row.sortOrder,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    };
  }

  private mapPosSale(row: typeof taqreebPosSales.$inferSelect) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      branchId: row.branchId,
      hallId: row.hallId,
      bookingId: row.bookingId,
      customerName: row.customerName,
      totalPkr: num(row.totalPkr),
      status: row.status,
      note: row.note,
      createdAt: iso(row.createdAt),
    };
  }

  private mapPosSaleLine(row: typeof taqreebPosSaleLines.$inferSelect) {
    return {
      id: row.id,
      saleId: row.saleId,
      itemId: row.itemId,
      label: row.label,
      qty: row.qty,
      unitPricePkr: num(row.unitPricePkr),
      kitchenFlag: row.kitchenFlag,
      lineTotalPkr: num(row.unitPricePkr) * row.qty,
    };
  }

  private mapKitchenTicket(row: typeof taqreebKitchenTickets.$inferSelect) {
    let items: Array<{ label: string; qty: number }> = [];
    try {
      const parsed = JSON.parse(row.itemsJson || "[]") as unknown;
      if (Array.isArray(parsed)) {
        items = parsed.map((x) => {
          const o = x as { label?: string; qty?: number };
          return { label: String(o.label ?? ""), qty: Number(o.qty) || 1 };
        });
      }
    } catch {
      items = [];
    }
    return {
      id: row.id,
      organizationId: row.organizationId,
      branchId: row.branchId,
      hallId: row.hallId,
      bookingId: row.bookingId,
      saleId: row.saleId,
      title: row.title,
      notes: row.notes,
      status: row.status,
      items,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    };
  }
}