import { z } from "zod";

export const DEMO_SIGNUP_STATUSES = ["new", "contacted", "converted", "closed"] as const;
export const demoSignupStatusSchema = z.enum(DEMO_SIGNUP_STATUSES);
export type DemoSignupStatus = z.infer<typeof demoSignupStatusSchema>;

export const AZRA_MARKETING_SETTINGS_KEYS = {
  enabled: "azra_marketing_enabled",
  phone: "azra_marketing_phone",
  email: "azra_marketing_email",
  staffLinks: "azra_marketing_staff_links",
} as const;

export const publicDemoSignupSchema = z.object({
  fullName: z.string().trim().min(2).max(200),
  restaurantName: z.string().trim().min(2).max(200),
  email: z.string().trim().email().max(320),
  phone: z.string().trim().min(7).max(40),
  city: z.string().trim().max(120).optional().or(z.literal("")),
  branchCount: z.coerce.number().int().min(1).max(500).optional(),
  message: z.string().trim().max(2000).optional().or(z.literal("")),
  /** Honeypot — real users leave this empty. */
  website: z.string().max(200).optional().or(z.literal("")),
});
export type PublicDemoSignup = z.infer<typeof publicDemoSignupSchema>;

export const publicDemoSignupResultSchema = z.object({
  ok: z.literal(true),
  restaurantName: z.string(),
  email: z.string(),
  tempPassword: z.string(),
  licencePlan: z.string(),
  licenceExpiresAt: z.string().nullable(),
  loginPath: z.string(),
});
export type PublicDemoSignupResult = z.infer<typeof publicDemoSignupResultSchema>;

export const demoSignupSchema = z.object({
  id: z.string().uuid(),
  organizationId: z.string().uuid().nullable(),
  userId: z.string().uuid().nullable(),
  fullName: z.string(),
  restaurantName: z.string(),
  email: z.string(),
  phone: z.string(),
  city: z.string().nullable(),
  branchCount: z.number().int().nullable(),
  message: z.string().nullable(),
  tempPassword: z.string().nullable(),
  status: demoSignupStatusSchema,
  seenAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DemoSignup = z.infer<typeof demoSignupSchema>;

export const demoSignupListSchema = z.object({
  items: z.array(demoSignupSchema),
  unreadCount: z.number().int().nonnegative(),
  marketingEnabled: z.boolean(),
  staffLinksEnabled: z.boolean().optional().default(false),
});
export type DemoSignupList = z.infer<typeof demoSignupListSchema>;

export const updateDemoSignupSchema = z.object({
  status: demoSignupStatusSchema.optional(),
  seen: z.boolean().optional(),
});
export type UpdateDemoSignup = z.infer<typeof updateDemoSignupSchema>;
