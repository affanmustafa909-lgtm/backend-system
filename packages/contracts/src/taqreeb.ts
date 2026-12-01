import { z } from "zod";

export const taqreebBookingStatuses = [
  "inquiry",
  "confirmed",
  "cancelled",
  "completed",
] as const;
export const taqreebBookingStatusSchema = z.enum(taqreebBookingStatuses);
export type TaqreebBookingStatus = z.infer<typeof taqreebBookingStatusSchema>;

export const taqreebPaymentStatuses = ["pending", "partial", "paid"] as const;
export const taqreebPaymentStatusSchema = z.enum(taqreebPaymentStatuses);

export const taqreebPaymentMethods = ["cash", "bank", "card", "other"] as const;
export const taqreebPaymentMethodSchema = z.enum(taqreebPaymentMethods);

export const createTaqreebHallSchema = z.object({
  branchId: z.string().uuid().optional().nullable(),
  name: z.string().min(1).max(200),
  capacity: z.number().int().min(0).default(0),
  ratePkr: z.number().min(0).default(0),
  active: z.boolean().default(true),
  notes: z.string().max(2000).optional().nullable(),
});
export type CreateTaqreebHall = z.infer<typeof createTaqreebHallSchema>;

export const createTaqreebCustomerSchema = z.object({
  name: z.string().min(1).max(200),
  phone: z.string().max(40).optional().nullable(),
  email: z.string().email().optional().nullable().or(z.literal("")),
  preferences: z.string().max(2000).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
});
export type CreateTaqreebCustomer = z.infer<typeof createTaqreebCustomerSchema>;

export const createTaqreebBookingSchema = z.object({
  hallId: z.string().uuid(),
  customerId: z.string().uuid(),
  title: z.string().min(1).max(300),
  startsAt: z.string().min(1),
  endsAt: z.string().min(1),
  guestCount: z.number().int().min(0).default(0),
  packageName: z.string().max(200).optional().nullable(),
  packageAmountPkr: z.number().min(0).default(0),
  status: taqreebBookingStatusSchema.default("inquiry"),
  notes: z.string().max(4000).optional().nullable(),
  branchId: z.string().uuid().optional().nullable(),
});
export type CreateTaqreebBooking = z.infer<typeof createTaqreebBookingSchema>;

export const updateTaqreebBookingSchema = createTaqreebBookingSchema.partial().extend({
  status: taqreebBookingStatusSchema.optional(),
});

export const createTaqreebPaymentSchema = z.object({
  bookingId: z.string().uuid(),
  amountPkr: z.number().positive(),
  method: taqreebPaymentMethodSchema.default("cash"),
  status: taqreebPaymentStatusSchema.default("paid"),
  dueDate: z.string().optional().nullable(),
  note: z.string().max(1000).optional().nullable(),
});
export type CreateTaqreebPayment = z.infer<typeof createTaqreebPaymentSchema>;

export const updateTaqreebPaymentSchema = z.object({
  amountPkr: z.number().positive().optional(),
  status: taqreebPaymentStatusSchema.optional(),
  note: z.string().max(1000).optional().nullable(),
});
export type UpdateTaqreebPayment = z.infer<typeof updateTaqreebPaymentSchema>;

export const createTaqreebExpenseSchema = z.object({
  bookingId: z.string().uuid().optional().nullable(),
  category: z.string().min(1).max(120),
  amountPkr: z.number().positive(),
  expenseDate: z.string().optional().nullable(),
  receiptUrl: z.string().max(2000).optional().nullable(),
  note: z.string().max(2000).optional().nullable(),
  branchId: z.string().uuid().optional().nullable(),
});
export type CreateTaqreebExpense = z.infer<typeof createTaqreebExpenseSchema>;

export const updateTaqreebExpenseSchema = z.object({
  category: z.string().min(1).max(120).optional(),
  amountPkr: z.number().positive().optional(),
  note: z.string().max(2000).optional().nullable(),
});
export type UpdateTaqreebExpense = z.infer<typeof updateTaqreebExpenseSchema>;

export const createTaqreebInvoiceSchema = z.object({
  bookingId: z.string().uuid(),
  note: z.string().max(2000).optional().nullable(),
});
export type CreateTaqreebInvoice = z.infer<typeof createTaqreebInvoiceSchema>;

export const createTaqreebEmployeeSchema = z.object({
  name: z.string().min(1).max(200),
  jobTitle: z.string().max(120).optional().nullable(),
  roleKey: z.string().max(64).optional().nullable(),
  phone: z.string().max(40).optional().nullable(),
  salaryPkr: z.number().min(0).default(0),
  active: z.boolean().default(true),
  notes: z.string().max(2000).optional().nullable(),
  branchId: z.string().uuid().optional().nullable(),
});
export type CreateTaqreebEmployee = z.infer<typeof createTaqreebEmployeeSchema>;

export const createTaqreebAttendanceSchema = z.object({
  employeeId: z.string().uuid(),
  workDate: z.string().min(1),
  status: z.enum(["present", "absent", "late", "half"]).default("present"),
  note: z.string().max(500).optional().nullable(),
});
export type CreateTaqreebAttendance = z.infer<typeof createTaqreebAttendanceSchema>;

export const createTaqreebLeaveSchema = z.object({
  employeeId: z.string().uuid(),
  fromDate: z.string().min(1),
  toDate: z.string().min(1),
  reason: z.string().max(1000).optional().nullable(),
});
export type CreateTaqreebLeave = z.infer<typeof createTaqreebLeaveSchema>;

export const createTaqreebPayrollSchema = z.object({
  employeeId: z.string().uuid(),
  periodLabel: z.string().min(1).max(64),
  amountPkr: z.number().min(0),
  note: z.string().max(1000).optional().nullable(),
});
export type CreateTaqreebPayroll = z.infer<typeof createTaqreebPayrollSchema>;

export const createTaqreebPerformanceSchema = z.object({
  employeeId: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  note: z.string().max(2000).optional().nullable(),
});
export type CreateTaqreebPerformance = z.infer<typeof createTaqreebPerformanceSchema>;

export const taqreebAiQuerySchema = z.object({
  question: z.string().min(1).max(1000),
});

export const createTaqreebCommunicationSchema = z.object({
  channel: z.enum(["phone", "email", "whatsapp", "sms", "note"]).default("note"),
  summary: z.string().min(1).max(2000),
});
export type CreateTaqreebCommunication = z.infer<typeof createTaqreebCommunicationSchema>;

export const sendTaqreebNotificationSchema = z.object({
  channel: z.string().min(1).max(64),
  templateKey: z.string().min(1).max(120),
  recipient: z.string().max(200).optional().nullable(),
  payloadJson: z.string().max(8000).optional().nullable(),
});

export const taqreebDayMarkKinds = ["blocked", "hold", "payment_due", "paid"] as const;
export const taqreebDayMarkKindSchema = z.enum(taqreebDayMarkKinds);

export const createTaqreebDayMarkSchema = z.object({
  markDate: z.string().min(8).max(32),
  kind: taqreebDayMarkKindSchema.default("blocked"),
  hallId: z.string().uuid().optional().nullable(),
  branchId: z.string().uuid().optional().nullable(),
  note: z.string().max(1000).optional().nullable(),
});
export type CreateTaqreebDayMark = z.infer<typeof createTaqreebDayMarkSchema>;

export const updateTaqreebHallSchema = createTaqreebHallSchema.partial();
export const updateTaqreebCustomerSchema = createTaqreebCustomerSchema.partial();
export const updateTaqreebEmployeeSchema = createTaqreebEmployeeSchema.partial();

export const taqreebKitchenTicketStatuses = ["queued", "preparing", "ready", "served"] as const;
export const taqreebKitchenTicketStatusSchema = z.enum(taqreebKitchenTicketStatuses);
export type TaqreebKitchenTicketStatus = z.infer<typeof taqreebKitchenTicketStatusSchema>;

export const createTaqreebPosItemSchema = z.object({
  name: z.string().min(1).max(200),
  category: z.string().min(1).max(80).default("extras"),
  pricePkr: z.number().min(0).default(0),
  kitchenFlag: z.boolean().default(false),
  active: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
  branchId: z.string().uuid().optional().nullable(),
});
export type CreateTaqreebPosItem = z.infer<typeof createTaqreebPosItemSchema>;
export const updateTaqreebPosItemSchema = createTaqreebPosItemSchema.partial();
export type UpdateTaqreebPosItem = z.infer<typeof updateTaqreebPosItemSchema>;

export const createTaqreebPosSaleLineSchema = z.object({
  itemId: z.string().uuid().optional().nullable(),
  label: z.string().min(1).max(300),
  qty: z.number().int().min(1).default(1),
  unitPricePkr: z.number().min(0),
  kitchenFlag: z.boolean().default(false),
});

export const createTaqreebPosSaleSchema = z.object({
  hallId: z.string().uuid(),
  bookingId: z.string().uuid().optional().nullable(),
  customerName: z.string().max(200).optional().nullable(),
  note: z.string().max(2000).optional().nullable(),
  branchId: z.string().uuid().optional().nullable(),
  recordPayment: z.boolean().default(true),
  sendToKitchen: z.boolean().default(true),
  paymentMethod: taqreebPaymentMethodSchema.default("cash"),
  cashReceivedPkr: z.number().min(0).optional().nullable(),
  lines: z.array(createTaqreebPosSaleLineSchema).min(1),
});
export type CreateTaqreebPosSale = z.infer<typeof createTaqreebPosSaleSchema>;

export const createTaqreebKitchenTicketSchema = z.object({
  hallId: z.string().uuid(),
  bookingId: z.string().uuid().optional().nullable(),
  saleId: z.string().uuid().optional().nullable(),
  title: z.string().min(1).max(300),
  notes: z.string().max(2000).optional().nullable(),
  branchId: z.string().uuid().optional().nullable(),
  items: z
    .array(
      z.object({
        label: z.string().min(1).max(300),
        qty: z.number().int().min(1).default(1),
      }),
    )
    .min(1),
});
export type CreateTaqreebKitchenTicket = z.infer<typeof createTaqreebKitchenTicketSchema>;

export const updateTaqreebKitchenTicketSchema = z.object({
  status: taqreebKitchenTicketStatusSchema.optional(),
  notes: z.string().max(2000).optional().nullable(),
});
export type UpdateTaqreebKitchenTicket = z.infer<typeof updateTaqreebKitchenTicketSchema>;
