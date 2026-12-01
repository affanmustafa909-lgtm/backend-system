import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { z } from "zod";
import {
  createTaqreebAttendanceSchema,
  createTaqreebBookingSchema,
  createTaqreebCommunicationSchema,
  createTaqreebCustomerSchema,
  createTaqreebDayMarkSchema,
  createTaqreebEmployeeSchema,
  createTaqreebExpenseSchema,
  createTaqreebHallSchema,
  createTaqreebInvoiceSchema,
  createTaqreebKitchenTicketSchema,
  createTaqreebLeaveSchema,
  createTaqreebPaymentSchema,
  createTaqreebPayrollSchema,
  createTaqreebPerformanceSchema,
  createTaqreebPosItemSchema,
  createTaqreebPosSaleSchema,
  sendTaqreebNotificationSchema,
  taqreebAiQuerySchema,
  updateTaqreebBookingSchema,
  updateTaqreebCustomerSchema,
  updateTaqreebEmployeeSchema,
  updateTaqreebExpenseSchema,
  updateTaqreebHallSchema,
  updateTaqreebKitchenTicketSchema,
  updateTaqreebPaymentSchema,
  updateTaqreebPosItemSchema,
} from "@platform/contracts";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AccessJwtPayload } from "../auth/jwt.types";
import { PermissionsGuard } from "../users/permissions.guard";
import { RequirePermissions } from "../users/require-permission.decorator";
import { SystemTypeGuard } from "../users/system-type.guard";
import { RequireSystemType } from "../users/require-system-type.decorator";
import { TaqreebService } from "./taqreeb.service";

@Controller("v1/taqreeb")
@UseGuards(JwtAuthGuard, PermissionsGuard, SystemTypeGuard)
@RequireSystemType("taqreeb")
export class TaqreebController {
  constructor(private readonly taqreeb: TaqreebService) {}

  private orgId(user: AccessJwtPayload): string {
    return user.organizationId;
  }

  private requireUuidParam(id: string, label = "id"): string {
    const parsed = z.string().uuid().safeParse(id);
    if (!parsed.success) throw new BadRequestException(`Invalid ${label}`);
    return parsed.data;
  }

  private optionalUuidQuery(value: string | undefined, label: string): string | undefined {
    if (value === undefined || value.trim() === "") return undefined;
    const parsed = z.string().uuid().safeParse(value.trim());
    if (!parsed.success) throw new BadRequestException(`Invalid ${label}`);
    return parsed.data;
  }

  @Get("dashboard")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  getDashboard(
    @CurrentUser() user: AccessJwtPayload,
    @Query("branchId") branchId?: string,
  ) {
    return this.taqreeb.getDashboard(this.orgId(user), this.optionalUuidQuery(branchId, "branchId"));
  }

  @Get("halls")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  listHalls(@CurrentUser() user: AccessJwtPayload, @Query("branchId") branchId?: string) {
    return this.taqreeb.listHalls(this.orgId(user), this.optionalUuidQuery(branchId, "branchId"));
  }

  @Post("halls")
  @RequirePermissions("taqreeb.manage", "*")
  createHall(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    return this.taqreeb.createHall(this.orgId(user), createTaqreebHallSchema.parse(body));
  }

  @Patch("halls/:id")
  @RequirePermissions("taqreeb.manage", "*")
  updateHall(@CurrentUser() user: AccessJwtPayload, @Param("id") id: string, @Body() body: unknown) {
    return this.taqreeb.updateHall(
      this.orgId(user),
      this.requireUuidParam(id, "hall id"),
      updateTaqreebHallSchema.parse(body),
    );
  }

  @Delete("halls/:id")
  @RequirePermissions("taqreeb.manage", "*")
  deleteHall(@CurrentUser() user: AccessJwtPayload, @Param("id") id: string) {
    return this.taqreeb.deleteHall(this.orgId(user), this.requireUuidParam(id, "hall id"));
  }

  @Get("customers")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  listCustomers(@CurrentUser() user: AccessJwtPayload) {
    return this.taqreeb.listCustomers(this.orgId(user));
  }

  @Post("customers")
  @RequirePermissions("taqreeb.manage", "*")
  createCustomer(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    return this.taqreeb.createCustomer(this.orgId(user), createTaqreebCustomerSchema.parse(body));
  }

  @Patch("customers/:id")
  @RequirePermissions("taqreeb.manage", "*")
  updateCustomer(
    @CurrentUser() user: AccessJwtPayload,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.taqreeb.updateCustomer(
      this.orgId(user),
      this.requireUuidParam(id, "customer id"),
      updateTaqreebCustomerSchema.parse(body),
    );
  }

  @Delete("customers/:id")
  @RequirePermissions("taqreeb.manage", "*")
  deleteCustomer(@CurrentUser() user: AccessJwtPayload, @Param("id") id: string) {
    return this.taqreeb.deleteCustomer(this.orgId(user), this.requireUuidParam(id, "customer id"));
  }

  @Get("bookings")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  listBookings(
    @CurrentUser() user: AccessJwtPayload,
    @Query("branchId") branchId?: string,
    @Query("hallId") hallId?: string,
    @Query("status") status?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return this.taqreeb.listBookings(this.orgId(user), {
      branchId: this.optionalUuidQuery(branchId, "branchId"),
      hallId: this.optionalUuidQuery(hallId, "hallId"),
      status: status?.trim() || undefined,
      from: from?.trim() || undefined,
      to: to?.trim() || undefined,
    });
  }

  @Get("bookings/:id")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  getBooking(@CurrentUser() user: AccessJwtPayload, @Param("id") id: string) {
    return this.taqreeb.getBooking(this.orgId(user), this.requireUuidParam(id, "booking id"));
  }

  @Post("bookings")
  @RequirePermissions("taqreeb.manage", "*")
  createBooking(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    return this.taqreeb.createBooking(this.orgId(user), createTaqreebBookingSchema.parse(body));
  }

  @Patch("bookings/:id")
  @RequirePermissions("taqreeb.manage", "*")
  updateBooking(
    @CurrentUser() user: AccessJwtPayload,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.taqreeb.updateBooking(
      this.orgId(user),
      this.requireUuidParam(id, "booking id"),
      updateTaqreebBookingSchema.parse(body),
    );
  }

  @Get("schedule")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  getSchedule(
    @CurrentUser() user: AccessJwtPayload,
    @Query("from") from: string,
    @Query("to") to: string,
    @Query("hallId") hallId?: string,
  ) {
    if (!from?.trim() || !to?.trim()) throw new BadRequestException("from and to are required");
    return this.taqreeb.getSchedule(this.orgId(user), {
      from: from.trim(),
      to: to.trim(),
      hallId: this.optionalUuidQuery(hallId, "hallId"),
    });
  }

  @Get("availability")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  getAvailability(
    @CurrentUser() user: AccessJwtPayload,
    @Query("hallId") hallId: string,
    @Query("startsAt") startsAt: string,
    @Query("endsAt") endsAt: string,
    @Query("excludeBookingId") excludeBookingId?: string,
  ) {
    if (!hallId?.trim() || !startsAt?.trim() || !endsAt?.trim()) {
      throw new BadRequestException("hallId, startsAt, and endsAt are required");
    }
    return this.taqreeb.checkAvailability(this.orgId(user), {
      hallId: this.requireUuidParam(hallId.trim(), "hallId"),
      startsAt: startsAt.trim(),
      endsAt: endsAt.trim(),
      excludeBookingId: this.optionalUuidQuery(excludeBookingId, "excludeBookingId"),
    });
  }

  @Get("payments")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  listPayments(
    @CurrentUser() user: AccessJwtPayload,
    @Query("bookingId") bookingId?: string,
  ) {
    return this.taqreeb.listPayments(
      this.orgId(user),
      this.optionalUuidQuery(bookingId, "bookingId"),
    );
  }

  @Post("payments")
  @RequirePermissions("taqreeb.manage", "*")
  createPayment(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    return this.taqreeb.createPayment(this.orgId(user), createTaqreebPaymentSchema.parse(body));
  }

  @Patch("payments/:id")
  @RequirePermissions("taqreeb.manage", "*")
  updatePayment(
    @CurrentUser() user: AccessJwtPayload,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.taqreeb.updatePayment(
      this.orgId(user),
      this.requireUuidParam(id, "payment id"),
      updateTaqreebPaymentSchema.parse(body),
    );
  }

  @Get("expenses")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  listExpenses(
    @CurrentUser() user: AccessJwtPayload,
    @Query("bookingId") bookingId?: string,
    @Query("branchId") branchId?: string,
  ) {
    return this.taqreeb.listExpenses(this.orgId(user), {
      bookingId: this.optionalUuidQuery(bookingId, "bookingId"),
      branchId: this.optionalUuidQuery(branchId, "branchId"),
    });
  }

  @Post("expenses")
  @RequirePermissions("taqreeb.manage", "*")
  createExpense(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    return this.taqreeb.createExpense(this.orgId(user), createTaqreebExpenseSchema.parse(body));
  }

  @Patch("expenses/:id")
  @RequirePermissions("taqreeb.manage", "*")
  updateExpense(
    @CurrentUser() user: AccessJwtPayload,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.taqreeb.updateExpense(
      this.orgId(user),
      this.requireUuidParam(id, "expense id"),
      updateTaqreebExpenseSchema.parse(body),
    );
  }

  @Get("invoices")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  listInvoices(@CurrentUser() user: AccessJwtPayload, @Query("bookingId") bookingId?: string) {
    return this.taqreeb.listInvoices(
      this.orgId(user),
      this.optionalUuidQuery(bookingId, "bookingId"),
    );
  }

  @Get("invoices/:id")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  getInvoice(@CurrentUser() user: AccessJwtPayload, @Param("id") id: string) {
    return this.taqreeb.getInvoice(this.orgId(user), this.requireUuidParam(id, "invoice id"));
  }

  @Post("invoices")
  @RequirePermissions("taqreeb.manage", "*")
  createInvoice(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    return this.taqreeb.createInvoice(this.orgId(user), createTaqreebInvoiceSchema.parse(body));
  }

  @Get("reports/profit")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  reportProfit(
    @CurrentUser() user: AccessJwtPayload,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return this.taqreeb.reportProfit(this.orgId(user), from?.trim(), to?.trim());
  }

  @Get("reports/cashflow")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  reportCashflow(
    @CurrentUser() user: AccessJwtPayload,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return this.taqreeb.reportCashflow(this.orgId(user), from?.trim(), to?.trim());
  }

  @Get("reports/analytics")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  reportAnalytics(@CurrentUser() user: AccessJwtPayload) {
    return this.taqreeb.reportAnalytics(this.orgId(user));
  }

  @Get("employees")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  listEmployees(@CurrentUser() user: AccessJwtPayload, @Query("branchId") branchId?: string) {
    return this.taqreeb.listEmployees(this.orgId(user), this.optionalUuidQuery(branchId, "branchId"));
  }

  @Post("employees")
  @RequirePermissions("taqreeb.manage", "*")
  createEmployee(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    return this.taqreeb.createEmployee(this.orgId(user), createTaqreebEmployeeSchema.parse(body));
  }

  @Patch("employees/:id")
  @RequirePermissions("taqreeb.manage", "*")
  updateEmployee(
    @CurrentUser() user: AccessJwtPayload,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.taqreeb.updateEmployee(
      this.orgId(user),
      this.requireUuidParam(id, "employee id"),
      updateTaqreebEmployeeSchema.parse(body),
    );
  }

  @Get("attendance")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  listAttendance(
    @CurrentUser() user: AccessJwtPayload,
    @Query("employeeId") employeeId?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return this.taqreeb.listAttendance(this.orgId(user), {
      employeeId: this.optionalUuidQuery(employeeId, "employeeId"),
      from: from?.trim(),
      to: to?.trim(),
    });
  }

  @Post("attendance")
  @RequirePermissions("taqreeb.manage", "*")
  createAttendance(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    return this.taqreeb.createAttendance(this.orgId(user), createTaqreebAttendanceSchema.parse(body));
  }

  @Get("leave")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  listLeave(@CurrentUser() user: AccessJwtPayload, @Query("employeeId") employeeId?: string) {
    return this.taqreeb.listLeave(this.orgId(user), this.optionalUuidQuery(employeeId, "employeeId"));
  }

  @Post("leave")
  @RequirePermissions("taqreeb.manage", "*")
  createLeave(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    return this.taqreeb.createLeave(this.orgId(user), createTaqreebLeaveSchema.parse(body));
  }

  @Post("leave/:id/approve")
  @RequirePermissions("taqreeb.manage", "*")
  approveLeave(@CurrentUser() user: AccessJwtPayload, @Param("id") id: string) {
    return this.taqreeb.approveLeave(this.orgId(user), this.requireUuidParam(id, "leave id"));
  }

  @Get("payroll")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  listPayroll(@CurrentUser() user: AccessJwtPayload, @Query("employeeId") employeeId?: string) {
    return this.taqreeb.listPayroll(this.orgId(user), this.optionalUuidQuery(employeeId, "employeeId"));
  }

  @Post("payroll")
  @RequirePermissions("taqreeb.manage", "*")
  createPayroll(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    return this.taqreeb.createPayroll(this.orgId(user), createTaqreebPayrollSchema.parse(body));
  }

  @Get("performance")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  listPerformance(@CurrentUser() user: AccessJwtPayload, @Query("employeeId") employeeId?: string) {
    return this.taqreeb.listPerformance(
      this.orgId(user),
      this.optionalUuidQuery(employeeId, "employeeId"),
    );
  }

  @Post("performance")
  @RequirePermissions("taqreeb.manage", "*")
  createPerformance(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    return this.taqreeb.createPerformance(this.orgId(user), createTaqreebPerformanceSchema.parse(body));
  }

  @Get("day-marks")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  listDayMarks(
    @CurrentUser() user: AccessJwtPayload,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("hallId") hallId?: string,
    @Query("branchId") branchId?: string,
  ) {
    return this.taqreeb.listDayMarks(this.orgId(user), {
      from: from?.trim(),
      to: to?.trim(),
      hallId: this.optionalUuidQuery(hallId, "hallId"),
      branchId: this.optionalUuidQuery(branchId, "branchId"),
    });
  }

  @Post("day-marks")
  @RequirePermissions("taqreeb.manage", "*")
  createDayMark(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    return this.taqreeb.createDayMark(this.orgId(user), createTaqreebDayMarkSchema.parse(body));
  }

  @Delete("day-marks/:id")
  @RequirePermissions("taqreeb.manage", "*")
  deleteDayMark(@CurrentUser() user: AccessJwtPayload, @Param("id") id: string) {
    return this.taqreeb.deleteDayMark(this.orgId(user), this.requireUuidParam(id, "day mark id"));
  }

  @Post("day-marks/unmark")
  @RequirePermissions("taqreeb.manage", "*")
  unmarkDay(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    const parsed = z
      .object({
        markDate: z.string().min(8),
        kind: z.string().optional(),
        hallId: z.string().uuid().optional().nullable(),
      })
      .parse(body);
    return this.taqreeb.unmarkDay(this.orgId(user), parsed);
  }

  @Get("customers/:customerId/communications")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  listCommunications(@CurrentUser() user: AccessJwtPayload, @Param("customerId") customerId: string) {
    return this.taqreeb.listCommunications(
      this.orgId(user),
      this.requireUuidParam(customerId, "customer id"),
    );
  }

  @Post("customers/:customerId/communications")
  @RequirePermissions("taqreeb.manage", "*")
  createCommunication(
    @CurrentUser() user: AccessJwtPayload,
    @Param("customerId") customerId: string,
    @Body() body: unknown,
  ) {
    return this.taqreeb.createCommunication(
      this.orgId(user),
      this.requireUuidParam(customerId, "customer id"),
      createTaqreebCommunicationSchema.parse(body),
    );
  }

  @Get("notifications")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  listNotifications(@CurrentUser() user: AccessJwtPayload, @Query("limit") limit?: string) {
    const n = limit ? Number(limit) : 50;
    return this.taqreeb.listNotifications(this.orgId(user), Number.isFinite(n) ? n : 50);
  }

  @Post("notifications/send")
  @RequirePermissions("taqreeb.manage", "*")
  sendNotification(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    return this.taqreeb.sendNotificationStub(this.orgId(user), sendTaqreebNotificationSchema.parse(body));
  }

  @Post("notifications/schedule-reminders")
  @RequirePermissions("taqreeb.manage", "*")
  scheduleReminders(@CurrentUser() user: AccessJwtPayload) {
    return this.taqreeb.scheduleEventReminders(this.orgId(user));
  }

  @Post("ai/query")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  aiQuery(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    return this.taqreeb.aiQuery(this.orgId(user), taqreebAiQuerySchema.parse(body));
  }

  // ── Banquet POS ──────────────────────────────────────────

  @Get("pos/items")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  listPosItems(@CurrentUser() user: AccessJwtPayload, @Query("branchId") branchId?: string) {
    return this.taqreeb.listPosItems(this.orgId(user), this.optionalUuidQuery(branchId, "branchId"));
  }

  @Post("pos/items")
  @RequirePermissions("taqreeb.manage", "*")
  createPosItem(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    return this.taqreeb.createPosItem(this.orgId(user), createTaqreebPosItemSchema.parse(body));
  }

  @Patch("pos/items/:id")
  @RequirePermissions("taqreeb.manage", "*")
  updatePosItem(
    @CurrentUser() user: AccessJwtPayload,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.taqreeb.updatePosItem(
      this.orgId(user),
      this.requireUuidParam(id),
      updateTaqreebPosItemSchema.parse(body),
    );
  }

  @Get("pos/sales")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  listPosSales(
    @CurrentUser() user: AccessJwtPayload,
    @Query("hallId") hallId?: string,
    @Query("bookingId") bookingId?: string,
    @Query("branchId") branchId?: string,
  ) {
    return this.taqreeb.listPosSales(this.orgId(user), {
      hallId: this.optionalUuidQuery(hallId, "hallId"),
      bookingId: this.optionalUuidQuery(bookingId, "bookingId"),
      branchId: this.optionalUuidQuery(branchId, "branchId"),
    });
  }

  @Get("pos/sales/:id")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  getPosSale(@CurrentUser() user: AccessJwtPayload, @Param("id") id: string) {
    return this.taqreeb.getPosSale(this.orgId(user), this.requireUuidParam(id));
  }

  @Post("pos/sales")
  @RequirePermissions("taqreeb.manage", "*")
  createPosSale(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    return this.taqreeb.createPosSale(this.orgId(user), createTaqreebPosSaleSchema.parse(body));
  }

  // ── Kitchen tickets ──────────────────────────────────────

  @Get("kitchen/tickets")
  @RequirePermissions("taqreeb.read", "taqreeb.manage", "*")
  listKitchenTickets(
    @CurrentUser() user: AccessJwtPayload,
    @Query("hallId") hallId?: string,
    @Query("status") status?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("branchId") branchId?: string,
  ) {
    return this.taqreeb.listKitchenTickets(this.orgId(user), {
      hallId: this.optionalUuidQuery(hallId, "hallId"),
      status: status?.trim() || undefined,
      from,
      to,
      branchId: this.optionalUuidQuery(branchId, "branchId"),
    });
  }

  @Post("kitchen/tickets")
  @RequirePermissions("taqreeb.manage", "*")
  createKitchenTicket(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    return this.taqreeb.createKitchenTicket(
      this.orgId(user),
      createTaqreebKitchenTicketSchema.parse(body),
    );
  }

  @Patch("kitchen/tickets/:id")
  @RequirePermissions("taqreeb.manage", "*")
  updateKitchenTicket(
    @CurrentUser() user: AccessJwtPayload,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.taqreeb.updateKitchenTicket(
      this.orgId(user),
      this.requireUuidParam(id),
      updateTaqreebKitchenTicketSchema.parse(body),
    );
  }
}