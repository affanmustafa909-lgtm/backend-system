import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const requireFromDb = createRequire(join(root, "packages", "database-pg", "package.json"));
const { Client } = requireFromDb("pg");

const envPath = join(root, ".env");
const envRaw = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
const getEnv = (k) => {
  const m = envRaw.match(new RegExp(`^${k}=(.+)$`, "m"));
  return (process.env[k] || m?.[1] || "").trim().replace(/^["']|["']$/g, "");
};

const DATABASE_URL = getEnv("DATABASE_URL");
if (!DATABASE_URL) {
  console.error("Missing DATABASE_URL");
  process.exit(1);
}

const sql = readFileSync(join(root, "packages", "database-pg", "sql", "ensure_taqreeb_tables.sql"), "utf8");
const client = new Client({
  connectionString: DATABASE_URL,
  ssl: /localhost|127\.0\.0\.1/.test(DATABASE_URL) ? undefined : { rejectUnauthorized: false },
});
await client.connect();
await client.query(sql);
console.log("ensure_taqreeb_tables.sql applied (incl. day_marks)");
await client.end();
