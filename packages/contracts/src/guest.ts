import { z } from "zod";
import { billPaymentSchema, paymentMethodSchema } from "./billing";

export const guestServiceKindSchema = z.enum([
  "call_waiter",
  "request_bill",
  "water",
  "help",
]);

export const guestOrderLineSchema = z.object({
  menuItemId: z.string().uuid().optional(),
  label: z.string().min(1).max(120),
  qty: z.number().int().positive().max(50),
  unitPrice: z.number().int().nonnegative(),
});

export const guestOrderModeSchema = z.enum(["dine-in", "takeaway"]);

export const guestCreateOrderSchema = z.object({
  menuToken: z.string().min(1),
  tableToken: z.string().min(1),
  /** Customer chooses dine-in at table or takeaway / pickup. */
  orderMode: guestOrderModeSchema.default("dine-in"),
  /**
   * Existing unpaid guest session for this table. Required to add-more when the
   * table is already booked; omitted/mismatched on a booked table is rejected.
   */
  guestOrderToken: z.string().min(1).optional(),
  lines: z.array(guestOrderLineSchema).min(1).max(40),
  notes: z.string().max(500).optional(),
  /** Daily staff PIN (hashed server-side); required when restaurant set today's PIN. */
  staffPin: z.string().min(4).max(8).optional(),
  clientLat: z.number().min(-90).max(90).optional(),
  clientLng: z.number().min(-180).max(180).optional(),
  /** Prevents duplicate KOT on retries. */
  idempotencyKey: z.string().min(8).max(64).optional(),
});

export const guestOrderStatusSchema = z.object({
  guestOrderToken: z.string(),
  orderRef: z.string(),
  tableNumber: z.string(),
  orderMode: guestOrderModeSchema.optional().default("dine-in"),
  priority: z.enum(["normal", "priority"]).optional().default("normal"),
  status: z.enum(["new", "cooking", "ready", "done"]),
  statusLabel: z.string(),
  totalPkr: z.number().int().nonnegative(),
  createdAt: z.string(),
  readyHint: z.string().nullable(),
  /** Items the customer ordered — shown on status / pay screens. */
  lines: z.array(guestOrderLineSchema).default([]),
  notes: z.string().nullable().optional(),
  billStatus: z.enum(["held", "completed", "void", "open"]).nullable().optional(),
  paid: z.boolean().optional(),
  payments: z.array(billPaymentSchema).optional(),
  /** Latest open/acked Call staff request for this table (waiter marks Attended). */
  staffCall: z
    .object({
      id: z.string().uuid(),
      kind: guestServiceKindSchema,
      status: z.enum(["open", "acked"]),
      note: z.string().nullable(),
      createdAt: z.string(),
    })
    .nullable()
    .optional(),
});

export const guestCreateOrderResponseSchema = z.object({
  guestOrderToken: z.string(),
  orderRef: z.string(),
  tableNumber: z.string(),
  /** Older API builds may omit these — default for client parse. */
  orderMode: guestOrderModeSchema.optional().default("dine-in"),
  priority: z.enum(["normal", "priority"]).optional().default("normal"),
  totalPkr: z.number().int().nonnegative(),
  kitchenStatus: z.enum(["new", "cooking", "ready", "done"]),
});

export const guestServiceRequestSchema = z.object({
  menuToken: z.string().min(1),
  tableToken: z.string().min(1),
  kind: guestServiceKindSchema.default("call_waiter"),
  note: z.string().max(200).optional(),
  staffPin: z.string().min(4).max(8).optional(),
  clientLat: z.number().min(-90).max(90).optional(),
  clientLng: z.number().min(-180).max(180).optional(),
});

export const guestFeedbackSchema = z.object({
  menuToken: z.string().min(1),
  tableToken: z.string().min(1),
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(500).optional(),
  orderRef: z.string().max(32).optional(),
});

export const guestFeedbackResponseSchema = z.object({
  ok: z.literal(true),
  googleReviewUrl: z.string().nullable(),
  thankYouMessage: z.string(),
});

/** Customer pay — split allowed; real JazzCash/Stripe gateway is a later phase. */
export const guestPaySchema = z.object({
  menuToken: z.string().min(1),
  tableToken: z.string().min(1),
  guestOrderToken: z.string().min(1),
  /**
   * `request_staff` — notify waiter with the payment plan (cash/card at table).
   * `settle` — close the held bill with the declared methods (split OK).
   */
  action: z.enum(["request_staff", "settle"]).default("request_staff"),
  payments: z.array(billPaymentSchema).min(1).max(8),
  note: z.string().max(200).optional(),
  staffPin: z.string().min(4).max(8).optional(),
  clientLat: z.number().min(-90).max(90).optional(),
  clientLng: z.number().min(-180).max(180).optional(),
});

export const guestPayResponseSchema = z.object({
  ok: z.literal(true),
  action: z.enum(["request_staff", "settle"]),
  paid: z.boolean(),
  totalPkr: z.number().int().nonnegative(),
  payments: z.array(billPaymentSchema),
  message: z.string(),
  onlineGatewayReady: z.literal(false),
});

export type GuestCreateOrder = z.infer<typeof guestCreateOrderSchema>;
export type GuestOrderStatus = z.infer<typeof guestOrderStatusSchema>;
export type GuestCreateOrderResponse = z.infer<typeof guestCreateOrderResponseSchema>;
export type GuestServiceRequest = z.infer<typeof guestServiceRequestSchema>;
export type GuestFeedback = z.infer<typeof guestFeedbackSchema>;
export type GuestFeedbackResponse = z.infer<typeof guestFeedbackResponseSchema>;
export type GuestPay = z.infer<typeof guestPaySchema>;
export type GuestPayResponse = z.infer<typeof guestPayResponseSchema>;
export type GuestPaymentMethod = z.infer<typeof paymentMethodSchema>;
export type GuestOrderMode = z.infer<typeof guestOrderModeSchema>;

export const guestStaffServiceRequestSchema = z.object({
  id: z.string().uuid(),
  tableId: z.string().uuid().nullable().optional().default(null),
  tableNumber: z.string(),
  kind: guestServiceKindSchema.optional().default("call_waiter"),
  note: z.string().nullable().optional().default(null),
  status: z.enum(["open", "acked", "done"]).optional().default("open"),
  routeTarget: z.enum(["waiter", "system"]).optional().default("system"),
  assignedWaiterId: z.string().uuid().nullable().optional().default(null),
  assignedWaiterName: z.string().nullable().optional().default(null),
  createdAt: z.string(),
  acknowledgedAt: z.string().nullable().optional().default(null),
  resolvedAt: z.string().nullable().optional().default(null),
});

export const updateGuestStaffServiceRequestSchema = z.object({
  status: z.enum(["acked", "done"]),
});

export type GuestStaffServiceRequest = z.infer<typeof guestStaffServiceRequestSchema>;
export type UpdateGuestStaffServiceRequest = z.infer<typeof updateGuestStaffServiceRequestSchema>;
