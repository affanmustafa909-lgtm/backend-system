/**
 * Seed default counter stations + assign active staff + save as everyday duties.
 *
 * Usage: node scripts/seed-hr-duties.mjs
 */
const API = (process.env.API_BASE || "https://backend-system-production-28a3.up.railway.app").replace(
  /\/$/,
  "",
);
const EMAIL = process.env.EMAIL || "Admin@shehryar.com";
const PASSWORD = process.env.PASSWORD || "Admin123@";
const BRANCH = process.env.BRANCH_CODE || "MAIN";

async function api(method, path, token, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Accept: "application/json",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    const msg = json?.message || json?.error || text || res.statusText;
    throw new Error(`${method} ${path} → ${res.status}: ${typeof msg === "string" ? msg : JSON.stringify(msg)}`);
  }
  return json;
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

async function main() {
  console.log(`[seed-duties] ${API} branch ${BRANCH}`);
  const login = await api("POST", "/v1/auth/login", null, { email: EMAIL, password: PASSWORD });
  const token = login.accessToken;

  const board = await api("GET", `/v1/hr/duties?branchCode=${encodeURIComponent(BRANCH)}`, token);
  console.log(`[seed-duties] stations=${board.stations?.length ?? 0} unassigned=${board.unassignedEmployees?.length ?? 0}`);

  const stations = board.stations || [];
  const pool = [...(board.unassignedEmployees || [])];
  const today = todayIso();

  // Prefer counters first, then kitchen/floor/delivery
  const ordered = [
    ...stations.filter((s) => s.kind === "counter"),
    ...stations.filter((s) => s.kind === "kitchen"),
    ...stations.filter((s) => s.kind === "floor"),
    ...stations.filter((s) => s.kind === "delivery"),
    ...stations.filter((s) => !["counter", "kitchen", "floor", "delivery"].includes(s.kind)),
  ];

  let assigned = 0;
  for (const station of ordered) {
    if (pool.length === 0) break;
    const emp = pool.shift();
    await api("POST", "/v1/hr/duties", token, {
      branchCode: BRANCH,
      dutyDate: today,
      employeeId: emp.id,
      stationId: station.id,
      shiftLabel: emp.shiftLabel || undefined,
    });
    assigned += 1;
    console.log(`[seed-duties] ${emp.displayName} → ${station.name}`);
  }

  if (assigned > 0) {
    await api("POST", "/v1/hr/duties/save-as-templates", token, {
      branchCode: BRANCH,
      dutyDate: today,
      daysOfWeek: "daily",
    });
    console.log("[seed-duties] saved as everyday duties");
  }

  const dash = await api("GET", `/v1/hr/dashboard?branchCode=${encodeURIComponent(BRANCH)}`, token);
  console.log("[seed-duties] dashboard", {
    assignedToday: dash.assignedToday,
    unassignedToday: dash.unassignedToday,
    duties: (dash.todaysDuties || []).length,
  });
  console.log("[seed-duties] done");
}

main().catch((err) => {
  console.error("[seed-duties] FAILED", err.message || err);
  process.exit(1);
});
