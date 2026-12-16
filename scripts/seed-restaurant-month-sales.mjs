/**
 * Seed ~30 days of completed POS bills (sales) for restaurant-family branches.
 * Dashboard / Orders / reports read these via /v1/billing/orders.
 *
 * Idempotent: deletes prior rows tagged M30SEED-* then re-inserts.
 *
 * Usage (from backend-system):
 *   node scripts/seed-restaurant-month-sales.mjs
 *   DAYS=30 ORDERS_PER_DAY=12 node scripts/seed-restaurant-month-sales.mjs
 *   BRANCH=KNS node scripts/seed-restaurant-month-sales.mjs
 *   ALL=1 node scripts/seed-restaurant-month-sales.mjs   # every branch with pops_bills usage
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const requireDb = createRequire(path.join(root, "packages", "database-pg", "package.json"));
const pg = requireDb("pg");

const env = fs.readFileSync(path.join(root, ".env"), "utf8");
const dbUrl = env.match(/^DATABASE_URL=(.+)$/m)?.[1]?.trim();
if (!dbUrl) {
  console.error("DATABASE_URL missing in backend-system/.env");
  process.exit(1);
}

const TAG = "M30SEED";
const DAYS = Math.max(1, Math.min(62, Number(process.env.DAYS || 30)));
const ORDERS_PER_DAY = Math.max(1, Math.min(40, Number(process.env.ORDERS_PER_DAY || 10)));
const BRANCH_FILTER = (process.env.BRANCH || "").trim().toUpperCase();
const ALL = process.env.ALL === "1" || process.env.ALL === "true";

const DEFAULT_SYSTEMS = new Set(["restaurant", "ice_cream"]);

const MENU = [
  { label: "Chicken Biryani", unitPrice: 450 },
  { label: "Chicken Karahi (Full)", unitPrice: 1650 },
  { label: "Mutton Handi", unitPrice: 3200 },
  { label: "Chicken Tikka", unitPrice: 890 },
  { label: "Seekh Kebab", unitPrice: 750 },
  { label: "Naan", unitPrice: 80 },
  { label: "Raita", unitPrice: 120 },
  { label: "Fresh Juice", unitPrice: 350 },
  { label: "Soft Drink", unitPrice: 150 },
  { label: "Chocolate Scoop", unitPrice: 250 },
  { label: "Vanilla Scoop", unitPrice: 220 },
  { label: "Family Pack", unitPrice: 1800 },
];

const CHANNELS = [
  { table: "T1", weight: 4 },
  { table: "T2", weight: 3 },
  { table: "T3", weight: 2 },
  { table: "T4", weight: 2 },
  { table: "Takeaway", weight: 3 },
  { table: "Counter", weight: 2 },
];

const PAYMENTS = ["cash", "card", "cash", "cash", "card"];

function uuid() {
  return crypto.randomUUID();
}

function pickWeighted(list) {
  const total = list.reduce((s, x) => s + x.weight, 0);
  let r = Math.random() * total;
  for (const item of list) {
    r -= item.weight;
    if (r <= 0) return item;
  }
  return list[list.length - 1];
}

function dayAt(daysAgo, hour, minute) {
  const d = new Date();
  d.setHours(hour, minute, Math.floor(Math.random() * 50), 0);
  d.setDate(d.getDate() - daysAgo);
  return d;
}

function buildLines() {
  const count = 1 + Math.floor(Math.random() * 4);
  const lines = [];
  const used = new Set();
  for (let i = 0; i < count; i++) {
    let item = MENU[Math.floor(Math.random() * MENU.length)];
    let guard = 0;
    while (used.has(item.label) && guard++ < 8) {
      item = MENU[Math.floor(Math.random() * MENU.length)];
    }
    used.add(item.label);
    const qty = 1 + Math.floor(Math.random() * 3);
    lines.push({ label: item.label, qty, unitPrice: item.unitPrice });
  }
  return lines;
}

function totalsFromLines(lines) {
  const subtotal = lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
  const servicePct = 10;
  const taxPct = 16;
  const discountPkr = Math.random() < 0.15 ? Math.round(subtotal * 0.05) : 0;
  const afterDiscount = Math.max(0, subtotal - discountPkr);
  const service = Math.round((afterDiscount * servicePct) / 100);
  const tax = Math.round(((afterDiscount + service) * taxPct) / 100);
  const total = afterDiscount + service + tax;
  return { subtotal, discountPkr, servicePct, taxPct, service, tax, total };
}

async function main() {
  const c = new pg.Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });
  await c.connect();
  console.log(`\n=== Restaurant month sales seed (${TAG}) ===`);
  console.log(`Days=${DAYS}  Orders/day≈${ORDERS_PER_DAY}  Branch=${BRANCH_FILTER || "(auto)"}  ALL=${ALL}\n`);

  const branchesRes = await c.query(
    `select b.id, b.code, b.name, b.organization_id, o.system_type, o.name as org_name
     from pops_branches b
     join organizations o on o.id = b.organization_id
     where o.status <> 'deleted'
     order by o.system_type, b.code`,
  );

  let branches = branchesRes.rows.filter((b) =>
    ALL ? true : DEFAULT_SYSTEMS.has(b.system_type),
  );
  if (BRANCH_FILTER) {
    branches = branches.filter((b) => b.code.toUpperCase() === BRANCH_FILTER);
  }
  if (branches.length === 0) {
    console.error("No matching branches.");
    await c.end();
    process.exit(1);
  }

  for (const b of branches) {
    console.log(`· ${b.system_type} ${b.code} — ${b.name} (${b.org_name})`);
  }

  await c.query("BEGIN");
  try {
    const del = await c.query(
      `delete from pops_bills where order_ref like $1 or bill_ref like $2`,
      [`${TAG}-%`, `BILL-${TAG}-%`],
    );
    console.log(`\nCleared ${del.rowCount} prior ${TAG} bills`);

    let inserted = 0;
    for (const branch of branches) {
      for (let daysAgo = DAYS - 1; daysAgo >= 0; daysAgo--) {
        // Weekends a bit busier
        const dow = dayAt(daysAgo, 12, 0).getDay();
        const weekendBoost = dow === 0 || dow === 5 || dow === 6 ? 1.4 : 1;
        const count = Math.max(
          3,
          Math.round(ORDERS_PER_DAY * weekendBoost * (0.75 + Math.random() * 0.5)),
        );

        for (let i = 0; i < count; i++) {
          const hour = 11 + Math.floor(Math.random() * 10); // 11–20
          const minute = Math.floor(Math.random() * 60);
          const createdAt = dayAt(daysAgo, hour, minute);
          const ymd = createdAt.toISOString().slice(0, 10).replace(/-/g, "");
          const seq = String(i + 1).padStart(3, "0");
          const orderRef = `${TAG}-${branch.code}-${ymd}-${seq}`;
          const billRef = `BILL-${orderRef}`;
          const channel = pickWeighted(CHANNELS);
          const lines = buildLines();
          const t = totalsFromLines(lines);
          const method = PAYMENTS[Math.floor(Math.random() * PAYMENTS.length)];

          await c.query(
            `insert into pops_bills (
              id, organization_id, branch_id, bill_ref, order_ref, table_label,
              waiter_id, waiter_name, lines_json, notes,
              subtotal_pkr, discount_pkr, service_pkr, tax_pkr, total_pkr,
              service_pct, tax_pct, payments_json, delivery_charge_pkr, status, created_at
            ) values (
              $1,$2,$3,$4,$5,$6,
              null,$7,$8,$9,
              $10,$11,$12,$13,$14,
              $15,$16,$17,0,'completed',$18
            )`,
            [
              uuid(),
              branch.organization_id,
              branch.id,
              billRef,
              orderRef,
              channel.table,
              "Seed Waiter",
              JSON.stringify(lines),
              `${TAG} demo sale`,
              t.subtotal,
              t.discountPkr,
              t.service,
              t.tax,
              t.total,
              t.servicePct,
              t.taxPct,
              JSON.stringify([{ method, amount: t.total }]),
              createdAt,
            ],
          );
          inserted += 1;
        }
      }
    }

    await c.query("COMMIT");
    console.log(`\nInserted ${inserted} completed bills across ${branches.length} branch(es).`);

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const verify = await c.query(
      `select b.code,
              count(*) filter (where bill.created_at >= $1)::int as today_n,
              coalesce(sum(bill.total_pkr) filter (where bill.created_at >= $1), 0)::int as today_pkr,
              count(*)::int as month_n,
              coalesce(sum(bill.total_pkr), 0)::int as month_pkr
       from pops_bills bill
       join pops_branches b on b.id = bill.branch_id
       where bill.order_ref like $2
       group by b.code
       order by b.code`,
      [todayStart.toISOString(), `${TAG}-%`],
    );
    console.log("\nVerify (tag rows):");
    for (const r of verify.rows) {
      console.log(
        `  ${r.code}: today ${r.today_n} orders / Rs ${r.today_pkr.toLocaleString()} · month ${r.month_n} / Rs ${r.month_pkr.toLocaleString()}`,
      );
    }
    console.log("\nDone. Refresh POS → Dashboard (Today / date range).\n");
  } catch (err) {
    await c.query("ROLLBACK");
    throw err;
  } finally {
    await c.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
