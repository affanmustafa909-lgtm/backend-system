import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const requireDb = createRequire(path.join(root, "packages", "database-pg", "package.json"));
const pg = requireDb("pg");
const env = fs.readFileSync(path.join(root, ".env"), "utf8");
const dbUrl = env.match(/^DATABASE_URL=(.+)$/m)?.[1]?.trim();

const c = new pg.Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });
await c.connect();
for (const table of ["pops_accounts", "pops_journal_entries", "pops_journal_lines"]) {
  const cols = await c.query(
    `select column_name, column_default, is_nullable
     from information_schema.columns where table_name=$1 order by ordinal_position`,
    [table],
  );
  console.log("\n" + table);
  for (const r of cols.rows) console.log(`  ${r.column_name} def=${r.column_default} null=${r.is_nullable}`);
  const idx = await c.query(`select indexdef from pg_indexes where tablename=$1`, [table]);
  for (const r of idx.rows) console.log("  IDX", r.indexdef);
}
await c.end();
