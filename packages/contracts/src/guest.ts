import { z } from "zod";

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

export const guestCreateOrderSchema = z.object({
  menuToken: z.string().min(1),
  tableToken: z.string().min(1),
  lines: z.array(guestOrderLineSchema).min(1).max(40),
  notes: z.string().max(500).optional(),
});

export const guestOrderStatusSchema = z.object({
  guestOrderToken: z.string(),
  orderRef: z.string(),
  tableNumber: z.string(),
  status: z.enum(["new", "cooking", "ready", "done"]),
  statusLabel: z.string(),
  totalPkr: z.number().int().nonnegative(),
  createdAt: z.string(),
  readyHint: z.string().nullable(),
});

export const guestCreateOrderResponseSchema = z.object({
  guestOrderToken: z.string(),
  orderRef: z.string(),
  tableNumber: z.string(),
  totalPkr: z.number().int().nonnegative(),
  kitchenStatus: z.enum(["new", "cooking", "ready", "done"]),
});

export const guestServiceRequestSchema = z.object({
  menuToken: z.string().min(1),
  tableToken: z.string().min(1),
  kind: guestServiceKindSchema.default("call_waiter"),
  note: z.string().max(200).optional(),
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

export type GuestCreateOrder = z.infer<typeof guestCreateOrderSchema>;
export type GuestOrderStatus = z.infer<typeof guestOrderStatusSchema>;
export type GuestCreateOrderResponse = z.infer<typeof guestCreateOrderResponseSchema>;
export type GuestServiceRequest = z.infer<typeof guestServiceRequestSchema>;
export type GuestFeedback = z.infer<typeof guestFeedbackSchema>;
export type GuestFeedbackResponse = z.infer<typeof guestFeedbackResponseSchema>;
