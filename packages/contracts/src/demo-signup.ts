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
  country: z.string().trim().max(80).optional().or(z.literal("")),
  address: z.string().trim().max(300).optional().or(z.literal("")),
  roleTitle: z.string().trim().max(80).optional().or(z.literal("")),
  restaurantType: z.string().trim().max(80).optional().or(z.literal("")),
  currentSystem: z.string().trim().max(120).optional().or(z.literal("")),
  preferredContact: z.string().trim().max(40).optional().or(z.literal("")),
  branchCount: z.coerce.number().int().min(1).max(500).optional(),
  tableCount: z.coerce.number().int().min(0).max(5000).optional(),
  staffCount: z.coerce.number().int().min(0).max(5000).optional(),
  interests: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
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
  country: z.string().nullable().optional().default(null),
  address: z.string().nullable().optional().default(null),
  roleTitle: z.string().nullable().optional().default(null),
  restaurantType: z.string().nullable().optional().default(null),
  currentSystem: z.string().nullable().optional().default(null),
  preferredContact: z.string().nullable().optional().default(null),
  branchCount: z.number().int().nullable(),
  tableCount: z.number().int().nullable().optional().default(null),
  staffCount: z.number().int().nullable().optional().default(null),
  interests: z.string().nullable().optional().default(null),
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
