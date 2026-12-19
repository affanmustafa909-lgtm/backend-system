import { integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { organizations } from "./organizations";
import { users } from "./users";

/** Public Azra OS marketing / Book Demo leads. Super Admin only. */
export const demoSignups = pgTable("demo_signups", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id, {
    onDelete: "set null",
  }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  fullName: text("full_name").notNull(),
  restaurantName: text("restaurant_name").notNull(),
  email: text("email").notNull(),
  phone: text("phone").notNull(),
  city: text("city"),
  branchCount: integer("branch_count"),
  message: text("message"),
  /** Support-desk copy of the auto-generated login password. */
  tempPassword: text("temp_password"),
  /** new | contacted | converted | closed */
  status: text("status").notNull().default("new"),
  seenAt: timestamp("seen_at", { withTimezone: true }),
  ip: text("ip"),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
