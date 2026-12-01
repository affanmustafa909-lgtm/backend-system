/**
 * Idempotent Taqreeb banquet demo org + halls/bookings on hosted Postgres.
 *
 *   node scripts/seed-taqreeb-demo.mjs
 */
import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const __dirname = dirname(fileURLToPath(import.meta.url));
const requireFromApi = createRequire(join(__dirname, "..", "api", "package.json"));
const requireFromDb = createRequire(join(__dirname, "..", "packages", "database-pg", "package.json"));
const pg = requireFromDb("pg");
const bcrypt = requireFromApi("bcryptjs");
const { Client } = pg;

const envPath = join(__dirname, "..", ".env");
const envRaw = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
const getEnv = (k, fallback = "") => {
  const m = envRaw.match(new RegExp(`^${k}=(.+)$`, "m"));
  return (process.env[k] || m?.[1] || fallback).trim().replace(/^["']|["']$/g, "");
};

const DATABASE_URL = getEnv("DATABASE_URL");
if (!DATABASE_URL) {
  console.error("Missing DATABASE_URL");
  process.exit(1);
}

const EMAIL = (process.env.TAQREEB_ADMIN_EMAIL || "admin.taqreeb@hall.demo").toLowerCase();
const PASSWORD = process.env.SEED_USER_PASSWORD || getEnv("SEED_USER_PASSWORD", "Owner@12345");
const ORG_NAME = "Taqreeb Demo Hall";
const LICENCE_KEY = "LIC-DEMO-TAQREEB";
const BRANCH_CODE = "TQ-HQ";

const ADMIN_PERMS = [
  "*",
  "pops.read",
  "pops.users.manage",
  "taqreeb.read",
  "taqreeb.manage",
];

async function ensureTables(client) {
  const sqlPath = join(__dirname, "..", "packages", "database-pg", "sql", "ensure_taqreeb_tables.sql");
  if (!existsSync(sqlPath)) {
    console.warn("Missing", sqlPath);
    return;
  }
  await client.query(readFileSync(sqlPath, "utf8"));
  console.log("Applied ensure_taqreeb_tables.sql");
}

async function seedDomain(client, orgId, branchId) {
  let hallA;
  const h1 = await client.query(
    `select id from taqreeb_halls where organization_id=$1 and name=$2 limit 1`,
    [orgId, "Grand Ballroom"],
  );
  if (h1.rows[0]) {
    hallA = h1.rows[0].id;
  } else {
    hallA = randomUUID();
    await client.query(
      `insert into taqreeb_halls (id, organization_id, branch_id, name, capacity, rate_pkr, active, notes)
       values ($1,$2,$3,'Grand Ballroom',500,150000,true,'Main marriage hall')`,
      [hallA, orgId, branchId],
    );
    console.log("Seeded Grand Ballroom");
  }

  let hallB;
  const h2 = await client.query(
    `select id from taqreeb_halls where organization_id=$1 and name=$2 limit 1`,
    [orgId, "Garden Pavilion"],
  );
  if (h2.rows[0]) {
    hallB = h2.rows[0].id;
  } else {
    hallB = randomUUID();
    await client.query(
      `insert into taqreeb_halls (id, organization_id, branch_id, name, capacity, rate_pkr, active, notes)
       values ($1,$2,$3,'Garden Pavilion',200,75000,true,'Outdoor / mehndi')`,
      [hallB, orgId, branchId],
    );
    console.log("Seeded Garden Pavilion");
  }

  let customerId;
  const cust = await client.query(
    `select id from taqreeb_customers where organization_id=$1 and phone=$2 limit 1`,
    [orgId, "0300-1112233"],
  );
  if (cust.rows[0]) {
    customerId = cust.rows[0].id;
  } else {
    customerId = randomUUID();
    await client.query(
      `insert into taqreeb_customers (id, organization_id, name, phone, email, notes)
       values ($1,$2,'Ahmed Khan','0300-1112233','ahmed@demo.pk','Seed customer')`,
      [customerId, orgId],
    );
    console.log("Seeded customer Ahmed Khan");
  }

  const existingBooking = await client.query(
    `select id from taqreeb_bookings where organization_id=$1 and title=$2 limit 1`,
    [orgId, "Seed Wedding — Ahmed"],
  );
  let bookingId;
  if (existingBooking.rows[0]) {
    bookingId = existingBooking.rows[0].id;
  } else {
    bookingId = randomUUID();
    const start = new Date();
    start.setDate(start.getDate() + 14);
    start.setHours(18, 0, 0, 0);
    const end = new Date(start);
    end.setHours(23, 0, 0, 0);
    await client.query(
      `insert into taqreeb_bookings (
        id, organization_id, branch_id, hall_id, customer_id, title,
        starts_at, ends_at, guest_count, package_name, package_amount_pkr, status, notes
      ) values ($1,$2,$3,$4,$5,'Seed Wedding — Ahmed',$6,$7,350,'Royal Package',350000,'confirmed','Seed booking')`,
      [bookingId, orgId, branchId, hallA, customerId, start.toISOString(), end.toISOString()],
    );
    console.log("Seeded booking Seed Wedding — Ahmed");
  }

  const pay = await client.query(
    `select id from taqreeb_payments where organization_id=$1 and booking_id=$2 limit 1`,
    [orgId, bookingId],
  );
  if (!pay.rows[0]) {
    await client.query(
      `insert into taqreeb_payments (id, organization_id, booking_id, amount_pkr, method, status, note)
       values ($1,$2,$3,100000,'bank','pending','Advance due')`,
      [randomUUID(), orgId, bookingId],
    );
    console.log("Seeded pending payment 100000");
  }

  const emp = await client.query(
    `select id from taqreeb_employees where organization_id=$1 and name=$2 limit 1`,
    [orgId, "Sara Reception"],
  );
  if (!emp.rows[0]) {
    await client.query(
      `insert into taqreeb_employees (id, organization_id, branch_id, name, job_title, phone, salary_pkr, active)
       values ($1,$2,$3,'Sara Reception','Receptionist','0300-5556677',45000,true)`,
      [randomUUID(), orgId, branchId],
    );
    console.log("Seeded employee Sara Reception");
  }

  const posCount = await client.query(
    `select count(*)::int as c from taqreeb_pos_items where organization_id=$1`,
    [orgId],
  );
  if ((posCount.rows[0]?.c ?? 0) === 0) {
    const defaults = [
      ["Decor add-on", "decor", 25000, false, 1],
      ["Extra guests (per 50)", "guests", 35000, true, 2],
      ["Stage lights", "av", 15000, false, 3],
      ["Soft drinks tray", "catering", 8000, true, 4],
      ["Live BBQ station", "catering", 55000, true, 5],
      ["Custom amount", "misc", 0, false, 6],
    ];
    for (const [name, category, price, kitchen, sort] of defaults) {
      await client.query(
        `insert into taqreeb_pos_items (id, organization_id, branch_id, name, category, price_pkr, kitchen_flag, active, sort_order)
         values ($1,$2,$3,$4,$5,$6,$7,true,$8)`,
        [randomUUID(), orgId, branchId, name, category, price, kitchen, sort],
      );
    }
    console.log("Seeded POS catalog items");
  }

  const kt = await client.query(
    `select id from taqreeb_kitchen_tickets where organization_id=$1 limit 1`,
    [orgId],
  );
  if (!kt.rows[0]) {
    await client.query(
      `insert into taqreeb_kitchen_tickets (id, organization_id, branch_id, hall_id, booking_id, title, notes, status, items_json)
       values ($1,$2,$3,$4,$5,'Demo BBQ prep','Seed kitchen ticket','queued',$6)`,
      [
        randomUUID(),
        orgId,
        branchId,
        hallA,
        bookingId,
        JSON.stringify([
          { label: "Live BBQ station", qty: 1 },
          { label: "Soft drinks tray", qty: 2 },
        ]),
      ],
    );
    if (hallB) {
      await client.query(
        `insert into taqreeb_kitchen_tickets (id, organization_id, branch_id, hall_id, title, notes, status, items_json)
         values ($1,$2,$3,$4,'Garden canapés','Seed pavilion ticket','preparing',$5)`,
        [
          randomUUID(),
          orgId,
          branchId,
          hallB,
          JSON.stringify([{ label: "Canapé trays", qty: 4 }]),
        ],
      );
    }
    console.log("Seeded kitchen tickets");
  }
}

async function main() {
  const client = new Client({ connectionString: DATABASE_URL, ssl: DATABASE_URL.includes("localhost") ? false : { rejectUnauthorized: false } });
  await client.connect();
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const now = new Date().toISOString();

  try {
    await client.query("BEGIN");
    await ensureTables(client);

    let orgId;
    const byLicence = await client.query(
      `select id, status from organizations where licence_key=$1 limit 1`,
      [LICENCE_KEY],
    );
    if (byLicence.rows[0]) {
      orgId = byLicence.rows[0].id;
      await client.query(
        `update organizations set name=$2, system_type='taqreeb', status='active', licence_plan='demo', updated_at=$3 where id=$1`,
        [orgId, ORG_NAME, now],
      );
      console.log("Updated org", orgId);
    } else {
      orgId = randomUUID();
      await client.query(
        `insert into organizations (
          id, name, system_type, status, licence_key, licence_plan, licence_expires_at, created_at, updated_at
        ) values (
          $1, $2, 'taqreeb', 'active', $3, 'demo', now() + interval '365 days', $4, $4
        )`,
        [orgId, ORG_NAME, LICENCE_KEY, now],
      );
      console.log("Created org", orgId);
    }

    let userId;
    const byEmail = await client.query(`select id from users where lower(email)=lower($1) limit 1`, [EMAIL]);
    if (byEmail.rows[0]) {
      userId = byEmail.rows[0].id;
      await client.query(
        `update users set name=$2, password_hash=$3, last_set_password=$4, status='active', platform_role=null where id=$1`,
        [userId, "Taqreeb Admin", passwordHash, PASSWORD],
      );
      console.log("Updated user", userId);
    } else {
      userId = randomUUID();
      await client.query(
        `insert into users (id, email, name, password_hash, last_set_password, platform_role, status, created_at)
         values ($1,$2,$3,$4,$5,null,'active',$6)`,
        [userId, EMAIL, "Taqreeb Admin", passwordHash, PASSWORD, now],
      );
      console.log("Created user", userId);
    }

    const membership = await client.query(
      `select user_id from organization_memberships where user_id=$1 and organization_id=$2 limit 1`,
      [userId, orgId],
    );
    if (membership.rows[0]) {
      await client.query(
        `update organization_memberships set role='owner', permissions=$3::jsonb, branch_scope='all', pin_required=false, active=true, last_activity_at=$4
         where user_id=$1 and organization_id=$2`,
        [userId, orgId, JSON.stringify(ADMIN_PERMS), now],
      );
    } else {
      await client.query(
        `insert into organization_memberships (
          organization_id, user_id, role, permissions, branch_scope, pin_required, active, last_activity_at, created_at
        ) values ($1,$2,'owner',$3::jsonb,'all',false,true,$4,$4)`,
        [orgId, userId, JSON.stringify(ADMIN_PERMS), now],
      );
    }

    await client.query(`update organizations set created_by=$2 where id=$1`, [orgId, userId]);

    let branchId;
    const branch = await client.query(
      `select id from pops_branches where organization_id=$1 and code=$2 limit 1`,
      [orgId, BRANCH_CODE],
    );
    if (!branch.rows[0]) {
      branchId = randomUUID();
      await client.query(
        `insert into pops_branches (id, organization_id, code, name, city, created_at)
         values ($1,$2,$3,$4,$5,$6)`,
        [branchId, orgId, BRANCH_CODE, "Main Hall Campus", "Lahore", now],
      );
      console.log("Created branch", BRANCH_CODE);
    } else {
      branchId = branch.rows[0].id;
    }

    await seedDomain(client, orgId, branchId);

    await client.query("COMMIT");
    console.log("\nTaqreeb demo ready:");
    console.log(`  email:    ${EMAIL}`);
    console.log(`  password: ${PASSWORD}`);
    console.log(`  branch:   ${BRANCH_CODE}`);
    console.log("  data:     2 halls, sample booking, pending payment, 1 employee");
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Seed failed:", err);
    process.exit(1);
  } finally {
    await client.end();
  }
}

main();
