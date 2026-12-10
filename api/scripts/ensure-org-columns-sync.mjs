/**
 * Synchronous org-column ensure — runs BEFORE the API accepts traffic.
 * Prevents login 500s when Drizzle schema gains columns before background ensure-schema finishes.
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveWorkspaceRoot } from "./resolve-workspace.mjs";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const apiRoot = join(scriptDir, "..");

/** Keep in sync with packages/database-pg/src/schema/organizations.ts + users MFA columns. */
const ORG_STATEMENTS = [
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
  // Super Admin Google Authenticator — must exist before login selects MFA state.
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret_enc text`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled_at timestamptz`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_pending_secret_enc text`,
  // Per-table customer QR — Drizzle selects this column on every floor/tables read.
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
];

export function ensureOrgColumnsSync() {
  if (!process.env.DATABASE_URL?.trim()) {
    console.warn("[ensure-org-columns] DATABASE_URL missing — skip");
    return false;
  }

  const runner = `
const { Client } = require("pg");
const statements = ${JSON.stringify(ORG_STATEMENTS)};
function stripSsl(raw) {
  try {
    const url = new URL(raw);
    url.searchParams.delete("sslmode");
    url.searchParams.delete("ssl");
    url.searchParams.delete("uselibpqcompat");
    return url.toString();
  } catch { return raw; }
}
(async () => {
  const raw = process.env.DATABASE_URL || "";
  const local = /localhost|127\\.0\\.0\\.1/.test(raw);
  const client = new Client({
    connectionString: stripSsl(raw),
    connectionTimeoutMillis: 8_000,
    ssl: local ? false : { rejectUnauthorized: false },
  });
  await client.connect();
  try {
    await client.query("SET lock_timeout = '5s'");
    await client.query("SET statement_timeout = '20s'");
  } catch {}
  let ok = 0;
  let skipped = 0;
  for (const sql of statements) {
    try {
      await client.query(sql);
      ok += 1;
    } catch (err) {
      skipped += 1;
      const msg = err && err.message ? err.message : String(err);
      if (!/lock_timeout|canceling statement|already exists/i.test(msg)) {
        console.warn("[ensure-org-columns] skip:", msg);
      }
    }
  }
  await client.end();
  console.log("[ensure-org-columns] ok=" + ok + " skipped=" + skipped);
  process.exit(0);
})().catch((err) => {
  console.warn("[ensure-org-columns] failed:", err && err.message ? err.message : err);
  process.exit(0);
});
`;

  const appRoot = resolveWorkspaceRoot(apiRoot);
  const dbPkgRoot = join(appRoot, "packages", "database-pg");
  const result = spawnSync(process.execPath, ["-e", runner], {
    cwd: dbPkgRoot,
    env: process.env,
    stdio: "inherit",
    shell: false,
    timeout: 25_000,
  });
  return result.status === 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  ensureOrgColumnsSync();
}
