import { boolean, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { organizations } from "./organizations";
import { popsBranches } from "./operations";

export const popsSeatingSections = pgTable("pops_seating_sections", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  branchId: uuid("branch_id")
    .notNull()
    .references(() => popsBranches.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const popsTables = pgTable("pops_tables", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  branchId: uuid("branch_id")
    .notNull()
    .references(() => popsBranches.id, { onDelete: "cascade" }),
  sectionId: uuid("section_id")
    .notNull()
    .references(() => popsSeatingSections.id, { onDelete: "cascade" }),
  tableNumber: text("table_number").notNull(),
  seats: integer("seats").notNull().default(4),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  /** Unguessable token for customer QR `/m/{menuToken}/t/{publicQrToken}`. */
  publicQrToken: text("public_qr_token"),
  /** When false, this table’s customer QR link is inactive (POS table still usable). */
  customerQrEnabled: boolean("customer_qr_enabled").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Guest “Call staff” / service requests from table QR. */
export const popsGuestServiceRequests = pgTable("pops_guest_service_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  branchId: uuid("branch_id")
    .notNull()
    .references(() => popsBranches.id, { onDelete: "cascade" }),
  tableId: uuid("table_id").references(() => popsTables.id, { onDelete: "set null" }),
  tableNumber: text("table_number").notNull(),
  kind: text("kind").notNull().default("call_waiter"),
  note: text("note"),
  status: text("status").notNull().default("open"),
  /** Waiter currently on this table (from open KOT / held bill). Null → routed to system. */
  assignedWaiterId: uuid("assigned_waiter_id"),
  assignedWaiterName: text("assigned_waiter_name"),
  /** waiter = notify assigned server first; system = floor-wide / admin alerts */
  routeTarget: text("route_target").notNull().default("system"),
  acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Guest feedback / review from table QR journey. */
export const popsGuestFeedback = pgTable("pops_guest_feedback", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  branchId: uuid("branch_id")
    .notNull()
    .references(() => popsBranches.id, { onDelete: "cascade" }),
  tableId: uuid("table_id").references(() => popsTables.id, { onDelete: "set null" }),
  tableNumber: text("table_number"),
  orderRef: text("order_ref"),
  rating: integer("rating").notNull(),
  comment: text("comment"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
