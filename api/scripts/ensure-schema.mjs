/**
 * Idempotent ALTER TABLE for columns drizzle-kit push sometimes skips on
 * existing Railway databases. Run after `drizzle-kit push`.
 *
 * Uses `pg` from packages/database-pg (always present in the Docker image).
 */
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveWorkspaceRoot } from "./resolve-workspace.mjs";

/** EducationFlow DDL files — Railway boot previously skipped these when `users` already existed. */
const EDUCATION_SCHEMA_FILES = [
  "education-schema.sql",
  "education-schema-extended.sql",
  "education-schema-missing.sql",
];

/** Embroidery production DDL (packages/database-pg/sql). */
const EMBROIDERY_SCHEMA_FILES = [
  "ensure_embroidery_tables.sql",
  "ensure_embroidery_design_file_columns.sql",
];

/** Factory-native inventory / CN / daily / accounts DDL. */
const FACTORY_SCHEMA_FILES = [
  "ensure_factory_tables.sql",
  "ensure_factory_depth.sql",
  "ensure_factory_extra_modules.sql",
];

/** Taqreeb hall / booking DDL. */
const TAQREEB_SCHEMA_FILES = ["ensure_taqreeb_tables.sql"];

/** Restaurant AI conversations DDL. */
const RESTAURANT_AI_SCHEMA_FILES = ["ensure_restaurant_ai_tables.sql"];

const STATEMENTS = [
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS last_set_password text`,
  `CREATE TABLE IF NOT EXISTS demo_signups (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid REFERENCES organizations(id) ON DELETE SET NULL,
    user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    full_name text NOT NULL,
    restaurant_name text NOT NULL,
    email text NOT NULL,
    phone text NOT NULL,
    city text,
    country text,
    address text,
    role_title text,
    restaurant_type text,
    current_system text,
    preferred_contact text,
    branch_count integer,
    table_count integer,
    staff_count integer,
    interests text,
    message text,
    temp_password text,
    status text NOT NULL DEFAULT 'new',
    seen_at timestamptz,
    ip text,
    user_agent text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS demo_signups_created_idx ON demo_signups (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS demo_signups_email_idx ON demo_signups (email)`,
  `CREATE INDEX IF NOT EXISTS demo_signups_seen_idx ON demo_signups (seen_at)`,
  `ALTER TABLE demo_signups ADD COLUMN IF NOT EXISTS country text`,
  `ALTER TABLE demo_signups ADD COLUMN IF NOT EXISTS address text`,
  `ALTER TABLE demo_signups ADD COLUMN IF NOT EXISTS role_title text`,
  `ALTER TABLE demo_signups ADD COLUMN IF NOT EXISTS restaurant_type text`,
  `ALTER TABLE demo_signups ADD COLUMN IF NOT EXISTS current_system text`,
  `ALTER TABLE demo_signups ADD COLUMN IF NOT EXISTS preferred_contact text`,
  `ALTER TABLE demo_signups ADD COLUMN IF NOT EXISTS table_count integer`,
  `ALTER TABLE demo_signups ADD COLUMN IF NOT EXISTS staff_count integer`,
  `ALTER TABLE demo_signups ADD COLUMN IF NOT EXISTS interests text`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret_enc text`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled_at timestamptz`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_pending_secret_enc text`,
  `ALTER TABLE pops_tables ADD COLUMN IF NOT EXISTS public_qr_token text`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pops_tables_public_qr_token_uidx ON pops_tables (public_qr_token) WHERE public_qr_token IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS pops_guest_service_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    table_id uuid REFERENCES pops_tables(id) ON DELETE SET NULL,
    table_number text NOT NULL,
    kind text NOT NULL DEFAULT 'call_waiter',
    note text,
    status text NOT NULL DEFAULT 'open',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE pops_guest_service_requests ADD COLUMN IF NOT EXISTS assigned_waiter_id uuid`,
  `ALTER TABLE pops_guest_service_requests ADD COLUMN IF NOT EXISTS assigned_waiter_name text`,
  `ALTER TABLE pops_guest_service_requests ADD COLUMN IF NOT EXISTS route_target text NOT NULL DEFAULT 'system'`,
  `ALTER TABLE pops_guest_service_requests ADD COLUMN IF NOT EXISTS acknowledged_at timestamptz`,
  `ALTER TABLE pops_guest_service_requests ADD COLUMN IF NOT EXISTS resolved_at timestamptz`,
  `CREATE TABLE IF NOT EXISTS pops_guest_feedback (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    table_id uuid REFERENCES pops_tables(id) ON DELETE SET NULL,
    table_number text,
    order_ref text,
    rating integer NOT NULL,
    comment text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE organization_memberships ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true`,
  `ALTER TABLE organization_memberships ADD COLUMN IF NOT EXISTS nav_allowlist jsonb`,
  `ALTER TABLE organization_memberships ADD COLUMN IF NOT EXISTS last_activity_at timestamptz`,
  `ALTER TABLE organization_memberships ADD COLUMN IF NOT EXISTS staff_pin_hash text`,
  `ALTER TABLE pops_cash_movements ADD COLUMN IF NOT EXISTS employee_id uuid`,
  `ALTER TABLE pops_cash_movements ADD COLUMN IF NOT EXISTS party_kind text`,
  `ALTER TABLE pops_cash_movements ADD COLUMN IF NOT EXISTS client_request_id text`,
  `ALTER TABLE organizations ADD COLUMN IF NOT EXISTS enabled_modules jsonb`,
  `ALTER TABLE organizations ADD COLUMN IF NOT EXISTS fbr_allowed boolean NOT NULL DEFAULT false`,
  `ALTER TABLE organizations ADD COLUMN IF NOT EXISTS pra_fake_allowed boolean NOT NULL DEFAULT false`,
  `ALTER TABLE organizations ADD COLUMN IF NOT EXISTS pra_real_allowed boolean NOT NULL DEFAULT false`,
  `ALTER TABLE organizations ADD COLUMN IF NOT EXISTS fbr_enabled boolean NOT NULL DEFAULT false`,
  `ALTER TABLE organizations ADD COLUMN IF NOT EXISTS pra_enabled boolean NOT NULL DEFAULT false`,
  `ALTER TABLE organizations ADD COLUMN IF NOT EXISTS pra_fake_enabled boolean NOT NULL DEFAULT false`,
  `ALTER TABLE organizations ADD COLUMN IF NOT EXISTS pra_real_enabled boolean NOT NULL DEFAULT false`,
  `ALTER TABLE organizations ADD COLUMN IF NOT EXISTS pra_fake_invoice_seq integer NOT NULL DEFAULT 0`,
  `ALTER TABLE organizations ADD COLUMN IF NOT EXISTS public_menu_slug text`,
  `ALTER TABLE organizations ADD COLUMN IF NOT EXISTS public_menu_enabled boolean NOT NULL DEFAULT true`,
  `ALTER TABLE organizations ADD COLUMN IF NOT EXISTS public_menu_show_branding boolean NOT NULL DEFAULT true`,
  `ALTER TABLE organizations ADD COLUMN IF NOT EXISTS public_reservation_slug text`,
  `ALTER TABLE organizations ADD COLUMN IF NOT EXISTS public_reservation_enabled boolean NOT NULL DEFAULT true`,
  `ALTER TABLE organizations ADD COLUMN IF NOT EXISTS guest_order_pin_hash text`,
  `ALTER TABLE organizations ADD COLUMN IF NOT EXISTS guest_order_pin_date text`,
  `ALTER TABLE organizations ADD COLUMN IF NOT EXISTS guest_geo_radius_m integer NOT NULL DEFAULT 100`,
  `ALTER TABLE organizations ADD COLUMN IF NOT EXISTS guest_order_cooldown_sec integer NOT NULL DEFAULT 45`,
  `ALTER TABLE organizations ADD COLUMN IF NOT EXISTS guest_max_orders_per_hour integer NOT NULL DEFAULT 12`,
  `ALTER TABLE organizations ADD COLUMN IF NOT EXISTS ai_camera_monitoring_allowed boolean NOT NULL DEFAULT false`,
  `ALTER TABLE organizations ADD COLUMN IF NOT EXISTS ai_camera_monitoring_enabled boolean NOT NULL DEFAULT false`,
  // Restaurant AI — keep early in STATEMENTS so Railway bootstrap timeout cannot skip these.
  `CREATE TABLE IF NOT EXISTS pops_ai_conversations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title text NOT NULL DEFAULT 'New conversation',
    locale text NOT NULL DEFAULT 'en',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    deleted_at timestamptz
  )`,
  `CREATE INDEX IF NOT EXISTS pops_ai_conversations_org_user_idx
    ON pops_ai_conversations (organization_id, user_id)`,
  `CREATE TABLE IF NOT EXISTS pops_ai_messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id uuid NOT NULL REFERENCES pops_ai_conversations(id) ON DELETE CASCADE,
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    role text NOT NULL,
    content text NOT NULL,
    tool_trace_json jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS pops_ai_messages_conversation_idx
    ON pops_ai_messages (conversation_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS pops_ai_messages_org_idx
    ON pops_ai_messages (organization_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS organizations_public_menu_slug_uidx ON organizations (public_menu_slug) WHERE public_menu_slug IS NOT NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS organizations_public_reservation_slug_uidx ON organizations (public_reservation_slug) WHERE public_reservation_slug IS NOT NULL`,
  `ALTER TABLE pops_branches ADD COLUMN IF NOT EXISTS latitude text`,
  `ALTER TABLE pops_branches ADD COLUMN IF NOT EXISTS longitude text`,
  `ALTER TABLE pops_branches ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'Asia/Karachi'`,
  `ALTER TABLE pops_tables ADD COLUMN IF NOT EXISTS customer_qr_enabled boolean NOT NULL DEFAULT true`,
  `CREATE TABLE IF NOT EXISTS pops_guest_order_guards (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    table_id uuid REFERENCES pops_tables(id) ON DELETE SET NULL,
    table_token text NOT NULL,
    idempotency_key text,
    order_ref text,
    kind text NOT NULL DEFAULT 'order',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pops_guest_order_guards_idem_uidx ON pops_guest_order_guards (organization_id, idempotency_key) WHERE idempotency_key IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS pops_guest_order_guards_table_created_idx ON pops_guest_order_guards (organization_id, table_token, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS pops_table_reservations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    reference text NOT NULL,
    status text NOT NULL DEFAULT 'pending',
    guest_name text NOT NULL,
    guest_phone text NOT NULL,
    guest_count integer NOT NULL,
    preferred_at timestamptz NOT NULL,
    duration_minutes integer NOT NULL DEFAULT 90,
    ends_at timestamptz NOT NULL,
    table_id uuid REFERENCES pops_tables(id) ON DELETE SET NULL,
    table_number text,
    party_notes text,
    preorder_lines_json text,
    staff_notes text,
    contacted_at timestamptz,
    confirmed_at timestamptz,
    checked_in_at timestamptz,
    seated_at timestamptz,
    completed_at timestamptz,
    cancelled_at timestamptz,
    rejected_at timestamptz,
    no_show_at timestamptz,
    seated_order_ref text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE pops_table_reservations ADD COLUMN IF NOT EXISTS preorder_lines_json text`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pops_table_reservations_reference_uidx ON pops_table_reservations (organization_id, reference)`,
  `CREATE INDEX IF NOT EXISTS pops_table_reservations_branch_time_idx ON pops_table_reservations (branch_id, preferred_at)`,
  `CREATE INDEX IF NOT EXISTS pops_table_reservations_table_overlap_idx ON pops_table_reservations (table_id, preferred_at, ends_at) WHERE table_id IS NOT NULL AND status IN ('confirmed','checked_in','seated')`,
  `ALTER TABLE pops_menu_items ADD COLUMN IF NOT EXISTS simple_price boolean NOT NULL DEFAULT false`,
  // EducationFlow — live DB was missing capacity (GET /v1/education/batches → 500).
  `ALTER TABLE education_batches ADD COLUMN IF NOT EXISTS capacity integer`,
  // General Store core tables (create if drizzle push skipped them on Railway).
  `CREATE TABLE IF NOT EXISTS store_categories (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    name text NOT NULL,
    parent_id uuid,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS store_brands (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS store_units (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    name text NOT NULL,
    abbreviation text NOT NULL DEFAULT 'pc',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS store_products (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    sku text NOT NULL,
    name text NOT NULL,
    description text,
    category_id uuid,
    subcategory_id uuid,
    brand_id uuid,
    unit_id uuid,
    variant_of_id uuid,
    barcode text,
    qr_code text,
    image_url text,
    purchase_price_pkr integer NOT NULL DEFAULT 0,
    selling_price_pkr integer NOT NULL DEFAULT 0,
    tax_pct integer NOT NULL DEFAULT 0,
    reorder_level integer NOT NULL DEFAULT 10,
    available_stock integer NOT NULL DEFAULT 0,
    reserved_stock integer NOT NULL DEFAULT 0,
    damaged_stock integer NOT NULL DEFAULT 0,
    expired_stock integer NOT NULL DEFAULT 0,
    in_transit_stock integer NOT NULL DEFAULT 0,
    track_batch text NOT NULL DEFAULT 'no',
    track_serial text NOT NULL DEFAULT 'no',
    is_weighed text NOT NULL DEFAULT 'no',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS store_warehouses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    code text NOT NULL,
    name text NOT NULL,
    address text,
    is_default text NOT NULL DEFAULT 'no',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS store_zones (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    warehouse_id uuid NOT NULL REFERENCES store_warehouses(id) ON DELETE CASCADE,
    name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS store_suppliers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    name text NOT NULL,
    contact_person text,
    phone text,
    email text,
    address text,
    payment_terms text,
    quality_score integer NOT NULL DEFAULT 80,
    avg_delivery_days integer NOT NULL DEFAULT 7,
    opening_balance_pkr integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS store_customers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    name text NOT NULL,
    phone text,
    email text,
    address text,
    credit_limit_pkr integer NOT NULL DEFAULT 0,
    outstanding_pkr integer NOT NULL DEFAULT 0,
    loyalty_points integer NOT NULL DEFAULT 0,
    membership_tier text NOT NULL DEFAULT 'standard',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS store_product_batches (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id uuid NOT NULL REFERENCES store_products(id) ON DELETE CASCADE,
    batch_number text NOT NULL,
    lot_number text,
    manufacturing_date date,
    expiry_date date,
    quantity integer NOT NULL DEFAULT 0,
    warehouse_id uuid,
    status text NOT NULL DEFAULT 'active',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  // General Store: missing columns make /v1/store/dashboard (and seed) return 500.
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS description text`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS subcategory_id uuid`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS variant_of_id uuid`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS barcode text`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS qr_code text`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS image_url text`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS purchase_price_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS selling_price_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS order_cost_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS sale_price_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS mrp_price_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS wholesale_price_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS custom_price_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS market_sale_price_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS margin_pct integer NOT NULL DEFAULT 0`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS markup_pct integer NOT NULL DEFAULT 0`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS supplier_id uuid`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS tax_pct integer NOT NULL DEFAULT 0`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS reorder_level integer NOT NULL DEFAULT 10`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS available_stock integer NOT NULL DEFAULT 0`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS reserved_stock integer NOT NULL DEFAULT 0`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS damaged_stock integer NOT NULL DEFAULT 0`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS expired_stock integer NOT NULL DEFAULT 0`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS in_transit_stock integer NOT NULL DEFAULT 0`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS track_batch text NOT NULL DEFAULT 'no'`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS track_serial text NOT NULL DEFAULT 'no'`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS is_weighed text NOT NULL DEFAULT 'no'`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS color text`,
  `ALTER TABLE store_products ADD COLUMN IF NOT EXISTS size text`,
  `ALTER TABLE store_suppliers ADD COLUMN IF NOT EXISTS opening_balance_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE store_customers ADD COLUMN IF NOT EXISTS membership_tier text NOT NULL DEFAULT 'standard'`,
  `ALTER TABLE store_product_batches ADD COLUMN IF NOT EXISTS lot_number text`,
  `ALTER TABLE store_product_batches ADD COLUMN IF NOT EXISTS manufacturing_date date`,
  `ALTER TABLE store_product_batches ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active'`,
  `CREATE TABLE IF NOT EXISTS store_product_barcodes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id uuid NOT NULL REFERENCES store_products(id) ON DELETE CASCADE,
    code text NOT NULL,
    is_primary text NOT NULL DEFAULT 'no',
    sort_order integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS store_product_serials (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id uuid NOT NULL REFERENCES store_products(id) ON DELETE CASCADE,
    serial_number text NOT NULL,
    batch_id uuid,
    status text NOT NULL DEFAULT 'available',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS licence_payments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    period_days integer NOT NULL,
    amount integer NOT NULL DEFAULT 0,
    currency text NOT NULL DEFAULT 'PKR',
    paid_by_label text,
    note text,
    paid_at timestamptz NOT NULL DEFAULT now(),
    recorded_by uuid,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS licence_reminders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    period_key text NOT NULL,
    kind text NOT NULL,
    channel text NOT NULL DEFAULT 'email',
    to_email text,
    success text NOT NULL DEFAULT 'true',
    detail text,
    sent_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS licence_reminders_org_period_kind_uidx
    ON licence_reminders (organization_id, period_key, kind)`,
  `CREATE TABLE IF NOT EXISTS org_alerts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    kind text NOT NULL,
    period_key text NOT NULL,
    title text NOT NULL,
    message text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    resolved_at timestamptz,
    dismissed_at timestamptz
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS org_alerts_org_period_kind_uidx
    ON org_alerts (organization_id, period_key, kind)`,
  `CREATE TABLE IF NOT EXISTS platform_settings (
    key text PRIMARY KEY,
    value jsonb NOT NULL,
    updated_by uuid,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS tax_authority_profiles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    company_name text NOT NULL DEFAULT '',
    ntn text NOT NULL DEFAULT '',
    strn text NOT NULL DEFAULT '',
    business_type text NOT NULL DEFAULT '',
    province text NOT NULL DEFAULT '',
    branch_name text NOT NULL DEFAULT '',
    branch_code text NOT NULL DEFAULT '',
    fbr_client_id text,
    fbr_client_secret text,
    fbr_pos_id text,
    fbr_terminal_id text,
    fbr_environment text NOT NULL DEFAULT 'sandbox',
    fbr_status text NOT NULL DEFAULT 'disconnected',
    fbr_access_token text,
    fbr_token_expires_at timestamptz,
    fbr_connected_at timestamptz,
    fbr_last_error text,
    pra_registration_number text,
    pra_username text,
    pra_password text,
    pra_branch_code text,
    pra_environment text NOT NULL DEFAULT 'sandbox',
    pra_status text NOT NULL DEFAULT 'disconnected',
    pra_access_token text,
    pra_token_expires_at timestamptz,
    pra_connected_at timestamptz,
    pra_last_error text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS tax_authority_profiles_org_branch_uidx
    ON tax_authority_profiles (organization_id, branch_id)`,
  `CREATE TABLE IF NOT EXISTS tax_authority_invoices (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    authority text NOT NULL,
    source_type text NOT NULL,
    source_id uuid NOT NULL,
    source_ref text NOT NULL,
    status text NOT NULL DEFAULT 'queued',
    taxable_amount_pkr integer NOT NULL DEFAULT 0,
    tax_amount_pkr integer NOT NULL DEFAULT 0,
    request_json text,
    response_json text,
    authority_invoice_number text,
    qr_payload text,
    attempt_count integer NOT NULL DEFAULT 0,
    last_attempt_at timestamptz,
    last_error text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS tax_authority_invoices_source_uidx
    ON tax_authority_invoices (organization_id, authority, invoice_mode, source_type, source_id)`,
  `CREATE TABLE IF NOT EXISTS tax_authority_activity_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL,
    authority text NOT NULL DEFAULT 'pra',
    event text NOT NULL,
    invoice_number text,
    pra_invoice_number text,
    status text NOT NULL DEFAULT '',
    error_message text,
    retry_count integer NOT NULL DEFAULT 0,
    meta_json text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  // Enterprise printing control plane
  `CREATE TABLE IF NOT EXISTS print_branch_servers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL,
    server_key text NOT NULL,
    branch_code text NOT NULL,
    branch_name text NOT NULL,
    server_name text NOT NULL,
    hostname text,
    local_ip text NOT NULL,
    port integer NOT NULL DEFAULT 9740,
    status text NOT NULL DEFAULT 'offline',
    printer_count integer NOT NULL DEFAULT 0,
    queue_pending integer NOT NULL DEFAULT 0,
    queue_failed integer NOT NULL DEFAULT 0,
    version text,
    cloud_sync_enabled boolean NOT NULL DEFAULT true,
    last_heartbeat_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS print_branch_servers_org_key_uidx
    ON print_branch_servers (organization_id, server_key)`,
  `CREATE TABLE IF NOT EXISTS print_printer_nodes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_code text NOT NULL,
    name text NOT NULL,
    printer_type text NOT NULL DEFAULT 'receipt',
    windows_printer_name text,
    ip_address text,
    mac_address text,
    hostname text,
    port integer,
    connection_type text NOT NULL DEFAULT 'other',
    paper_size text NOT NULL DEFAULT '80mm',
    online boolean NOT NULL DEFAULT true,
    reachable boolean,
    ping_ms integer,
    backup_printer_id uuid,
    legacy_profile_id text,
    last_heartbeat_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS print_jobs_cloud (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_code text NOT NULL,
    branch_server_id uuid REFERENCES print_branch_servers(id) ON DELETE SET NULL,
    local_job_id text,
    user_id text,
    device_id text,
    device_label text,
    printer_id uuid REFERENCES print_printer_nodes(id) ON DELETE SET NULL,
    printer_name text,
    order_id text,
    priority integer NOT NULL DEFAULT 100,
    status text NOT NULL DEFAULT 'pending',
    retry_count integer NOT NULL DEFAULT 0,
    max_retries integer NOT NULL DEFAULT 3,
    error text,
    payload_json jsonb NOT NULL,
    cloud_queued boolean NOT NULL DEFAULT false,
    printed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS print_jobs_cloud_org_branch_idx
    ON print_jobs_cloud (organization_id, branch_code, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS print_alerts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_code text NOT NULL,
    alert_type text NOT NULL,
    message text NOT NULL,
    printer_id uuid,
    job_id uuid,
    dismissed boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS entity_deletion_backups (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_type text NOT NULL,
    entity_id uuid NOT NULL,
    original_email text,
    label text,
    payload jsonb NOT NULL,
    deleted_by uuid,
    deleted_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS entity_deletion_backups_entity_idx
    ON entity_deletion_backups (entity_type, entity_id)`,
  `ALTER TABLE pops_staff_food ADD COLUMN IF NOT EXISTS supplier_id uuid`,
  `ALTER TABLE pops_staff_food ADD COLUMN IF NOT EXISTS expense_category text NOT NULL DEFAULT 'Staff Meals'`,
  `ALTER TABLE pops_staff_food ADD COLUMN IF NOT EXISTS expense_id uuid`,
  // Pharmacy ERP columns + tables (deployed code selects these; drizzle push often skipped on Railway).
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS company_id uuid`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS alternate_barcode text`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS cost_price_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS wholesale_price_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS dealer_price_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS min_sale_price_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS max_retail_price_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS preferred_warehouse_id uuid`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS prescription_required boolean NOT NULL DEFAULT false`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active'`,
  `ALTER TABLE pharmacy_medicine_batches ADD COLUMN IF NOT EXISTS warehouse_id uuid`,
  `ALTER TABLE pharmacy_medicine_batches ADD COLUMN IF NOT EXISTS reserved_quantity integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_medicine_batches ADD COLUMN IF NOT EXISTS damaged_quantity integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_medicine_batches ADD COLUMN IF NOT EXISTS free_quantity integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_medicine_batches ADD COLUMN IF NOT EXISTS purchase_rate_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_medicine_batches ADD COLUMN IF NOT EXISTS sale_rate_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_medicine_batches ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active'`,
  `ALTER TABLE pharmacy_sale_lines ADD COLUMN IF NOT EXISTS sale_unit text`,
  `ALTER TABLE pharmacy_sale_lines ADD COLUMN IF NOT EXISTS tablets_qty integer NOT NULL DEFAULT 0`,
  `CREATE TABLE IF NOT EXISTS pharmacy_companies (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    code text NOT NULL,
    name text NOT NULL,
    manufacturer_name text,
    contact_person text,
    phone text,
    email text,
    address text,
    city text,
    country text DEFAULT 'Pakistan',
    license_info text,
    status text NOT NULL DEFAULT 'active',
    notes text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_warehouses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    code text NOT NULL,
    name text NOT NULL,
    address text,
    city text,
    area text,
    manager_name text,
    is_default boolean NOT NULL DEFAULT false,
    status text NOT NULL DEFAULT 'active',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_territories (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    code text NOT NULL,
    name text NOT NULL,
    region text,
    status text NOT NULL DEFAULT 'active',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_cities (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    territory_id uuid REFERENCES pharmacy_territories(id) ON DELETE SET NULL,
    code text NOT NULL,
    name text NOT NULL,
    status text NOT NULL DEFAULT 'active',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_areas (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    city_id uuid NOT NULL REFERENCES pharmacy_cities(id) ON DELETE CASCADE,
    code text NOT NULL,
    name text NOT NULL,
    sector text,
    market text,
    is_outstation boolean NOT NULL DEFAULT false,
    status text NOT NULL DEFAULT 'active',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_routes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    area_id uuid NOT NULL REFERENCES pharmacy_areas(id) ON DELETE CASCADE,
    code text NOT NULL,
    name text NOT NULL,
    station text,
    status text NOT NULL DEFAULT 'active',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_trade_customers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL,
    code text NOT NULL,
    name text NOT NULL,
    business_name text,
    customer_type text NOT NULL DEFAULT 'Retailer',
    phone text,
    whatsapp text,
    email text,
    address text,
    city_id uuid REFERENCES pharmacy_cities(id) ON DELETE SET NULL,
    area_id uuid REFERENCES pharmacy_areas(id) ON DELETE SET NULL,
    territory_id uuid REFERENCES pharmacy_territories(id) ON DELETE SET NULL,
    route_id uuid REFERENCES pharmacy_routes(id) ON DELETE SET NULL,
    salesman_employee_id uuid REFERENCES pops_employees(id) ON DELETE SET NULL,
    credit_limit_pkr integer NOT NULL DEFAULT 0,
    credit_days integer NOT NULL DEFAULT 30,
    outstanding_pkr integer NOT NULL DEFAULT 0,
    opening_balance_pkr integer NOT NULL DEFAULT 0,
    price_level text NOT NULL DEFAULT 'retail',
    discount_pct integer NOT NULL DEFAULT 0,
    tax_info text,
    status text NOT NULL DEFAULT 'active',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_sales_force_profiles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    employee_id uuid NOT NULL REFERENCES pops_employees(id) ON DELETE CASCADE,
    field_role text NOT NULL DEFAULT 'Salesman',
    territory_id uuid REFERENCES pharmacy_territories(id) ON DELETE SET NULL,
    city_id uuid REFERENCES pharmacy_cities(id) ON DELETE SET NULL,
    area_id uuid REFERENCES pharmacy_areas(id) ON DELETE SET NULL,
    status text NOT NULL DEFAULT 'active',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_stock_movements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    warehouse_id uuid REFERENCES pharmacy_warehouses(id) ON DELETE SET NULL,
    medicine_id uuid NOT NULL REFERENCES pharmacy_medicines(id) ON DELETE RESTRICT,
    batch_id uuid REFERENCES pharmacy_medicine_batches(id) ON DELETE SET NULL,
    movement_type text NOT NULL,
    quantity_delta integer NOT NULL,
    quantity_after integer NOT NULL DEFAULT 0,
    reference_type text,
    reference_id text,
    notes text,
    created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_stock_transfers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    transfer_number text NOT NULL,
    from_warehouse_id uuid NOT NULL REFERENCES pharmacy_warehouses(id) ON DELETE RESTRICT,
    to_warehouse_id uuid NOT NULL REFERENCES pharmacy_warehouses(id) ON DELETE RESTRICT,
    status text NOT NULL DEFAULT 'draft',
    notes text,
    created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    completed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_stock_transfer_lines (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    transfer_id uuid NOT NULL REFERENCES pharmacy_stock_transfers(id) ON DELETE CASCADE,
    medicine_id uuid NOT NULL REFERENCES pharmacy_medicines(id) ON DELETE RESTRICT,
    batch_id uuid REFERENCES pharmacy_medicine_batches(id) ON DELETE SET NULL,
    quantity integer NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_purchase_orders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    supplier_id uuid REFERENCES pops_suppliers(id) ON DELETE SET NULL,
    po_number text NOT NULL,
    status text NOT NULL DEFAULT 'draft',
    order_date date NOT NULL,
    expected_date date,
    notes text,
    subtotal_pkr integer NOT NULL DEFAULT 0,
    tax_pkr integer NOT NULL DEFAULT 0,
    discount_pkr integer NOT NULL DEFAULT 0,
    total_pkr integer NOT NULL DEFAULT 0,
    created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    approved_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_purchase_order_lines (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    purchase_order_id uuid NOT NULL REFERENCES pharmacy_purchase_orders(id) ON DELETE CASCADE,
    medicine_id uuid NOT NULL REFERENCES pharmacy_medicines(id) ON DELETE RESTRICT,
    quantity integer NOT NULL,
    free_quantity integer NOT NULL DEFAULT 0,
    received_qty integer NOT NULL DEFAULT 0,
    unit_cost_pkr integer NOT NULL DEFAULT 0,
    line_total_pkr integer NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_grns (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    warehouse_id uuid NOT NULL REFERENCES pharmacy_warehouses(id) ON DELETE RESTRICT,
    purchase_order_id uuid REFERENCES pharmacy_purchase_orders(id) ON DELETE SET NULL,
    supplier_id uuid REFERENCES pops_suppliers(id) ON DELETE SET NULL,
    grn_number text NOT NULL,
    supplier_invoice_number text,
    received_date date NOT NULL,
    status text NOT NULL DEFAULT 'posted',
    total_pkr integer NOT NULL DEFAULT 0,
    notes text,
    created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_grn_lines (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    grn_id uuid NOT NULL REFERENCES pharmacy_grns(id) ON DELETE CASCADE,
    medicine_id uuid NOT NULL REFERENCES pharmacy_medicines(id) ON DELETE RESTRICT,
    batch_id uuid REFERENCES pharmacy_medicine_batches(id) ON DELETE SET NULL,
    batch_number text NOT NULL,
    manufacturing_date date,
    expiry_date date NOT NULL,
    quantity integer NOT NULL,
    free_quantity integer NOT NULL DEFAULT 0,
    unit_cost_pkr integer NOT NULL DEFAULT 0,
    line_total_pkr integer NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_sale_returns (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    warehouse_id uuid REFERENCES pharmacy_warehouses(id) ON DELETE SET NULL,
    original_sale_id uuid NOT NULL REFERENCES pharmacy_sales(id) ON DELETE RESTRICT,
    return_number text NOT NULL,
    reason text,
    refund_method text NOT NULL DEFAULT 'Cash',
    subtotal_pkr integer NOT NULL DEFAULT 0,
    tax_pkr integer NOT NULL DEFAULT 0,
    total_pkr integer NOT NULL DEFAULT 0,
    created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_sale_return_lines (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    sale_return_id uuid NOT NULL REFERENCES pharmacy_sale_returns(id) ON DELETE CASCADE,
    medicine_id uuid NOT NULL REFERENCES pharmacy_medicines(id) ON DELETE RESTRICT,
    batch_id uuid REFERENCES pharmacy_medicine_batches(id) ON DELETE SET NULL,
    qty integer NOT NULL,
    tablets_qty integer NOT NULL DEFAULT 0,
    unit_price_pkr integer NOT NULL DEFAULT 0,
    line_total_pkr integer NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_purchase_returns (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    warehouse_id uuid REFERENCES pharmacy_warehouses(id) ON DELETE SET NULL,
    supplier_id uuid REFERENCES pops_suppliers(id) ON DELETE SET NULL,
    grn_id uuid REFERENCES pharmacy_grns(id) ON DELETE SET NULL,
    return_number text NOT NULL,
    reason text,
    total_pkr integer NOT NULL DEFAULT 0,
    created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_purchase_return_lines (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    purchase_return_id uuid NOT NULL REFERENCES pharmacy_purchase_returns(id) ON DELETE CASCADE,
    medicine_id uuid NOT NULL REFERENCES pharmacy_medicines(id) ON DELETE RESTRICT,
    batch_id uuid REFERENCES pharmacy_medicine_batches(id) ON DELETE SET NULL,
    quantity integer NOT NULL,
    unit_cost_pkr integer NOT NULL DEFAULT 0,
    line_total_pkr integer NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_dist_orders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    warehouse_id uuid REFERENCES pharmacy_warehouses(id) ON DELETE SET NULL,
    order_number text NOT NULL,
    trade_customer_id uuid NOT NULL REFERENCES pharmacy_trade_customers(id) ON DELETE RESTRICT,
    salesman_employee_id uuid REFERENCES pops_employees(id) ON DELETE SET NULL,
    status text NOT NULL DEFAULT 'draft',
    payment_status text NOT NULL DEFAULT 'unpaid',
    delivery_status text NOT NULL DEFAULT 'pending',
    subtotal_pkr integer NOT NULL DEFAULT 0,
    discount_pkr integer NOT NULL DEFAULT 0,
    tax_pkr integer NOT NULL DEFAULT 0,
    total_pkr integer NOT NULL DEFAULT 0,
    credit_override boolean NOT NULL DEFAULT false,
    notes text,
    created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    approved_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_dist_order_lines (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL REFERENCES pharmacy_dist_orders(id) ON DELETE CASCADE,
    medicine_id uuid NOT NULL REFERENCES pharmacy_medicines(id) ON DELETE RESTRICT,
    batch_id uuid REFERENCES pharmacy_medicine_batches(id) ON DELETE SET NULL,
    quantity integer NOT NULL,
    free_quantity integer NOT NULL DEFAULT 0,
    unit_price_pkr integer NOT NULL DEFAULT 0,
    discount_pkr integer NOT NULL DEFAULT 0,
    line_total_pkr integer NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_dist_invoices (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    order_id uuid REFERENCES pharmacy_dist_orders(id) ON DELETE SET NULL,
    trade_customer_id uuid NOT NULL REFERENCES pharmacy_trade_customers(id) ON DELETE RESTRICT,
    invoice_number text NOT NULL,
    invoice_date date NOT NULL,
    payment_method text NOT NULL DEFAULT 'Credit',
    amount_paid_pkr integer NOT NULL DEFAULT 0,
    amount_due_pkr integer NOT NULL DEFAULT 0,
    subtotal_pkr integer NOT NULL DEFAULT 0,
    discount_pkr integer NOT NULL DEFAULT 0,
    tax_pkr integer NOT NULL DEFAULT 0,
    total_pkr integer NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT 'posted',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_dist_invoice_lines (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id uuid NOT NULL REFERENCES pharmacy_dist_invoices(id) ON DELETE CASCADE,
    medicine_id uuid NOT NULL REFERENCES pharmacy_medicines(id) ON DELETE RESTRICT,
    batch_id uuid REFERENCES pharmacy_medicine_batches(id) ON DELETE SET NULL,
    quantity integer NOT NULL,
    free_quantity integer NOT NULL DEFAULT 0,
    unit_price_pkr integer NOT NULL DEFAULT 0,
    line_total_pkr integer NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_deliveries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    delivery_number text NOT NULL,
    order_id uuid REFERENCES pharmacy_dist_orders(id) ON DELETE SET NULL,
    invoice_id uuid REFERENCES pharmacy_dist_invoices(id) ON DELETE SET NULL,
    trade_customer_id uuid REFERENCES pharmacy_trade_customers(id) ON DELETE SET NULL,
    rider_name text,
    route_id uuid REFERENCES pharmacy_routes(id) ON DELETE SET NULL,
    status text NOT NULL DEFAULT 'pending',
    failed_reason text,
    pod_notes text,
    collected_pkr integer NOT NULL DEFAULT 0,
    delivered_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_collections (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    collection_number text NOT NULL,
    trade_customer_id uuid NOT NULL REFERENCES pharmacy_trade_customers(id) ON DELETE RESTRICT,
    invoice_id uuid REFERENCES pharmacy_dist_invoices(id) ON DELETE SET NULL,
    patient_id uuid REFERENCES pharmacy_patients(id) ON DELETE SET NULL,
    amount_pkr integer NOT NULL,
    payment_method text NOT NULL DEFAULT 'Cash',
    salesman_employee_id uuid REFERENCES pops_employees(id) ON DELETE SET NULL,
    notes text,
    created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_assignments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL,
    assignment_date date NOT NULL,
    employee_id uuid NOT NULL REFERENCES pops_employees(id) ON DELETE CASCADE,
    city_id uuid REFERENCES pharmacy_cities(id) ON DELETE SET NULL,
    area_id uuid REFERENCES pharmacy_areas(id) ON DELETE SET NULL,
    route_id uuid REFERENCES pharmacy_routes(id) ON DELETE SET NULL,
    trade_customer_id uuid REFERENCES pharmacy_trade_customers(id) ON DELETE SET NULL,
    doctor_id uuid,
    task_type text NOT NULL DEFAULT 'visit',
    target_sales_pkr integer NOT NULL DEFAULT 0,
    target_collection_pkr integer NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT 'assigned',
    notes text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_visits (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    assignment_id uuid REFERENCES pharmacy_assignments(id) ON DELETE SET NULL,
    employee_id uuid NOT NULL REFERENCES pops_employees(id) ON DELETE CASCADE,
    trade_customer_id uuid REFERENCES pharmacy_trade_customers(id) ON DELETE SET NULL,
    doctor_id uuid,
    visited_at timestamptz NOT NULL DEFAULT now(),
    purpose text,
    status text NOT NULL DEFAULT 'completed',
    productive boolean NOT NULL DEFAULT false,
    order_id uuid REFERENCES pharmacy_dist_orders(id) ON DELETE SET NULL,
    collection_id uuid REFERENCES pharmacy_collections(id) ON DELETE SET NULL,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_targets (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    period_type text NOT NULL DEFAULT 'monthly',
    period_start date NOT NULL,
    period_end date NOT NULL,
    employee_id uuid REFERENCES pops_employees(id) ON DELETE SET NULL,
    city_id uuid REFERENCES pharmacy_cities(id) ON DELETE SET NULL,
    company_id uuid REFERENCES pharmacy_companies(id) ON DELETE SET NULL,
    medicine_id uuid REFERENCES pharmacy_medicines(id) ON DELETE SET NULL,
    target_sales_pkr integer NOT NULL DEFAULT 0,
    target_collection_pkr integer NOT NULL DEFAULT 0,
    actual_sales_pkr integer NOT NULL DEFAULT 0,
    actual_collection_pkr integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_price_lists (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name text NOT NULL,
    price_level text NOT NULL DEFAULT 'wholesale',
    customer_type text,
    area_id uuid REFERENCES pharmacy_areas(id) ON DELETE SET NULL,
    trade_customer_id uuid REFERENCES pharmacy_trade_customers(id) ON DELETE SET NULL,
    status text NOT NULL DEFAULT 'active',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_price_list_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    price_list_id uuid NOT NULL REFERENCES pharmacy_price_lists(id) ON DELETE CASCADE,
    medicine_id uuid NOT NULL REFERENCES pharmacy_medicines(id) ON DELETE CASCADE,
    unit_price_pkr integer NOT NULL,
    min_qty integer NOT NULL DEFAULT 1
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_schemes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name text NOT NULL,
    scheme_type text NOT NULL DEFAULT 'buy_x_get_y',
    medicine_id uuid REFERENCES pharmacy_medicines(id) ON DELETE SET NULL,
    company_id uuid REFERENCES pharmacy_companies(id) ON DELETE SET NULL,
    buy_qty integer NOT NULL DEFAULT 0,
    free_qty integer NOT NULL DEFAULT 0,
    start_date date,
    end_date date,
    status text NOT NULL DEFAULT 'active',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pharmacy_audit_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL,
    user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    action text NOT NULL,
    entity_type text NOT NULL,
    entity_id text,
    old_value_json text,
    new_value_json text,
    reason text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,

  // ─── Phase 3: pharmaceutical reference masters ───────────────────────────
  `CREATE TABLE IF NOT EXISTS pharmacy_generics (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    code text NOT NULL,
    name text NOT NULL,
    description text,
    status text NOT NULL DEFAULT 'active',
    notes text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_generics_org_code_uidx ON pharmacy_generics (organization_id, code)`,
  `CREATE TABLE IF NOT EXISTS pharmacy_brands (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    code text NOT NULL,
    name text NOT NULL,
    company_id uuid REFERENCES pharmacy_companies(id) ON DELETE SET NULL,
    status text NOT NULL DEFAULT 'active',
    notes text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_brands_org_code_uidx ON pharmacy_brands (organization_id, code)`,
  `CREATE TABLE IF NOT EXISTS pharmacy_categories (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    code text NOT NULL,
    name text NOT NULL,
    parent_id uuid,
    status text NOT NULL DEFAULT 'active',
    notes text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_categories_org_code_uidx ON pharmacy_categories (organization_id, code)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_categories_org_parent_idx ON pharmacy_categories (organization_id, parent_id)`,
  `CREATE TABLE IF NOT EXISTS pharmacy_dosage_forms (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    code text NOT NULL,
    name text NOT NULL,
    status text NOT NULL DEFAULT 'active',
    notes text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_dosage_forms_org_code_uidx ON pharmacy_dosage_forms (organization_id, code)`,
  `CREATE TABLE IF NOT EXISTS pharmacy_units (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    code text NOT NULL,
    name text NOT NULL,
    base_unit text,
    status text NOT NULL DEFAULT 'active',
    notes text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_units_org_code_uidx ON pharmacy_units (organization_id, code)`,
  `CREATE TABLE IF NOT EXISTS pharmacy_tax_profiles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    code text NOT NULL,
    name text NOT NULL,
    rate_pct integer NOT NULL DEFAULT 0,
    tax_type text NOT NULL DEFAULT 'percentage',
    status text NOT NULL DEFAULT 'active',
    notes text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_tax_profiles_org_code_uidx ON pharmacy_tax_profiles (organization_id, code)`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS generic_id uuid`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS brand_id uuid`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS category_id uuid`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS dosage_form_id uuid`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS unit_id uuid`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS tax_profile_id uuid`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS min_stock integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS max_stock integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS batch_tracking_enabled boolean NOT NULL DEFAULT true`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS expiry_tracking_enabled boolean NOT NULL DEFAULT true`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS fefo_enabled boolean NOT NULL DEFAULT true`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS restricted_sale boolean NOT NULL DEFAULT false`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS company_product_code text`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS sale_on_trade_price boolean NOT NULL DEFAULT false`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS scheme_disc1_pct integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS scheme_disc2_pct integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS scheme_qty integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS scheme_bonus_qty integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS disc_on_retail_pct integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS extra_tax_pct integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS sales_tax_type text`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS ext_sales_tax_type text`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS fbr_product_type text`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS adv_tax_enabled boolean NOT NULL DEFAULT false`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS locked boolean NOT NULL DEFAULT false`,
  `ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS hold_qty integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS old_code text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS party_type text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS speciality text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS store_type text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS contact_person text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS nic_number text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS ntn_number text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS passport_no text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS land_line text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS customer_class text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS detailed_address text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS city_name text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS reg_date date`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS credit_category text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS monthly_sales_target_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS mode_of_payment text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS timing text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS visit_frequency integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS visiting_days_json text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS terms_of_payment text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS license_9_no text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS license_9_expiry date`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS license_10_no text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS license_10_expiry date`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS license_11_no text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS license_11_expiry date`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS adv_tax_type text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS is_foc_customer boolean NOT NULL DEFAULT false`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS can_deduct_tax boolean NOT NULL DEFAULT false`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS tax_pct integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS image_url text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS discount_policy_json text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS bonus_policy_json text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS company_credit_limits_json text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS company_ids_json text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS block_sales_json text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS others_json text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS location_lat text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS location_lng text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS location_notes text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS account_type text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS company_code text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS unique_name text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS postal_address text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS province text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS fax text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS party_mode text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS stx_no text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS sector text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS licence_no text`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS licence_expiry date`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS active_tax_payer boolean NOT NULL DEFAULT false`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS income_tax_exempt boolean NOT NULL DEFAULT false`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS advance_tax_summary boolean NOT NULL DEFAULT false`,
  `ALTER TABLE pharmacy_trade_customers ADD COLUMN IF NOT EXISTS invoice_warranty boolean NOT NULL DEFAULT false`,
  `ALTER TABLE pharmacy_companies ADD COLUMN IF NOT EXISTS company_title text`,
  `ALTER TABLE pharmacy_companies ADD COLUMN IF NOT EXISTS address_2 text`,
  `ALTER TABLE pharmacy_companies ADD COLUMN IF NOT EXISTS bank_name text`,
  `ALTER TABLE pharmacy_companies ADD COLUMN IF NOT EXISTS bank_branch text`,
  `ALTER TABLE pharmacy_companies ADD COLUMN IF NOT EXISTS transport text`,
  `ALTER TABLE pharmacy_companies ADD COLUMN IF NOT EXISTS salesman_commission_pct integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_companies ADD COLUMN IF NOT EXISTS show_for_adv_tax text`,
  `ALTER TABLE pharmacy_companies ADD COLUMN IF NOT EXISTS product_policy_json text`,
  `ALTER TABLE pharmacy_companies ADD COLUMN IF NOT EXISTS discount_policy_json text`,
  `ALTER TABLE pharmacy_companies ADD COLUMN IF NOT EXISTS company_shifting_json text`,
  `ALTER TABLE pharmacy_schemes ADD COLUMN IF NOT EXISTS priority integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_schemes ADD COLUMN IF NOT EXISTS code text`,
  `ALTER TABLE pharmacy_schemes ADD COLUMN IF NOT EXISTS trade_customer_id uuid REFERENCES pharmacy_trade_customers(id) ON DELETE CASCADE`,
  `CREATE INDEX IF NOT EXISTS pharmacy_schemes_trade_customer_idx ON pharmacy_schemes (organization_id, trade_customer_id)`,
  `ALTER TABLE pharmacy_dist_orders ADD COLUMN IF NOT EXISTS warehouse_id uuid REFERENCES pharmacy_warehouses(id) ON DELETE SET NULL`,
  `ALTER TABLE pharmacy_dist_order_lines ADD COLUMN IF NOT EXISTS free_quantity integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_dist_order_lines ADD COLUMN IF NOT EXISTS unit_price_pkr integer NOT NULL DEFAULT 0`,
  `CREATE INDEX IF NOT EXISTS pharmacy_medicines_org_branch_status_idx ON pharmacy_medicines (organization_id, branch_id, status)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_medicines_org_company_idx ON pharmacy_medicines (organization_id, company_id)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_medicines_org_branch_sku_idx ON pharmacy_medicines (organization_id, branch_id, sku)`,

  // ─── Phase 4: inventory / stock / batch / expiry / FEFO ──────────────────
  // Batch stock states are separate columns and are never merged.
  `ALTER TABLE pharmacy_medicine_batches ADD COLUMN IF NOT EXISTS quarantine_quantity integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_medicine_batches ADD COLUMN IF NOT EXISTS blocked_quantity integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_medicine_batches ADD COLUMN IF NOT EXISTS supplier_id uuid`,
  `ALTER TABLE pharmacy_medicine_batches ADD COLUMN IF NOT EXISTS grn_id uuid`,
  `ALTER TABLE pharmacy_medicine_batches ADD COLUMN IF NOT EXISTS hold_reason text`,
  `CREATE INDEX IF NOT EXISTS pharmacy_medicine_batches_medicine_expiry_idx ON pharmacy_medicine_batches (medicine_id, expiry_date)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_medicine_batches_expiry_qty_idx ON pharmacy_medicine_batches (expiry_date, quantity)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_medicine_batches_medicine_wh_expiry_idx ON pharmacy_medicine_batches (medicine_id, warehouse_id, expiry_date)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_medicine_batches_wh_qty_idx ON pharmacy_medicine_batches (warehouse_id, quantity)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_medicine_batches_medicine_batchno_idx ON pharmacy_medicine_batches (medicine_id, batch_number)`,

  // Authoritative append-only stock ledger.
  `ALTER TABLE pharmacy_stock_movements ADD COLUMN IF NOT EXISTS stock_state text NOT NULL DEFAULT 'available'`,
  `ALTER TABLE pharmacy_stock_movements ADD COLUMN IF NOT EXISTS unit_cost_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_stock_movements ADD COLUMN IF NOT EXISTS value_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_stock_movements ADD COLUMN IF NOT EXISTS idempotency_key text`,
  `ALTER TABLE pharmacy_stock_movements ADD COLUMN IF NOT EXISTS reverses_movement_id uuid`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_movements_org_branch_created_idx ON pharmacy_stock_movements (organization_id, branch_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_movements_medicine_created_idx ON pharmacy_stock_movements (medicine_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_movements_wh_created_idx ON pharmacy_stock_movements (warehouse_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_movements_batch_created_idx ON pharmacy_stock_movements (batch_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_movements_reference_idx ON pharmacy_stock_movements (reference_type, reference_id)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_movements_type_created_idx ON pharmacy_stock_movements (movement_type, created_at)`,
  // NULL idempotency keys stay unconstrained; keyed postings can only land once.
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_stock_movements_idem_uq ON pharmacy_stock_movements (organization_id, idempotency_key)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_warehouses_org_branch_status_idx ON pharmacy_warehouses (organization_id, branch_id, status)`,

  `CREATE TABLE IF NOT EXISTS pharmacy_stock_reservations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    warehouse_id uuid REFERENCES pharmacy_warehouses(id) ON DELETE SET NULL,
    medicine_id uuid NOT NULL REFERENCES pharmacy_medicines(id) ON DELETE RESTRICT,
    batch_id uuid REFERENCES pharmacy_medicine_batches(id) ON DELETE SET NULL,
    quantity integer NOT NULL,
    status text NOT NULL DEFAULT 'active',
    reference_type text NOT NULL,
    reference_id text NOT NULL,
    expires_at timestamptz,
    released_at timestamptz,
    created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_reservations_med_status_idx ON pharmacy_stock_reservations (medicine_id, status)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_reservations_batch_status_idx ON pharmacy_stock_reservations (batch_id, status)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_reservations_ref_idx ON pharmacy_stock_reservations (reference_type, reference_id)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_reservations_org_branch_status_idx ON pharmacy_stock_reservations (organization_id, branch_id, status)`,

  `CREATE TABLE IF NOT EXISTS pharmacy_inventory_settings (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid REFERENCES pops_branches(id) ON DELETE CASCADE,
    negative_stock_policy text NOT NULL DEFAULT 'block',
    block_expired_sale boolean NOT NULL DEFAULT true,
    allow_fefo_override boolean NOT NULL DEFAULT true,
    adjustment_approval_threshold integer NOT NULL DEFAULT 0,
    require_adjustment_approval boolean NOT NULL DEFAULT true,
    expiry_buckets_json text NOT NULL DEFAULT '[30,60,90,180]',
    near_expiry_days integer NOT NULL DEFAULT 90,
    slow_moving_days integer NOT NULL DEFAULT 90,
    costing_method text NOT NULL DEFAULT 'batch_purchase_rate',
    reorder_formula text NOT NULL DEFAULT 'reorder_level',
    reorder_lead_time_days integer NOT NULL DEFAULT 7,
    reorder_safety_days integer NOT NULL DEFAULT 7,
    updated_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_inventory_settings_org_branch_uq ON pharmacy_inventory_settings (organization_id, branch_id)`,

  // Stock transfer workflow: draft → submitted → approved → dispatched → received → completed
  `ALTER TABLE pharmacy_stock_transfers ADD COLUMN IF NOT EXISTS to_branch_id uuid REFERENCES pops_branches(id) ON DELETE RESTRICT`,
  `ALTER TABLE pharmacy_stock_transfers ADD COLUMN IF NOT EXISTS transfer_date date`,
  `ALTER TABLE pharmacy_stock_transfers ADD COLUMN IF NOT EXISTS reason text`,
  `ALTER TABLE pharmacy_stock_transfers ADD COLUMN IF NOT EXISTS submitted_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL`,
  `ALTER TABLE pharmacy_stock_transfers ADD COLUMN IF NOT EXISTS approved_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL`,
  `ALTER TABLE pharmacy_stock_transfers ADD COLUMN IF NOT EXISTS dispatched_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL`,
  `ALTER TABLE pharmacy_stock_transfers ADD COLUMN IF NOT EXISTS received_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL`,
  `ALTER TABLE pharmacy_stock_transfers ADD COLUMN IF NOT EXISTS cancelled_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL`,
  `ALTER TABLE pharmacy_stock_transfers ADD COLUMN IF NOT EXISTS submitted_at timestamptz`,
  `ALTER TABLE pharmacy_stock_transfers ADD COLUMN IF NOT EXISTS approved_at timestamptz`,
  `ALTER TABLE pharmacy_stock_transfers ADD COLUMN IF NOT EXISTS dispatched_at timestamptz`,
  `ALTER TABLE pharmacy_stock_transfers ADD COLUMN IF NOT EXISTS received_at timestamptz`,
  `ALTER TABLE pharmacy_stock_transfers ADD COLUMN IF NOT EXISTS cancelled_at timestamptz`,
  `ALTER TABLE pharmacy_stock_transfers ADD COLUMN IF NOT EXISTS cancel_reason text`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_stock_transfers_org_number_uq ON pharmacy_stock_transfers (organization_id, transfer_number)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_transfers_org_branch_status_idx ON pharmacy_stock_transfers (organization_id, branch_id, status)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_transfers_org_created_idx ON pharmacy_stock_transfers (organization_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_transfers_from_wh_idx ON pharmacy_stock_transfers (from_warehouse_id, status)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_transfers_to_wh_idx ON pharmacy_stock_transfers (to_warehouse_id, status)`,
  `ALTER TABLE pharmacy_stock_transfer_lines ADD COLUMN IF NOT EXISTS received_quantity integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_stock_transfer_lines ADD COLUMN IF NOT EXISTS batch_number text`,
  `ALTER TABLE pharmacy_stock_transfer_lines ADD COLUMN IF NOT EXISTS expiry_date date`,
  `ALTER TABLE pharmacy_stock_transfer_lines ADD COLUMN IF NOT EXISTS unit_cost_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_stock_transfer_lines ADD COLUMN IF NOT EXISTS destination_batch_id uuid`,
  `ALTER TABLE pharmacy_stock_transfer_lines ADD COLUMN IF NOT EXISTS notes text`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_transfer_lines_transfer_idx ON pharmacy_stock_transfer_lines (transfer_id)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_transfer_lines_medicine_idx ON pharmacy_stock_transfer_lines (medicine_id)`,

  `CREATE TABLE IF NOT EXISTS pharmacy_stock_adjustments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    warehouse_id uuid NOT NULL REFERENCES pharmacy_warehouses(id) ON DELETE RESTRICT,
    adjustment_number text NOT NULL,
    adjustment_type text NOT NULL,
    status text NOT NULL DEFAULT 'draft',
    reason text NOT NULL,
    notes text,
    total_quantity integer NOT NULL DEFAULT 0,
    total_value_pkr integer NOT NULL DEFAULT 0,
    created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    approved_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    rejected_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    approved_at timestamptz,
    rejected_at timestamptz,
    reject_reason text,
    posted_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_stock_adjustments_org_number_uq ON pharmacy_stock_adjustments (organization_id, adjustment_number)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_adjustments_org_branch_status_idx ON pharmacy_stock_adjustments (organization_id, branch_id, status)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_adjustments_org_created_idx ON pharmacy_stock_adjustments (organization_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS pharmacy_stock_adjustment_lines (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    adjustment_id uuid NOT NULL REFERENCES pharmacy_stock_adjustments(id) ON DELETE CASCADE,
    medicine_id uuid NOT NULL REFERENCES pharmacy_medicines(id) ON DELETE RESTRICT,
    batch_id uuid REFERENCES pharmacy_medicine_batches(id) ON DELETE SET NULL,
    quantity integer NOT NULL,
    stock_state text NOT NULL DEFAULT 'available',
    unit_cost_pkr integer NOT NULL DEFAULT 0,
    value_pkr integer NOT NULL DEFAULT 0,
    notes text
  )`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_adjustment_lines_adj_idx ON pharmacy_stock_adjustment_lines (adjustment_id)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_adjustment_lines_medicine_idx ON pharmacy_stock_adjustment_lines (medicine_id)`,

  `CREATE TABLE IF NOT EXISTS pharmacy_stock_counts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    warehouse_id uuid NOT NULL REFERENCES pharmacy_warehouses(id) ON DELETE RESTRICT,
    count_number text NOT NULL,
    count_type text NOT NULL DEFAULT 'cycle',
    status text NOT NULL DEFAULT 'draft',
    scope_json text,
    notes text,
    line_count integer NOT NULL DEFAULT 0,
    variance_quantity integer NOT NULL DEFAULT 0,
    variance_value_pkr integer NOT NULL DEFAULT 0,
    created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    posted_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    posted_at timestamptz,
    adjustment_id uuid,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_stock_counts_org_number_uq ON pharmacy_stock_counts (organization_id, count_number)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_counts_org_branch_status_idx ON pharmacy_stock_counts (organization_id, branch_id, status)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_counts_org_created_idx ON pharmacy_stock_counts (organization_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS pharmacy_stock_count_lines (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    count_id uuid NOT NULL REFERENCES pharmacy_stock_counts(id) ON DELETE CASCADE,
    medicine_id uuid NOT NULL REFERENCES pharmacy_medicines(id) ON DELETE RESTRICT,
    batch_id uuid REFERENCES pharmacy_medicine_batches(id) ON DELETE SET NULL,
    batch_number text,
    expiry_date date,
    system_quantity integer NOT NULL DEFAULT 0,
    counted_quantity integer,
    variance_quantity integer NOT NULL DEFAULT 0,
    unit_cost_pkr integer NOT NULL DEFAULT 0,
    counted boolean NOT NULL DEFAULT false,
    notes text
  )`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_count_lines_count_idx ON pharmacy_stock_count_lines (count_id)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_stock_count_lines_medicine_idx ON pharmacy_stock_count_lines (medicine_id)`,

  // Phase 5 Sale Window — dist order book idempotency + credit override audit
  `ALTER TABLE pharmacy_dist_orders ADD COLUMN IF NOT EXISTS idempotency_key text`,
  `ALTER TABLE pharmacy_dist_orders ADD COLUMN IF NOT EXISTS credit_override_reason text`,
  `ALTER TABLE pharmacy_dist_orders ADD COLUMN IF NOT EXISTS credit_override_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL`,
  `ALTER TABLE pharmacy_dist_orders ADD COLUMN IF NOT EXISTS credit_override_at timestamptz`,
  // Postgres NULLs are distinct under UNIQUE, so drafts without a key do not collide.
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_dist_orders_org_idem_uq ON pharmacy_dist_orders (organization_id, idempotency_key)`,

  // Phase 6 Dist procurement — requisitions, PO/GRN hardening, purchase invoices
  `CREATE TABLE IF NOT EXISTS pharmacy_purchase_requisitions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    warehouse_id uuid REFERENCES pharmacy_warehouses(id) ON DELETE SET NULL,
    req_number text NOT NULL,
    status text NOT NULL DEFAULT 'draft',
    priority text NOT NULL DEFAULT 'normal',
    preferred_supplier_id uuid REFERENCES pops_suppliers(id) ON DELETE SET NULL,
    requested_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    required_date date,
    notes text,
    approved_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    approved_at timestamptz,
    reject_reason text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_purchase_reqs_org_number_uq ON pharmacy_purchase_requisitions (organization_id, req_number)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_purchase_reqs_org_status_idx ON pharmacy_purchase_requisitions (organization_id, status, created_at)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_purchase_reqs_org_branch_idx ON pharmacy_purchase_requisitions (organization_id, branch_id)`,
  `CREATE TABLE IF NOT EXISTS pharmacy_purchase_requisition_lines (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    requisition_id uuid NOT NULL REFERENCES pharmacy_purchase_requisitions(id) ON DELETE CASCADE,
    medicine_id uuid NOT NULL REFERENCES pharmacy_medicines(id) ON DELETE RESTRICT,
    requested_qty integer NOT NULL,
    suggested_qty integer NOT NULL DEFAULT 0,
    converted_qty integer NOT NULL DEFAULT 0,
    preferred_supplier_id uuid REFERENCES pops_suppliers(id) ON DELETE SET NULL,
    last_purchase_price_pkr integer,
    notes text
  )`,
  `CREATE INDEX IF NOT EXISTS pharmacy_purchase_req_lines_req_idx ON pharmacy_purchase_requisition_lines (requisition_id)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_purchase_req_lines_medicine_idx ON pharmacy_purchase_requisition_lines (medicine_id)`,

  `ALTER TABLE pharmacy_purchase_orders ADD COLUMN IF NOT EXISTS warehouse_id uuid`,
  `ALTER TABLE pharmacy_purchase_orders ADD COLUMN IF NOT EXISTS requisition_id uuid`,
  `ALTER TABLE pharmacy_purchase_orders ADD COLUMN IF NOT EXISTS buyer_user_id uuid REFERENCES users(id) ON DELETE SET NULL`,
  `ALTER TABLE pharmacy_purchase_orders ADD COLUMN IF NOT EXISTS payment_terms text`,
  `ALTER TABLE pharmacy_purchase_orders ADD COLUMN IF NOT EXISTS supplier_reference text`,
  `ALTER TABLE pharmacy_purchase_orders ADD COLUMN IF NOT EXISTS confirmed_delivery_date date`,
  `ALTER TABLE pharmacy_purchase_orders ADD COLUMN IF NOT EXISTS confirmed_qty_notes text`,
  `ALTER TABLE pharmacy_purchase_orders ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1`,
  `ALTER TABLE pharmacy_purchase_orders ADD COLUMN IF NOT EXISTS parent_order_id uuid`,
  `ALTER TABLE pharmacy_purchase_orders ADD COLUMN IF NOT EXISTS idempotency_key text`,
  `ALTER TABLE pharmacy_purchase_orders ADD COLUMN IF NOT EXISTS submitted_at timestamptz`,
  `ALTER TABLE pharmacy_purchase_orders ADD COLUMN IF NOT EXISTS sent_at timestamptz`,
  `ALTER TABLE pharmacy_purchase_orders ADD COLUMN IF NOT EXISTS confirmed_at timestamptz`,
  `ALTER TABLE pharmacy_purchase_orders ADD COLUMN IF NOT EXISTS cancelled_at timestamptz`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_purchase_orders_org_number_uq ON pharmacy_purchase_orders (organization_id, po_number)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_purchase_orders_org_idem_uq ON pharmacy_purchase_orders (organization_id, idempotency_key)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_purchase_orders_org_status_created_idx ON pharmacy_purchase_orders (organization_id, status, created_at)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_purchase_orders_org_supplier_idx ON pharmacy_purchase_orders (organization_id, supplier_id)`,

  `ALTER TABLE pharmacy_purchase_order_lines ADD COLUMN IF NOT EXISTS discount_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_purchase_order_lines ADD COLUMN IF NOT EXISTS tax_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_purchase_order_lines ADD COLUMN IF NOT EXISTS notes text`,
  `CREATE INDEX IF NOT EXISTS pharmacy_po_lines_po_idx ON pharmacy_purchase_order_lines (purchase_order_id)`,

  `ALTER TABLE pharmacy_grns ADD COLUMN IF NOT EXISTS idempotency_key text`,
  `ALTER TABLE pharmacy_grns ADD COLUMN IF NOT EXISTS received_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_grns_org_number_uq ON pharmacy_grns (organization_id, grn_number)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_grns_org_idem_uq ON pharmacy_grns (organization_id, idempotency_key)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_grns_org_date_idx ON pharmacy_grns (organization_id, received_date)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_grns_po_idx ON pharmacy_grns (purchase_order_id)`,
  `ALTER TABLE pharmacy_grn_lines ADD COLUMN IF NOT EXISTS purchase_order_line_id uuid`,

  `CREATE TABLE IF NOT EXISTS pharmacy_purchase_invoices (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    supplier_id uuid NOT NULL REFERENCES pops_suppliers(id) ON DELETE RESTRICT,
    grn_id uuid REFERENCES pharmacy_grns(id) ON DELETE SET NULL,
    purchase_order_id uuid REFERENCES pharmacy_purchase_orders(id) ON DELETE SET NULL,
    invoice_number text NOT NULL,
    supplier_invoice_number text,
    invoice_date date NOT NULL,
    due_date date,
    status text NOT NULL DEFAULT 'draft',
    subtotal_pkr integer NOT NULL DEFAULT 0,
    discount_pkr integer NOT NULL DEFAULT 0,
    tax_pkr integer NOT NULL DEFAULT 0,
    total_pkr integer NOT NULL DEFAULT 0,
    amount_paid_pkr integer NOT NULL DEFAULT 0,
    notes text,
    accounting_note text,
    created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    posted_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_purchase_invoices_org_number_uq ON pharmacy_purchase_invoices (organization_id, invoice_number)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_purchase_invoices_org_status_idx ON pharmacy_purchase_invoices (organization_id, status, created_at)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_purchase_invoices_supplier_idx ON pharmacy_purchase_invoices (organization_id, supplier_id)`,
  `CREATE TABLE IF NOT EXISTS pharmacy_purchase_invoice_lines (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id uuid NOT NULL REFERENCES pharmacy_purchase_invoices(id) ON DELETE CASCADE,
    medicine_id uuid NOT NULL REFERENCES pharmacy_medicines(id) ON DELETE RESTRICT,
    grn_line_id uuid,
    quantity integer NOT NULL,
    unit_cost_pkr integer NOT NULL DEFAULT 0,
    discount_pkr integer NOT NULL DEFAULT 0,
    tax_pkr integer NOT NULL DEFAULT 0,
    line_total_pkr integer NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS pharmacy_purchase_invoice_lines_inv_idx ON pharmacy_purchase_invoice_lines (invoice_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_purchase_returns_org_number_uq ON pharmacy_purchase_returns (organization_id, return_number)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_purchase_returns_org_created_idx ON pharmacy_purchase_returns (organization_id, created_at)`,

  // ── Phase 7 Delivery + Collections + Aging + Recovery (additive) ──────────
  `CREATE TABLE IF NOT EXISTS pharmacy_vehicles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL,
    code text NOT NULL,
    registration_no text NOT NULL,
    vehicle_type text,
    status text NOT NULL DEFAULT 'available',
    notes text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_vehicles_org_code_uq ON pharmacy_vehicles (organization_id, code)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_vehicles_org_status_idx ON pharmacy_vehicles (organization_id, status)`,
  `CREATE TABLE IF NOT EXISTS pharmacy_drivers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL,
    code text NOT NULL,
    name text NOT NULL,
    phone text,
    status text NOT NULL DEFAULT 'active',
    vehicle_id uuid REFERENCES pharmacy_vehicles(id) ON DELETE SET NULL,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_drivers_org_code_uq ON pharmacy_drivers (organization_id, code)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_drivers_org_status_idx ON pharmacy_drivers (organization_id, status)`,
  `ALTER TABLE pharmacy_deliveries ADD COLUMN IF NOT EXISTS driver_id uuid REFERENCES pharmacy_drivers(id) ON DELETE SET NULL`,
  `ALTER TABLE pharmacy_deliveries ADD COLUMN IF NOT EXISTS vehicle_id uuid REFERENCES pharmacy_vehicles(id) ON DELETE SET NULL`,
  `ALTER TABLE pharmacy_deliveries ADD COLUMN IF NOT EXISTS warehouse_id uuid`,
  `ALTER TABLE pharmacy_deliveries ADD COLUMN IF NOT EXISTS priority text DEFAULT 'normal'`,
  `ALTER TABLE pharmacy_deliveries ADD COLUMN IF NOT EXISTS address text`,
  `ALTER TABLE pharmacy_deliveries ADD COLUMN IF NOT EXISTS contact_name text`,
  `ALTER TABLE pharmacy_deliveries ADD COLUMN IF NOT EXISTS contact_phone text`,
  `ALTER TABLE pharmacy_deliveries ADD COLUMN IF NOT EXISTS receiver_name text`,
  `ALTER TABLE pharmacy_deliveries ADD COLUMN IF NOT EXISTS signature_ref text`,
  `ALTER TABLE pharmacy_deliveries ADD COLUMN IF NOT EXISTS photo_ref text`,
  `ALTER TABLE pharmacy_deliveries ADD COLUMN IF NOT EXISTS refusal_reason text`,
  `ALTER TABLE pharmacy_deliveries ADD COLUMN IF NOT EXISTS idempotency_key text`,
  `ALTER TABLE pharmacy_deliveries ADD COLUMN IF NOT EXISTS dispatched_at timestamptz`,
  `ALTER TABLE pharmacy_deliveries ADD COLUMN IF NOT EXISTS out_for_delivery_at timestamptz`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_deliveries_org_number_uq ON pharmacy_deliveries (organization_id, delivery_number)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_deliveries_org_idem_uq ON pharmacy_deliveries (organization_id, idempotency_key)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_deliveries_org_created_idx ON pharmacy_deliveries (organization_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_deliveries_org_customer_idx ON pharmacy_deliveries (organization_id, trade_customer_id)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_deliveries_org_driver_idx ON pharmacy_deliveries (organization_id, driver_id)`,
  `CREATE TABLE IF NOT EXISTS pharmacy_delivery_lines (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    delivery_id uuid NOT NULL REFERENCES pharmacy_deliveries(id) ON DELETE CASCADE,
    medicine_id uuid REFERENCES pharmacy_medicines(id) ON DELETE SET NULL,
    product_label text,
    batch_id uuid REFERENCES pharmacy_medicine_batches(id) ON DELETE SET NULL,
    batch_number text,
    quantity integer NOT NULL DEFAULT 0,
    delivered_qty integer NOT NULL DEFAULT 0,
    returned_qty integer NOT NULL DEFAULT 0,
    notes text
  )`,
  `CREATE INDEX IF NOT EXISTS pharmacy_delivery_lines_delivery_idx ON pharmacy_delivery_lines (delivery_id)`,
  `ALTER TABLE pharmacy_collections ADD COLUMN IF NOT EXISTS cheque_number text`,
  `ALTER TABLE pharmacy_collections ADD COLUMN IF NOT EXISTS cheque_bank text`,
  `ALTER TABLE pharmacy_collections ADD COLUMN IF NOT EXISTS cheque_date date`,
  `ALTER TABLE pharmacy_collections ADD COLUMN IF NOT EXISTS cheque_status text`,
  `ALTER TABLE pharmacy_collections ADD COLUMN IF NOT EXISTS unallocated_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_collections ADD COLUMN IF NOT EXISTS idempotency_key text`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_collections_org_number_uq ON pharmacy_collections (organization_id, collection_number)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_collections_org_idem_uq ON pharmacy_collections (organization_id, idempotency_key)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_collections_org_customer_idx ON pharmacy_collections (organization_id, trade_customer_id)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_collections_org_cheque_status_idx ON pharmacy_collections (organization_id, cheque_status)`,
  `CREATE TABLE IF NOT EXISTS pharmacy_collection_allocations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    collection_id uuid NOT NULL REFERENCES pharmacy_collections(id) ON DELETE CASCADE,
    invoice_id uuid NOT NULL REFERENCES pharmacy_dist_invoices(id) ON DELETE RESTRICT,
    amount_pkr integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS pharmacy_collection_alloc_collection_idx ON pharmacy_collection_allocations (collection_id)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_collection_alloc_invoice_idx ON pharmacy_collection_allocations (invoice_id)`,
  `CREATE TABLE IF NOT EXISTS pharmacy_promises_to_pay (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL,
    promise_number text NOT NULL,
    trade_customer_id uuid NOT NULL REFERENCES pharmacy_trade_customers(id) ON DELETE RESTRICT,
    invoice_id uuid REFERENCES pharmacy_dist_invoices(id) ON DELETE SET NULL,
    promised_amount_pkr integer NOT NULL,
    promise_date date NOT NULL,
    status text NOT NULL DEFAULT 'open',
    notes text,
    created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_promises_org_number_uq ON pharmacy_promises_to_pay (organization_id, promise_number)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_promises_org_customer_idx ON pharmacy_promises_to_pay (organization_id, trade_customer_id)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_promises_org_status_date_idx ON pharmacy_promises_to_pay (organization_id, status, promise_date)`,

  // Phase 8 — Field force (additive)
  `ALTER TABLE pharmacy_sales_force_profiles ADD COLUMN IF NOT EXISTS branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL`,
  `ALTER TABLE pharmacy_sales_force_profiles ADD COLUMN IF NOT EXISTS manager_employee_id uuid REFERENCES pops_employees(id) ON DELETE SET NULL`,
  `ALTER TABLE pharmacy_sales_force_profiles ADD COLUMN IF NOT EXISTS primary_route_id uuid REFERENCES pharmacy_routes(id) ON DELETE SET NULL`,
  `ALTER TABLE pharmacy_sales_force_profiles ADD COLUMN IF NOT EXISTS geo_territory_id uuid REFERENCES pharmacy_geo_territories(id) ON DELETE SET NULL`,
  `ALTER TABLE pharmacy_sales_force_profiles ADD COLUMN IF NOT EXISTS daily_visit_target integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_sales_force_profiles ADD COLUMN IF NOT EXISTS monthly_sales_target_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_sales_force_profiles ADD COLUMN IF NOT EXISTS monthly_collection_target_pkr integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_sales_force_profiles ADD COLUMN IF NOT EXISTS visit_frequency text`,
  `ALTER TABLE pharmacy_sales_force_profiles ADD COLUMN IF NOT EXISTS working_days text`,
  `ALTER TABLE pharmacy_sales_force_profiles ADD COLUMN IF NOT EXISTS notes text`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_sf_org_employee_uq ON pharmacy_sales_force_profiles (organization_id, employee_id)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_sf_org_status_idx ON pharmacy_sales_force_profiles (organization_id, status)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_sf_org_territory_idx ON pharmacy_sales_force_profiles (organization_id, territory_id)`,
  `ALTER TABLE pharmacy_routes ADD COLUMN IF NOT EXISTS salesman_employee_id uuid REFERENCES pops_employees(id) ON DELETE SET NULL`,
  `ALTER TABLE pharmacy_routes ADD COLUMN IF NOT EXISTS branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL`,
  `CREATE INDEX IF NOT EXISTS pharmacy_routes_org_status_idx ON pharmacy_routes (organization_id, status)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_routes_org_salesman_idx ON pharmacy_routes (organization_id, salesman_employee_id)`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS visit_number text`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS planned_date date`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS planned_sequence integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS started_at timestamptz`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS completed_at timestamptz`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS outcome text`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS contact_person text`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS customer_feedback text`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS follow_up_required boolean NOT NULL DEFAULT false`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS follow_up_date date`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS follow_up_action text`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS next_visit_date date`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS pjp_id uuid`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS pjp_version integer`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS route_id uuid REFERENCES pharmacy_routes(id) ON DELETE SET NULL`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS territory_id uuid REFERENCES pharmacy_territories(id) ON DELETE SET NULL`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS rescheduled_from_id uuid`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS reason text`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS latitude text`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS longitude text`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS location_accuracy text`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS location_captured_at timestamptz`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS idempotency_key text`,
  `ALTER TABLE pharmacy_visits ADD COLUMN IF NOT EXISTS created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_visits_org_number_uq ON pharmacy_visits (organization_id, visit_number)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_visits_org_idem_uq ON pharmacy_visits (organization_id, idempotency_key)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_visits_plan_uq ON pharmacy_visits (organization_id, employee_id, trade_customer_id, planned_date)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_visits_org_emp_date_idx ON pharmacy_visits (organization_id, employee_id, planned_date)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_visits_org_status_date_idx ON pharmacy_visits (organization_id, status, planned_date)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_visits_org_customer_idx ON pharmacy_visits (organization_id, trade_customer_id)`,
  `ALTER TABLE pharmacy_targets ADD COLUMN IF NOT EXISTS target_number text`,
  `ALTER TABLE pharmacy_targets ADD COLUMN IF NOT EXISTS territory_id uuid REFERENCES pharmacy_territories(id) ON DELETE SET NULL`,
  `ALTER TABLE pharmacy_targets ADD COLUMN IF NOT EXISTS route_id uuid REFERENCES pharmacy_routes(id) ON DELETE SET NULL`,
  `ALTER TABLE pharmacy_targets ADD COLUMN IF NOT EXISTS branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL`,
  `ALTER TABLE pharmacy_targets ADD COLUMN IF NOT EXISTS target_visits integer NOT NULL DEFAULT 0`,
  `ALTER TABLE pharmacy_targets ADD COLUMN IF NOT EXISTS scope_type text NOT NULL DEFAULT 'salesman'`,
  `ALTER TABLE pharmacy_targets ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1`,
  `ALTER TABLE pharmacy_targets ADD COLUMN IF NOT EXISTS previous_target_id uuid`,
  `ALTER TABLE pharmacy_targets ADD COLUMN IF NOT EXISTS change_reason text`,
  `ALTER TABLE pharmacy_targets ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active'`,
  `ALTER TABLE pharmacy_targets ADD COLUMN IF NOT EXISTS created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_targets_org_number_uq ON pharmacy_targets (organization_id, target_number)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_targets_org_scope_period_idx ON pharmacy_targets (organization_id, scope_type, period_start, period_end)`,
  `CREATE TABLE IF NOT EXISTS pharmacy_salesman_routes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    employee_id uuid NOT NULL REFERENCES pops_employees(id) ON DELETE CASCADE,
    route_id uuid NOT NULL REFERENCES pharmacy_routes(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_salesman_routes_uq ON pharmacy_salesman_routes (organization_id, employee_id, route_id)`,
  `CREATE TABLE IF NOT EXISTS pharmacy_route_customers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    route_id uuid NOT NULL REFERENCES pharmacy_routes(id) ON DELETE CASCADE,
    trade_customer_id uuid NOT NULL REFERENCES pharmacy_trade_customers(id) ON DELETE CASCADE,
    sequence_no integer NOT NULL DEFAULT 0,
    preferred_visit_day integer,
    visit_frequency text NOT NULL DEFAULT 'weekly',
    priority text NOT NULL DEFAULT 'normal',
    notes text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_route_customers_uq ON pharmacy_route_customers (organization_id, route_id, trade_customer_id)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_route_customers_route_seq_idx ON pharmacy_route_customers (route_id, sequence_no)`,
  `CREATE TABLE IF NOT EXISTS pharmacy_pjps (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL,
    pjp_number text NOT NULL,
    name text NOT NULL,
    employee_id uuid NOT NULL REFERENCES pops_employees(id) ON DELETE RESTRICT,
    territory_id uuid REFERENCES pharmacy_territories(id) ON DELETE SET NULL,
    route_id uuid REFERENCES pharmacy_routes(id) ON DELETE SET NULL,
    effective_from date NOT NULL,
    effective_to date,
    status text NOT NULL DEFAULT 'active',
    frequency text NOT NULL DEFAULT 'weekly',
    working_days text,
    version integer NOT NULL DEFAULT 1,
    previous_pjp_id uuid,
    change_reason text,
    notes text,
    created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pharmacy_pjps_org_number_uq ON pharmacy_pjps (organization_id, pjp_number)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_pjps_org_emp_status_idx ON pharmacy_pjps (organization_id, employee_id, status)`,
  `CREATE INDEX IF NOT EXISTS pharmacy_pjps_org_effective_idx ON pharmacy_pjps (organization_id, effective_from, effective_to)`,
  `CREATE TABLE IF NOT EXISTS pharmacy_pjp_lines (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    pjp_id uuid NOT NULL REFERENCES pharmacy_pjps(id) ON DELETE CASCADE,
    day_of_week integer,
    trade_customer_id uuid NOT NULL REFERENCES pharmacy_trade_customers(id) ON DELETE RESTRICT,
    route_id uuid REFERENCES pharmacy_routes(id) ON DELETE SET NULL,
    sequence_no integer NOT NULL DEFAULT 0,
    visit_type text NOT NULL DEFAULT 'regular',
    priority text NOT NULL DEFAULT 'normal',
    planned_duration_min integer,
    notes text
  )`,
  `CREATE INDEX IF NOT EXISTS pharmacy_pjp_lines_pjp_day_idx ON pharmacy_pjp_lines (pjp_id, day_of_week, sequence_no)`,
  `CREATE TABLE IF NOT EXISTS pharmacy_field_force_audits (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    entity_type text NOT NULL,
    entity_id uuid NOT NULL,
    action text NOT NULL,
    old_value text,
    new_value text,
    reason text,
    user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS pharmacy_ff_audits_org_entity_idx ON pharmacy_field_force_audits (organization_id, entity_type, entity_id)`,
  // Phase 9 finance — extend existing accounting (do not create a second ledger).
  `ALTER TABLE pops_accounts ADD COLUMN IF NOT EXISTS parent_account_id uuid`,
  `ALTER TABLE pops_accounts ADD COLUMN IF NOT EXISTS description text`,
  `ALTER TABLE pops_journal_entries ADD COLUMN IF NOT EXISTS reversed_from_entry_id uuid`,
  `ALTER TABLE pops_journal_entries ADD COLUMN IF NOT EXISTS reverse_reason text`,
  `ALTER TABLE pops_journal_entries ADD COLUMN IF NOT EXISTS reversed_by text`,
  `ALTER TABLE pops_journal_entries ADD COLUMN IF NOT EXISTS reversed_at timestamptz`,
  `ALTER TABLE pops_bank_transactions ADD COLUMN IF NOT EXISTS matched_status text NOT NULL DEFAULT 'unmatched'`,
  `ALTER TABLE pops_bank_transactions ADD COLUMN IF NOT EXISTS statement_ref text`,
  `ALTER TABLE pops_bank_transactions ADD COLUMN IF NOT EXISTS statement_date date`,
  `CREATE TABLE IF NOT EXISTS pops_financial_periods (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    name text NOT NULL,
    start_date date NOT NULL,
    end_date date NOT NULL,
    status text NOT NULL DEFAULT 'open',
    closed_by text,
    closed_at timestamptz,
    reopened_by text,
    reopened_at timestamptz,
    reopen_reason text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS pops_financial_periods_org_branch_idx ON pops_financial_periods (organization_id, branch_id, start_date)`,
  `CREATE TABLE IF NOT EXISTS pops_duty_stations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    code text NOT NULL,
    name text NOT NULL,
    kind text NOT NULL DEFAULT 'counter',
    sort_order integer NOT NULL DEFAULT 0,
    is_active text NOT NULL DEFAULT 'true',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pops_duty_stations_branch_code_uq ON pops_duty_stations (branch_id, code)`,
  `CREATE TABLE IF NOT EXISTS pops_duty_templates (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    employee_id uuid NOT NULL REFERENCES pops_employees(id) ON DELETE CASCADE,
    station_id uuid NOT NULL REFERENCES pops_duty_stations(id) ON DELETE CASCADE,
    shift_label text,
    days_of_week text NOT NULL DEFAULT 'daily',
    notes text,
    is_active text NOT NULL DEFAULT 'true',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS pops_duty_templates_branch_idx ON pops_duty_templates (branch_id, is_active)`,
  `CREATE TABLE IF NOT EXISTS pops_duty_assignments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES pops_branches(id) ON DELETE CASCADE,
    duty_date date NOT NULL,
    employee_id uuid NOT NULL REFERENCES pops_employees(id) ON DELETE CASCADE,
    station_id uuid NOT NULL REFERENCES pops_duty_stations(id) ON DELETE CASCADE,
    shift_label text,
    notes text,
    source text NOT NULL DEFAULT 'manual',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pops_duty_assignments_day_emp_uq ON pops_duty_assignments (branch_id, duty_date, employee_id)`,
  `CREATE INDEX IF NOT EXISTS pops_duty_assignments_day_idx ON pops_duty_assignments (branch_id, duty_date)`,
  `CREATE INDEX IF NOT EXISTS pops_journal_org_branch_date_idx ON pops_journal_entries (organization_id, branch_id, entry_date)`,
  `CREATE INDEX IF NOT EXISTS pops_journal_org_source_idx ON pops_journal_entries (organization_id, source, source_ref)`,
  `CREATE INDEX IF NOT EXISTS pops_journal_lines_account_idx ON pops_journal_lines (account_id, entry_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pops_journal_org_source_ref_uq ON pops_journal_entries (organization_id, source, source_ref) WHERE source_ref IS NOT NULL AND status = 'posted'`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pops_accounts_org_branch_code_uq ON pops_accounts (organization_id, branch_id, code)`,
  `CREATE TABLE IF NOT EXISTS pharmacy_io_jobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL,
    user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    kind text NOT NULL,
    module text NOT NULL,
    file_name text,
    status text NOT NULL DEFAULT 'queued',
    total_rows integer NOT NULL DEFAULT 0,
    imported_rows integer NOT NULL DEFAULT 0,
    failed_rows integer NOT NULL DEFAULT 0,
    duplicate_rows integer NOT NULL DEFAULT 0,
    skipped_rows integer NOT NULL DEFAULT 0,
    mapping_json text,
    error_json text,
    filters_json text,
    created_at timestamptz NOT NULL DEFAULT now(),
    completed_at timestamptz
  )`,
  `CREATE INDEX IF NOT EXISTS pharmacy_io_jobs_org_created_idx ON pharmacy_io_jobs (organization_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS sync_applied_mutations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    idempotency_key text NOT NULL,
    client_mutation_id text NOT NULL,
    entity_type text NOT NULL,
    entity_id text,
    result_json text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS sync_applied_org_idem_uidx ON sync_applied_mutations (organization_id, idempotency_key)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS sync_applied_org_mutation_uidx ON sync_applied_mutations (organization_id, client_mutation_id)`,
  `CREATE INDEX IF NOT EXISTS sync_applied_org_created_idx ON sync_applied_mutations (organization_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS sync_devices (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    device_id text NOT NULL,
    device_name text,
    app_version text,
    platform text,
    status text NOT NULL DEFAULT 'active',
    last_cursor text,
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS sync_devices_org_device_uidx ON sync_devices (organization_id, device_id)`,
  `CREATE INDEX IF NOT EXISTS sync_devices_org_user_idx ON sync_devices (organization_id, user_id)`,
  `CREATE TABLE IF NOT EXISTS platform_media_assets (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    uploaded_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    kind text NOT NULL DEFAULT 'other',
    mime_type text NOT NULL,
    original_name text NOT NULL DEFAULT '',
    byte_size integer NOT NULL DEFAULT 0,
    width integer,
    height integer,
    duration_sec integer,
    storage_path text NOT NULL,
    source text NOT NULL DEFAULT 'upload',
    flag_status text NOT NULL DEFAULT 'none',
    flag_note text,
    flagged_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    flagged_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    deleted_at timestamptz
  )`,
  `CREATE INDEX IF NOT EXISTS platform_media_assets_org_idx ON platform_media_assets (organization_id)`,
  `CREATE INDEX IF NOT EXISTS platform_media_assets_user_idx ON platform_media_assets (uploaded_by_user_id)`,
  `CREATE INDEX IF NOT EXISTS platform_media_assets_flag_idx ON platform_media_assets (flag_status)`,
];
function loadEducationSchemaSql(appRoot) {
  const scriptsDir = join(appRoot, "scripts");
  const chunks = [];
  for (const file of EDUCATION_SCHEMA_FILES) {
    const path = join(scriptsDir, file);
    if (!existsSync(path)) {
      console.warn(`[ensure-schema] education SQL missing: ${path}`);
      continue;
    }
    chunks.push(`-- ${file}\n${readFileSync(path, "utf8")}`);
  }
  return chunks;
}

function loadEmbroiderySchemaSql(appRoot) {
  const sqlDir = join(appRoot, "packages", "database-pg", "sql");
  const chunks = [];
  for (const file of EMBROIDERY_SCHEMA_FILES) {
    const path = join(sqlDir, file);
    if (!existsSync(path)) {
      console.warn(`[ensure-schema] embroidery SQL missing: ${path}`);
      continue;
    }
    chunks.push(`-- ${file}\n${readFileSync(path, "utf8")}`);
  }
  return chunks;
}

function loadFactorySchemaSql(appRoot) {
  const sqlDir = join(appRoot, "packages", "database-pg", "sql");
  const chunks = [];
  for (const file of FACTORY_SCHEMA_FILES) {
    const path = join(sqlDir, file);
    if (!existsSync(path)) {
      console.warn(`[ensure-schema] factory SQL missing: ${path}`);
      continue;
    }
    chunks.push(`-- ${file}\n${readFileSync(path, "utf8")}`);
  }
  return chunks;
}

function loadTaqreebSchemaSql(appRoot) {
  const sqlDir = join(appRoot, "packages", "database-pg", "sql");
  const chunks = [];
  for (const file of TAQREEB_SCHEMA_FILES) {
    const path = join(sqlDir, file);
    if (!existsSync(path)) {
      console.warn(`[ensure-schema] taqreeb SQL missing: ${path}`);
      continue;
    }
    chunks.push(`-- ${file}\n${readFileSync(path, "utf8")}`);
  }
  return chunks;
}

function loadRestaurantAiSchemaSql(appRoot) {
  const sqlDir = join(appRoot, "packages", "database-pg", "sql");
  const chunks = [];
  for (const file of RESTAURANT_AI_SCHEMA_FILES) {
    const path = join(sqlDir, file);
    if (!existsSync(path)) {
      console.warn(`[ensure-schema] restaurant-ai SQL missing: ${path}`);
      continue;
    }
    chunks.push(`-- ${file}\n${readFileSync(path, "utf8")}`);
  }
  return chunks;
}

export function ensureCriticalSchema() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    console.error("[ensure-schema] DATABASE_URL missing");
    return false;
  }

  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const apiRoot = join(scriptDir, "..");
  const appRoot = resolveWorkspaceRoot(apiRoot);
  const dbPkgRoot = join(appRoot, "packages", "database-pg");
  const educationSqlChunks = loadEducationSchemaSql(appRoot);
  const embroiderySqlChunks = loadEmbroiderySchemaSql(appRoot);
  const factorySqlChunks = loadFactorySchemaSql(appRoot);
  const taqreebSqlChunks = loadTaqreebSchemaSql(appRoot);
  const restaurantAiSqlChunks = loadRestaurantAiSchemaSql(appRoot);

  const runner = `
const { Client } = require("pg");
const statements = ${JSON.stringify(STATEMENTS)};
const educationChunks = ${JSON.stringify(educationSqlChunks)};
const embroideryChunks = ${JSON.stringify(embroiderySqlChunks)};
const factoryChunks = ${JSON.stringify(factorySqlChunks)};
const taqreebChunks = ${JSON.stringify(taqreebSqlChunks)};
const restaurantAiChunks = ${JSON.stringify(restaurantAiSqlChunks)};
function stripSsl(raw) {
  try {
    const url = new URL(raw);
    url.searchParams.delete("sslmode");
    url.searchParams.delete("ssl");
    url.searchParams.delete("uselibpqcompat");
    return url.toString();
  } catch {
    return raw;
  }
}
(async () => {
  const raw = process.env.DATABASE_URL || "";
  const local = /localhost|127\\.0\\.0\\.1/.test(raw);
  const client = new Client({
    connectionString: stripSsl(raw),
    connectionTimeoutMillis: 10_000,
    ssl: local ? false : { rejectUnauthorized: false },
  });
  await client.connect();
  // Never wait forever on locks held by the still-running previous Railway replica.
  try {
    await client.query("SET lock_timeout = '5s'");
    await client.query("SET statement_timeout = '60s'");
  } catch (err) {
    console.warn("[ensure-schema] could not set timeouts:", err && err.message ? err.message : err);
  }
  let ok = 0;
  let skipped = 0;
  for (const sql of statements) {
    try {
      await client.query(sql);
      ok += 1;
    } catch (err) {
      skipped += 1;
      const msg = err && err.message ? err.message : String(err);
      if (!/lock_timeout|canceling statement/i.test(msg)) {
        console.warn("[ensure-schema] skip:", msg);
      }
    }
  }
  console.log("[ensure-schema] statements ok=" + ok + " skipped=" + skipped);

  // Skip education DDL when core table already exists (idempotent but slow on every boot).
  let educationPresent = false;
  try {
    const reg = await client.query("select to_regclass('public.education_students') as present");
    educationPresent = Boolean(reg.rows[0] && reg.rows[0].present);
  } catch {
    educationPresent = false;
  }
  if (educationPresent) {
    console.log("[ensure-schema] education_students present — skip education SQL chunks");
  } else {
    for (const chunk of educationChunks) {
      try {
        await client.query(chunk);
        console.log("[ensure-schema] OK: education schema chunk", chunk.slice(0, 40).replace(/\\n/g, " "));
      } catch (err) {
        console.warn("[ensure-schema] education skip:", err && err.message ? err.message : err);
      }
    }
  }

  let embroideryPresent = false;
  try {
    const reg = await client.query("select to_regclass('public.embroidery_designs') as present");
    embroideryPresent = Boolean(reg.rows[0] && reg.rows[0].present);
  } catch {
    embroideryPresent = false;
  }
  if (embroideryPresent) {
    console.log("[ensure-schema] embroidery_designs present — skip embroidery SQL chunks");
  } else {
    for (const chunk of embroideryChunks) {
      try {
        await client.query(chunk);
        console.log("[ensure-schema] OK: embroidery schema chunk", chunk.slice(0, 40).replace(/\\n/g, " "));
      } catch (err) {
        console.warn("[ensure-schema] embroidery skip:", err && err.message ? err.message : err);
      }
    }
  }

  let factoryPresent = false;
  try {
    const reg = await client.query("select to_regclass('public.factory_parties') as present");
    factoryPresent = Boolean(reg.rows[0] && reg.rows[0].present);
  } catch {
    factoryPresent = false;
  }
  if (factoryPresent) {
    console.log("[ensure-schema] factory_parties present — skip factory SQL chunks");
  } else {
    for (const chunk of factoryChunks) {
      try {
        await client.query(chunk);
        console.log("[ensure-schema] OK: factory schema chunk", chunk.slice(0, 40).replace(/\\n/g, " "));
      } catch (err) {
        console.warn("[ensure-schema] factory skip:", err && err.message ? err.message : err);
      }
    }
  }

  let taqreebPresent = false;
  try {
    const reg = await client.query("select to_regclass('public.taqreeb_halls') as present");
    taqreebPresent = Boolean(reg.rows[0] && reg.rows[0].present);
  } catch {
    taqreebPresent = false;
  }
  if (taqreebPresent) {
    console.log("[ensure-schema] taqreeb_halls present — skip taqreeb SQL chunks");
  } else {
    for (const chunk of taqreebChunks) {
      try {
        await client.query(chunk);
        console.log("[ensure-schema] OK: taqreeb schema chunk", chunk.slice(0, 40).replace(/\\n/g, " "));
      } catch (err) {
        console.warn("[ensure-schema] taqreeb skip:", err && err.message ? err.message : err);
      }
    }
  }

  for (const chunk of restaurantAiChunks) {
    const parts = String(chunk)
      .split(";")
      .map((s) => s.trim())
      .filter((s) => s.replace(/--[^\\n]*/g, "").trim().length > 0);
    for (const part of parts) {
      try {
        await client.query(part);
        console.log("[ensure-schema] OK: restaurant-ai", part.slice(0, 48).replace(/\\n/g, " "));
      } catch (err) {
        console.warn("[ensure-schema] restaurant-ai skip:", err && err.message ? err.message : err);
      }
    }
  }
  await client.end();
})().catch((err) => {
  console.error("[ensure-schema] failed:", err && err.message ? err.message : err);
  process.exit(1);
});
`;

  const result = spawnSync(process.execPath, ["-e", runner], {
    cwd: dbPkgRoot,
    env: process.env,
    stdio: "inherit",
    shell: false,
  });

  if (result.status !== 0) {
    console.error("[ensure-schema] aborted with status", result.status);
    return false;
  }
  console.log("[ensure-schema] critical columns verified.");
  return true;
}
