-- Taqreeb banquet / marriage hall tables (idempotent).

CREATE TABLE IF NOT EXISTS taqreeb_halls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL,
  name text NOT NULL,
  capacity integer NOT NULL DEFAULT 0,
  rate_pkr numeric(14,2) NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS taqreeb_customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  phone text,
  email text,
  preferences text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS taqreeb_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL,
  hall_id uuid NOT NULL REFERENCES taqreeb_halls(id) ON DELETE RESTRICT,
  customer_id uuid NOT NULL REFERENCES taqreeb_customers(id) ON DELETE RESTRICT,
  title text NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  guest_count integer NOT NULL DEFAULT 0,
  package_name text,
  package_amount_pkr numeric(14,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'inquiry',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS taqreeb_bookings_hall_time_idx ON taqreeb_bookings (hall_id, starts_at, ends_at);
CREATE INDEX IF NOT EXISTS taqreeb_bookings_org_idx ON taqreeb_bookings (organization_id);

CREATE TABLE IF NOT EXISTS taqreeb_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL REFERENCES taqreeb_bookings(id) ON DELETE CASCADE,
  amount_pkr numeric(14,2) NOT NULL,
  method text NOT NULL DEFAULT 'cash',
  status text NOT NULL DEFAULT 'paid',
  due_date text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS taqreeb_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL,
  booking_id uuid REFERENCES taqreeb_bookings(id) ON DELETE SET NULL,
  category text NOT NULL,
  amount_pkr numeric(14,2) NOT NULL,
  expense_date text,
  receipt_url text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS taqreeb_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL REFERENCES taqreeb_bookings(id) ON DELETE CASCADE,
  invoice_no text NOT NULL,
  total_pkr numeric(14,2) NOT NULL DEFAULT 0,
  paid_pkr numeric(14,2) NOT NULL DEFAULT 0,
  lines_json text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS taqreeb_employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL,
  name text NOT NULL,
  job_title text,
  role_key text,
  phone text,
  salary_pkr numeric(14,2) NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS taqreeb_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES taqreeb_employees(id) ON DELETE CASCADE,
  work_date text NOT NULL,
  status text NOT NULL DEFAULT 'present',
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS taqreeb_leave (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES taqreeb_employees(id) ON DELETE CASCADE,
  from_date text NOT NULL,
  to_date text NOT NULL,
  reason text,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS taqreeb_payroll (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES taqreeb_employees(id) ON DELETE CASCADE,
  period_label text NOT NULL,
  amount_pkr numeric(14,2) NOT NULL DEFAULT 0,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS taqreeb_performance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES taqreeb_employees(id) ON DELETE CASCADE,
  rating integer NOT NULL DEFAULT 3,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS taqreeb_communications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES taqreeb_customers(id) ON DELETE CASCADE,
  channel text NOT NULL DEFAULT 'note',
  summary text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS taqreeb_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  channel text NOT NULL,
  template_key text NOT NULL,
  recipient text,
  payload_json text,
  status text NOT NULL DEFAULT 'queued',
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);

-- Calendar day marks: blocked / hold / payment_due / paid (mark & unmark)
CREATE TABLE IF NOT EXISTS taqreeb_day_marks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL,
  hall_id uuid REFERENCES taqreeb_halls(id) ON DELETE CASCADE,
  mark_date text NOT NULL,
  kind text NOT NULL DEFAULT 'blocked',
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS taqreeb_day_marks_org_date_idx
  ON taqreeb_day_marks (organization_id, mark_date);

CREATE UNIQUE INDEX IF NOT EXISTS taqreeb_day_marks_unique_idx
  ON taqreeb_day_marks (
    organization_id,
    mark_date,
    kind,
    coalesce(hall_id, '00000000-0000-0000-0000-000000000000'::uuid)
  );

-- Banquet POS catalog
CREATE TABLE IF NOT EXISTS taqreeb_pos_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'extras',
  price_pkr numeric(14, 2) NOT NULL DEFAULT 0,
  kitchen_flag boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS taqreeb_pos_items_org_idx ON taqreeb_pos_items (organization_id);

CREATE TABLE IF NOT EXISTS taqreeb_pos_sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL,
  hall_id uuid NOT NULL REFERENCES taqreeb_halls(id) ON DELETE RESTRICT,
  booking_id uuid REFERENCES taqreeb_bookings(id) ON DELETE SET NULL,
  customer_name text,
  total_pkr numeric(14, 2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'paid',
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS taqreeb_pos_sales_org_hall_idx ON taqreeb_pos_sales (organization_id, hall_id, created_at DESC);

CREATE TABLE IF NOT EXISTS taqreeb_pos_sale_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  sale_id uuid NOT NULL REFERENCES taqreeb_pos_sales(id) ON DELETE CASCADE,
  item_id uuid REFERENCES taqreeb_pos_items(id) ON DELETE SET NULL,
  label text NOT NULL,
  qty integer NOT NULL DEFAULT 1,
  unit_price_pkr numeric(14, 2) NOT NULL DEFAULT 0,
  kitchen_flag boolean NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS taqreeb_pos_sale_lines_sale_idx ON taqreeb_pos_sale_lines (sale_id);

CREATE TABLE IF NOT EXISTS taqreeb_kitchen_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL,
  hall_id uuid NOT NULL REFERENCES taqreeb_halls(id) ON DELETE RESTRICT,
  booking_id uuid REFERENCES taqreeb_bookings(id) ON DELETE SET NULL,
  sale_id uuid REFERENCES taqreeb_pos_sales(id) ON DELETE SET NULL,
  title text NOT NULL,
  notes text,
  status text NOT NULL DEFAULT 'queued',
  items_json text NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS taqreeb_kitchen_tickets_org_hall_idx
  ON taqreeb_kitchen_tickets (organization_id, hall_id, status, created_at DESC);
