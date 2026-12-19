import pg from "pg";

const raw = process.env.DATABASE_URL?.trim();
if (!raw) {
  console.error("DATABASE_URL missing");
  process.exit(1);
}

function stripSsl(connectionString) {
  try {
    const url = new URL(connectionString);
    url.searchParams.delete("sslmode");
    url.searchParams.delete("ssl");
    return url.toString();
  } catch {
    return connectionString;
  }
}

const local = /localhost|127\.0\.0\.1/.test(raw);
const client = new pg.Client({
  connectionString: stripSsl(raw),
  ssl: local ? false : { rejectUnauthorized: false },
});

await client.connect();
await client.query(`CREATE TABLE IF NOT EXISTS demo_signups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES organizations(id) ON DELETE SET NULL,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  full_name text NOT NULL,
  restaurant_name text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL,
  city text,
  branch_count integer,
  message text,
  temp_password text,
  status text NOT NULL DEFAULT 'new',
  seen_at timestamptz,
  ip text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
)`);
await client.query(`CREATE INDEX IF NOT EXISTS demo_signups_created_idx ON demo_signups (created_at DESC)`);
await client.query(`CREATE INDEX IF NOT EXISTS demo_signups_email_idx ON demo_signups (email)`);
await client.query(`CREATE INDEX IF NOT EXISTS demo_signups_seen_idx ON demo_signups (seen_at)`);
const present = await client.query(`select to_regclass('public.demo_signups') as present`);
console.log("demo_signups", present.rows[0]?.present ?? null);
await client.end();
