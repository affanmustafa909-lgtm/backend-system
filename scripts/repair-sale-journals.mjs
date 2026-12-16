/**
 * Backfill balanced POS sale journals for completed bills missing source=sale.
 * Fixes discount imbalance (gross sales + discount debit).
 *
 * Usage (from backend-system):
 *   node scripts/repair-sale-journals.mjs
 *   BRANCH=REST-HQ node scripts/repair-sale-journals.mjs
 *   LIMIT=200 node scripts/repair-sale-journals.mjs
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

const BRANCH_FILTER = (process.env.BRANCH || "").trim().toUpperCase();
const LIMIT = Math.max(1, Math.min(50_000, Number(process.env.LIMIT || 20_000)));
const TAG_ONLY = process.env.TAG_ONLY === "1" || process.env.TAG_ONLY === "true";

const DEFAULT_CHART = [
  ["1101", "Cash Register", "asset", "cash"],
  ["1102", "Bank Accounts", "asset", "bank"],
  ["1103", "Petty Cash", "asset", "cash"],
  ["1201", "Inventory Stock", "asset", "inventory"],
  ["1301", "Accounts Receivable", "asset", "receivable"],
  ["2101", "Vendor Payables", "liability", "payable"],
  ["2201", "Tax Payable", "liability", "tax"],
  ["4101", "Food Sales", "income", "sales"],
  ["4102", "Beverage Sales", "income", "sales"],
  ["4103", "Delivery Revenue", "income", "sales"],
  ["4104", "Service Charges", "income", "sales"],
  ["4105", "Sales Discounts", "expense", "contra"],
  ["3001", "Owner Equity", "equity", "equity"],
];

function salesRevenueAccount(tableLabel) {
  const label = String(tableLabel || "").toLowerCase();
  if (label.includes("delivery") || label.startsWith("dl-")) return "4103";
  if (label.includes("takeaway") || label.startsWith("tw-")) return "4102";
  return "4101";
}

function cashOrBankCode(method) {
  const m = String(method || "cash").toLowerCase();
  if (m.includes("card") || m.includes("bank") || m.includes("jazz") || m.includes("easy")) return "1102";
  return "1101";
}

function buildLines(bill) {
  let payments = [];
  if (bill.payments_json) {
    try {
      payments = JSON.parse(bill.payments_json);
    } catch {
      payments = [];
    }
  }
  if (!Array.isArray(payments) || payments.length === 0) {
    payments = [{ method: "cash", amount: bill.total_pkr }];
  }

  const lines = [];
  let paymentDebit = 0;
  for (const p of payments) {
    const amount = Math.round(Number(p.amount) || 0);
    if (amount <= 0) continue;
    lines.push({
      code: cashOrBankCode(p.method),
      debit: amount,
      credit: 0,
      memo: `${p.method || "cash"} payment`,
    });
    paymentDebit += amount;
  }
  if (paymentDebit <= 0 && bill.total_pkr > 0) {
    lines.push({ code: "1101", debit: bill.total_pkr, credit: 0, memo: "cash payment" });
  }

  if (bill.subtotal_pkr > 0) {
    lines.push({
      code: salesRevenueAccount(bill.table_label),
      debit: 0,
      credit: bill.subtotal_pkr,
      memo: `${bill.table_label} sales`,
    });
  }
  if (bill.discount_pkr > 0) {
    lines.push({ code: "4105", debit: bill.discount_pkr, credit: 0, memo: "Sales discount" });
  }
  if (bill.service_pkr > 0) {
    lines.push({ code: "4104", debit: 0, credit: bill.service_pkr, memo: "Service charges" });
  }
  if ((bill.delivery_charge_pkr || 0) > 0) {
    lines.push({ code: "4103", debit: 0, credit: bill.delivery_charge_pkr, memo: "Delivery charge" });
  }
  if (bill.tax_pkr > 0) {
    lines.push({ code: "2201", debit: 0, credit: bill.tax_pkr, memo: "Tax collected" });
  }

  const debit = lines.reduce((s, l) => s + l.debit, 0);
  const credit = lines.reduce((s, l) => s + l.credit, 0);
  return { lines: lines.filter((l) => l.debit > 0 || l.credit > 0), debit, credit };
}

async function ensureChart(client, organizationId, branchId) {
  for (const [code, name, type, subtype] of DEFAULT_CHART) {
    const existing = await client.query(
      `select id from pops_accounts
       where organization_id = $1 and branch_id = $2 and code = $3 limit 1`,
      [organizationId, branchId, code],
    );
    if (existing.rows.length > 0) continue;
    await client.query(
      `insert into pops_accounts (id, organization_id, branch_id, code, name, type, subtype, active)
       values ($1,$2,$3,$4,$5,$6,$7,true)`,
      [crypto.randomUUID(), organizationId, branchId, code, name, type, subtype],
    );
  }
}

async function accountMap(client, organizationId, branchId) {
  const res = await client.query(
    `select id, code from pops_accounts where organization_id = $1 and branch_id = $2`,
    [organizationId, branchId],
  );
  return new Map(res.rows.map((r) => [r.code, r.id]));
}

async function main() {
  const c = new pg.Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });
  await c.connect();
  console.log("\n=== Repair balanced sale journals ===\n");

  const params = [];
  let where = `b.status = 'completed'
    and not exists (
      select 1 from pops_journal_entries j
      where j.organization_id = b.organization_id
        and j.source = 'sale'
        and j.source_ref = b.bill_ref
    )`;
  if (TAG_ONLY) {
    where += ` and (b.order_ref like $1 or b.bill_ref like $2)`;
    params.push("M30SEED-%", "BILL-M30SEED-%");
  }
  if (BRANCH_FILTER) {
    params.push(BRANCH_FILTER);
    where += ` and upper(br.code) = $${params.length}`;
  }
  params.push(LIMIT);
  const limitParam = `$${params.length}`;

  const bills = await c.query(
    `select b.*, br.code as branch_code
     from pops_bills b
     join pops_branches br on br.id = b.branch_id
     where ${where}
     order by b.created_at asc
     limit ${limitParam}`,
    params,
  );

  console.log(`Found ${bills.rows.length} bills missing sale journals`);

  let posted = 0;
  let skipped = 0;
  const byBranch = new Map();

  for (const bill of bills.rows) {
    const key = `${bill.organization_id}:${bill.branch_id}`;
    if (!byBranch.has(key)) {
      await ensureChart(c, bill.organization_id, bill.branch_id);
      byBranch.set(key, await accountMap(c, bill.organization_id, bill.branch_id));
    }
    const byCode = byBranch.get(key);
    const built = buildLines(bill);
    if (built.debit !== built.credit || built.debit === 0 || built.lines.length < 2) {
      console.warn(
        `SKIP ${bill.bill_ref} (${bill.branch_code}): debit ${built.debit} vs credit ${built.credit}`,
      );
      skipped += 1;
      continue;
    }
    for (const line of built.lines) {
      if (!byCode.has(line.code)) {
        console.warn(`SKIP ${bill.bill_ref}: missing account ${line.code}`);
        skipped += 1;
        built.ok = false;
        break;
      }
    }
    if (built.ok === false) continue;

    const entryDate =
      bill.created_at instanceof Date
        ? bill.created_at.toISOString().slice(0, 10)
        : String(bill.created_at).slice(0, 10);
    const entryId = crypto.randomUUID();
    const entryRef = `JV-SALE-${bill.bill_ref}`;

    try {
      await c.query("BEGIN");
      await c.query(
        `insert into pops_journal_entries (
          id, organization_id, branch_id, entry_ref, entry_date, source, source_ref,
          description, status, created_by, created_at
        ) values ($1,$2,$3,$4,$5,'sale',$6,$7,'posted',$8,coalesce($9::timestamptz, now()))`,
        [
          entryId,
          bill.organization_id,
          bill.branch_id,
          entryRef,
          entryDate,
          bill.bill_ref,
          `POS sale ${bill.bill_ref} — ${bill.table_label}`,
          bill.waiter_name || "system",
          bill.created_at,
        ],
      );
      for (const line of built.lines) {
        await c.query(
          `insert into pops_journal_lines (id, entry_id, account_id, debit_pkr, credit_pkr, memo)
           values ($1,$2,$3,$4,$5,$6)`,
          [
            crypto.randomUUID(),
            entryId,
            byCode.get(line.code),
            line.debit,
            line.credit,
            line.memo,
          ],
        );
      }
      await c.query("COMMIT");
      posted += 1;
      if (posted % 100 === 0) console.log(`  posted ${posted}…`);
    } catch (err) {
      await c.query("ROLLBACK");
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("duplicate") || msg.includes("unique")) {
        skipped += 1;
        continue;
      }
      console.warn(`SKIP ${bill.bill_ref}: ${msg}`);
      skipped += 1;
    }
  }

  console.log(`\nPosted ${posted} balanced journals · skipped ${skipped}`);

  const verify = await c.query(
    `select br.code,
            count(*)::int as sale_journals,
            coalesce(sum(jl.debit_pkr) filter (where a.code in ('1101','1102')),0)::int as cash_bank_debit
     from pops_journal_entries je
     join pops_branches br on br.id = je.branch_id
     join pops_journal_lines jl on jl.entry_id = je.id
     join pops_accounts a on a.id = jl.account_id
     where je.source = 'sale'
     group by br.code
     order by br.code`,
  );
  console.log("\nSale journals by branch:");
  for (const r of verify.rows) {
    console.log(`  ${r.code}: ${r.sale_journals} lines · cash/bank debits Rs ${r.cash_bank_debit}`);
  }
  console.log("\nDone. Refresh dashboard Financial overview.\n");
  await c.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
