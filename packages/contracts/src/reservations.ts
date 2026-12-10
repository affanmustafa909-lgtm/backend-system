import { z } from "zod";

export const reservationStatusSchema = z.enum([
  "pending",
  "contacted",
  "confirmed",
  "checked_in",
  "seated",
  "completed",
  "cancelled",
  "rejected",
  "no_show",
]);

export const publicReservationInfoSchema = z.object({
  restaurantName: z.string(),
  branchName: z.string(),
  branchCode: z.string(),
  reservationToken: z.string().min(1),
  enabled: z.boolean(),
  path: z.string().min(1),
  maxGuests: z.number().int().positive().max(200).optional().default(20),
  defaultDurationMinutes: z.number().int().min(30).max(300).optional().default(90),
});

export const publicCreateReservationSchema = z.object({
  reservationToken: z.string().min(1),
  guestName: z.string().min(1).max(80),
  guestPhone: z.string().min(5).max(30),
  guestCount: z.number().int().min(1).max(40),
  preferredAt: z.string().datetime(),
  durationMinutes: z.number().int().min(30).max(300).optional().default(90),
  partyNotes: z.string().max(400).optional(),
});

export const publicCreateReservationResponseSchema = z.object({
  reference: z.string().min(1),
  status: z.literal("pending"),
  preferredAt: z.string(),
  guestCount: z.number().int().positive(),
  message: z.string(),
});

/** Guest-visible reservation status (no staff fields). */
export const publicReservationStatusSchema = z.object({
  reference: z.string().min(1),
  status: reservationStatusSchema,
  guestName: z.string(),
  guestPhone: z.string(),
  guestCount: z.number().int().positive(),
  preferredAt: z.string(),
  durationMinutes: z.number().int().positive(),
  endsAt: z.string(),
  partyNotes: z.string().nullable().optional(),
  tableNumber: z.string().nullable().optional(),
  message: z.string().optional(),
});

export const staffReservationSchema = z.object({
  id: z.string().uuid(),
  branchId: z.string().uuid(),
  reference: z.string().min(1),
  status: reservationStatusSchema,
  guestName: z.string(),
  guestPhone: z.string(),
  guestCount: z.number().int().positive(),
  preferredAt: z.string(),
  durationMinutes: z.number().int().positive(),
  endsAt: z.string(),
  tableId: z.string().uuid().nullable(),
  tableNumber: z.string().nullable(),
  partyNotes: z.string().nullable(),
  staffNotes: z.string().nullable(),
  contactedAt: z.string().nullable(),
  confirmedAt: z.string().nullable(),
  checkedInAt: z.string().nullable(),
  seatedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  rejectedAt: z.string().nullable(),
  noShowAt: z.string().nullable(),
  seatedOrderRef: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const updateStaffReservationSchema = z.object({
  status: reservationStatusSchema.optional(),
  tableId: z.string().uuid().nullable().optional(),
  preferredAt: z.string().datetime().optional(),
  durationMinutes: z.number().int().min(30).max(300).optional(),
  staffNotes: z.string().max(2000).nullable().optional(),
  seatAndOpenOrder: z.boolean().optional(),
});

export const listReservationsQuerySchema = z.object({
  branchCode: z.string().min(1).optional(),
  status: reservationStatusSchema.optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});

export const restaurantReservationQrSchema = z.object({
  reservationToken: z.string().min(1),
  restaurantName: z.string(),
  branchCode: z.string(),
  branchName: z.string(),
  path: z.string().min(1),
  enabled: z.boolean().optional().default(true),
});

export const setPublicReservationEnabledSchema = z.object({
  enabled: z.boolean(),
});

/** Staff settings for guest QR security (PIN, geo, rate limits). */
export const guestSecuritySettingsSchema = z.object({
  pinSet: z.boolean(),
  pinDate: z.string().nullable(),
  geoRadiusM: z.number().int().nonnegative(),
  orderCooldownSec: z.number().int().nonnegative(),
  maxOrdersPerHour: z.number().int().positive(),
  branchLatitude: z.string().nullable(),
  branchLongitude: z.string().nullable(),
  timezone: z.string(),
});

export const updateGuestSecuritySettingsSchema = z.object({
  pin: z.string().regex(/^\d{4,8}$/).nullable().optional(),
  geoRadiusM: z.number().int().min(0).max(5000).optional(),
  orderCooldownSec: z.number().int().min(0).max(3600).optional(),
  maxOrdersPerHour: z.number().int().min(1).max(100).optional(),
  branchLatitude: z.string().nullable().optional(),
  branchLongitude: z.string().nullable().optional(),
  timezone: z.string().min(1).optional(),
});

export type ReservationStatus = z.infer<typeof reservationStatusSchema>;
export type PublicReservationInfo = z.infer<typeof publicReservationInfoSchema>;
export type PublicCreateReservation = z.infer<typeof publicCreateReservationSchema>;
export type PublicCreateReservationResponse = z.infer<typeof publicCreateReservationResponseSchema>;
export type PublicReservationStatus = z.infer<typeof publicReservationStatusSchema>;
export type StaffReservation = z.infer<typeof staffReservationSchema>;
export type UpdateStaffReservation = z.infer<typeof updateStaffReservationSchema>;
export type ListReservationsQuery = z.infer<typeof listReservationsQuerySchema>;
export type RestaurantReservationQr = z.infer<typeof restaurantReservationQrSchema>;
export type SetPublicReservationEnabled = z.infer<typeof setPublicReservationEnabledSchema>;
export type GuestSecuritySettings = z.infer<typeof guestSecuritySettingsSchema>;
export type UpdateGuestSecuritySettings = z.infer<typeof updateGuestSecuritySettingsSchema>;