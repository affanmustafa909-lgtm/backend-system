import { boolean, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

/**
 * A business / client installation.
 * `systemType` permanently binds the tenant to one business system module.
 */
export const organizations = pgTable("organizations", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  /** restaurant | pharmacy | general_store | grocery | retail | … */
  systemType: text("system_type").notNull().default("restaurant"),
  /** active | inactive | suspended | deleted */
  status: text("status").notNull().default("active"),
  licenceKey: text("licence_key"),
  /** trial_5 | monthly_30 | standard | demo | custom… */
  licencePlan: text("licence_plan"),
  licenceExpiresAt: timestamp("licence_expires_at", { withTimezone: true }),
  /**
   * Super Admin module ceiling for this business (POPS_MODULE_ACCESS ids).
   * null = all modules allowed; [] = lock down to basic ERP only.
   */
  enabledModules: jsonb("enabled_modules").$type<string[] | null>(),
  /** Super Admin: show FBR section to this business (Admin controls Active). */
  fbrAllowed: boolean("fbr_allowed").notNull().default(false),
  /** Super Admin: show FPRA section (Admin controls Active). */
  praFakeAllowed: boolean("pra_fake_allowed").notNull().default(false),
  /** Super Admin: show Real PRA section (Admin controls Active). */
  praRealAllowed: boolean("pra_real_allowed").notNull().default(false),
  /** Org Admin Active: FBR integration on/off. */
  fbrEnabled: boolean("fbr_enabled").notNull().default(false),
  /**
   * Legacy “any PRA” Active flag. Kept in sync as (praFakeEnabled || praRealEnabled).
   */
  praEnabled: boolean("pra_enabled").notNull().default(false),
  /** Org Admin Active: FPRA (local fiscal slip + QR). */
  praFakeEnabled: boolean("pra_fake_enabled").notNull().default(false),
  /** Org Admin Active: Real PRA (e-IMS / live submit). */
  praRealEnabled: boolean("pra_real_enabled").notNull().default(false),
  /** Monotonic FPRA invoice sequence (used to build real-looking alphanumeric Invoice #). */
  praFakeInvoiceSeq: integer("pra_fake_invoice_seq").notNull().default(0),
  /**
   * Stable public token for customer menu QR (one per restaurant / ice-cream business).
   * Same QR for all tables; customers view menu only.
   */
  publicMenuSlug: text("public_menu_slug"),
  /** When false, house `/m/{slug}` customer link is inactive. */
  publicMenuEnabled: boolean("public_menu_enabled").notNull().default(true),
  /** When false, customer menu hides restaurant name / brand hero. */
  publicMenuShowBranding: boolean("public_menu_show_branding").notNull().default(true),
  /**
   * Stable public token for reservation QR `/r/{slug}`.
   * Guests submit pending requests only; staff confirm later.
   */
  publicReservationSlug: text("public_reservation_slug"),
  /** When false, reservation `/r/{slug}` link is inactive. */
  publicReservationEnabled: boolean("public_reservation_enabled").notNull().default(true),
  /** bcrypt hash of the daily guest-order PIN (never store plain PIN). */
  guestOrderPinHash: text("guest_order_pin_hash"),
  /** Branch-local calendar date (YYYY-MM-DD) the PIN is valid for. */
  guestOrderPinDate: text("guest_order_pin_date"),
  /** Geofence radius in meters for table QR orders (0 = disabled). Default 100. */
  guestGeoRadiusM: integer("guest_geo_radius_m").notNull().default(100),
  /** Minimum seconds between new guest order submissions per table. */
  guestOrderCooldownSec: integer("guest_order_cooldown_sec").notNull().default(45),
  /** Max guest order creates per table per rolling hour. */
  guestMaxOrdersPerHour: integer("guest_max_orders_per_hour").notNull().default(12),
  /** Super Admin: unlock AI Camera Monitoring for this business. */
  aiCameraMonitoringAllowed: boolean("ai_camera_monitoring_allowed").notNull().default(false),
  /** Org Admin Active: AI Camera Monitoring on/off (org-wide, all branches). */
  aiCameraMonitoringEnabled: boolean("ai_camera_monitoring_enabled").notNull().default(false),
  createdBy: uuid("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
