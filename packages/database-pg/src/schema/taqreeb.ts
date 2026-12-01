import { boolean, integer, numeric, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { organizations } from "./organizations";
import { popsBranches } from "./operations";

export const taqreebHalls = pgTable("taqreeb_halls", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  branchId: uuid("branch_id").references(() => popsBranches.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  capacity: integer("capacity").notNull().default(0),
  ratePkr: numeric("rate_pkr", { precision: 14, scale: 2 }).notNull().default("0"),
  active: boolean("active").notNull().default(true),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const taqreebCustomers = pgTable("taqreeb_customers", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  phone: text("phone"),
  email: text("email"),
  preferences: text("preferences"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const taqreebBookings = pgTable("taqreeb_bookings", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  branchId: uuid("branch_id").references(() => popsBranches.id, { onDelete: "set null" }),
  hallId: uuid("hall_id")
    .notNull()
    .references(() => taqreebHalls.id, { onDelete: "restrict" }),
  customerId: uuid("customer_id")
    .notNull()
    .references(() => taqreebCustomers.id, { onDelete: "restrict" }),
  title: text("title").notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  guestCount: integer("guest_count").notNull().default(0),
  packageName: text("package_name"),
  packageAmountPkr: numeric("package_amount_pkr", { precision: 14, scale: 2 }).notNull().default("0"),
  status: text("status").notNull().default("inquiry"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const taqreebPayments = pgTable("taqreeb_payments", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  bookingId: uuid("booking_id")
    .notNull()
    .references(() => taqreebBookings.id, { onDelete: "cascade" }),
  amountPkr: numeric("amount_pkr", { precision: 14, scale: 2 }).notNull(),
  method: text("method").notNull().default("cash"),
  status: text("status").notNull().default("paid"),
  dueDate: text("due_date"),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const taqreebExpenses = pgTable("taqreeb_expenses", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  branchId: uuid("branch_id").references(() => popsBranches.id, { onDelete: "set null" }),
  bookingId: uuid("booking_id").references(() => taqreebBookings.id, { onDelete: "set null" }),
  category: text("category").notNull(),
  amountPkr: numeric("amount_pkr", { precision: 14, scale: 2 }).notNull(),
  expenseDate: text("expense_date"),
  receiptUrl: text("receipt_url"),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const taqreebInvoices = pgTable("taqreeb_invoices", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  bookingId: uuid("booking_id")
    .notNull()
    .references(() => taqreebBookings.id, { onDelete: "cascade" }),
  invoiceNo: text("invoice_no").notNull(),
  totalPkr: numeric("total_pkr", { precision: 14, scale: 2 }).notNull().default("0"),
  paidPkr: numeric("paid_pkr", { precision: 14, scale: 2 }).notNull().default("0"),
  linesJson: text("lines_json"),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const taqreebEmployees = pgTable("taqreeb_employees", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  branchId: uuid("branch_id").references(() => popsBranches.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  jobTitle: text("job_title"),
  roleKey: text("role_key"),
  phone: text("phone"),
  salaryPkr: numeric("salary_pkr", { precision: 14, scale: 2 }).notNull().default("0"),
  active: boolean("active").notNull().default(true),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const taqreebAttendance = pgTable("taqreeb_attendance", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => taqreebEmployees.id, { onDelete: "cascade" }),
  workDate: text("work_date").notNull(),
  status: text("status").notNull().default("present"),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const taqreebLeave = pgTable("taqreeb_leave", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => taqreebEmployees.id, { onDelete: "cascade" }),
  fromDate: text("from_date").notNull(),
  toDate: text("to_date").notNull(),
  reason: text("reason"),
  status: text("status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const taqreebPayroll = pgTable("taqreeb_payroll", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => taqreebEmployees.id, { onDelete: "cascade" }),
  periodLabel: text("period_label").notNull(),
  amountPkr: numeric("amount_pkr", { precision: 14, scale: 2 }).notNull().default("0"),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const taqreebPerformance = pgTable("taqreeb_performance", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => taqreebEmployees.id, { onDelete: "cascade" }),
  rating: integer("rating").notNull().default(3),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const taqreebCommunications = pgTable("taqreeb_communications", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  customerId: uuid("customer_id")
    .notNull()
    .references(() => taqreebCustomers.id, { onDelete: "cascade" }),
  channel: text("channel").notNull().default("note"),
  summary: text("summary").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const taqreebNotifications = pgTable("taqreeb_notifications", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  channel: text("channel").notNull(),
  templateKey: text("template_key").notNull(),
  recipient: text("recipient"),
  payloadJson: text("payload_json"),
  status: text("status").notNull().default("queued"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
});

/** Calendar day marks — blocked / hold / payment_due / paid */
export const taqreebDayMarks = pgTable("taqreeb_day_marks", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  branchId: uuid("branch_id").references(() => popsBranches.id, { onDelete: "set null" }),
  hallId: uuid("hall_id").references(() => taqreebHalls.id, { onDelete: "cascade" }),
  markDate: text("mark_date").notNull(),
  kind: text("kind").notNull().default("blocked"),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Banquet POS extras catalog */
export const taqreebPosItems = pgTable("taqreeb_pos_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  branchId: uuid("branch_id").references(() => popsBranches.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  category: text("category").notNull().default("extras"),
  pricePkr: numeric("price_pkr", { precision: 14, scale: 2 }).notNull().default("0"),
  kitchenFlag: boolean("kitchen_flag").notNull().default(false),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Banquet POS sale header */
export const taqreebPosSales = pgTable("taqreeb_pos_sales", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  branchId: uuid("branch_id").references(() => popsBranches.id, { onDelete: "set null" }),
  hallId: uuid("hall_id")
    .notNull()
    .references(() => taqreebHalls.id, { onDelete: "restrict" }),
  bookingId: uuid("booking_id").references(() => taqreebBookings.id, { onDelete: "set null" }),
  customerName: text("customer_name"),
  totalPkr: numeric("total_pkr", { precision: 14, scale: 2 }).notNull().default("0"),
  status: text("status").notNull().default("paid"),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Banquet POS sale lines */
export const taqreebPosSaleLines = pgTable("taqreeb_pos_sale_lines", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  saleId: uuid("sale_id")
    .notNull()
    .references(() => taqreebPosSales.id, { onDelete: "cascade" }),
  itemId: uuid("item_id").references(() => taqreebPosItems.id, { onDelete: "set null" }),
  label: text("label").notNull(),
  qty: integer("qty").notNull().default(1),
  unitPricePkr: numeric("unit_price_pkr", { precision: 14, scale: 2 }).notNull().default("0"),
  kitchenFlag: boolean("kitchen_flag").notNull().default(false),
});

/** Per-hall catering kitchen tickets */
export const taqreebKitchenTickets = pgTable("taqreeb_kitchen_tickets", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  branchId: uuid("branch_id").references(() => popsBranches.id, { onDelete: "set null" }),
  hallId: uuid("hall_id")
    .notNull()
    .references(() => taqreebHalls.id, { onDelete: "restrict" }),
  bookingId: uuid("booking_id").references(() => taqreebBookings.id, { onDelete: "set null" }),
  saleId: uuid("sale_id").references(() => taqreebPosSales.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  notes: text("notes"),
  status: text("status").notNull().default("queued"),
  itemsJson: text("items_json").notNull().default("[]"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
