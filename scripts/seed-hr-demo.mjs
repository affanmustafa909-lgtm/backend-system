/**
 * Seed today's HR attendance, sample leave, and a payroll run for the live branch.
 *
 * Usage:
 *   node scripts/seed-hr-demo.mjs
 *   API_BASE=... EMAIL=... PASSWORD=... BRANCH_CODE=MAIN node scripts/seed-hr-demo.mjs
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

function monthStartIso() {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

function plusDays(n) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const STATUSES = ["present", "present", "late", "present"];

async function main() {
  console.log(`[seed-hr] API ${API} branch ${BRANCH}`);
  const login = await api("POST", "/v1/auth/login", null, { email: EMAIL, password: PASSWORD });
  const token = login.accessToken;
  if (!token) throw new Error("No accessToken from login");

  const empRes = await api("GET", `/v1/hr/employees?branchCode=${encodeURIComponent(BRANCH)}`, token);
  const employees = (empRes.employees || []).filter((e) => e.employmentStatus === "active");
  console.log(`[seed-hr] active employees: ${employees.length}`);
  if (employees.length === 0) throw new Error("No active employees — open HR once or create staff first");

  const today = todayIso();
  const attRes = await api(
    "GET",
    `/v1/hr/attendance?branchCode=${encodeURIComponent(BRANCH)}&date=${today}`,
    token,
  );
  const existingIds = new Set((attRes.records || []).map((r) => r.employeeId));
  let attendanceCreated = 0;
  for (let i = 0; i < employees.length; i++) {
    const emp = employees[i];
    if (existingIds.has(emp.id)) continue;
    const status = STATUSES[i % STATUSES.length];
    try {
      await api("POST", "/v1/hr/attendance", token, {
        branchCode: BRANCH,
        employeeId: emp.id,
        attendanceDate: today,
        shiftLabel: emp.shiftLabel || undefined,
        clockIn: status === "absent" ? undefined : status === "late" ? "14:35" : "14:00",
        status,
        notes: "Demo attendance seed",
      });
      attendanceCreated += 1;
    } catch (err) {
      console.warn(`[seed-hr] attendance skip ${emp.employeeCode}: ${err.message}`);
    }
  }
  console.log(`[seed-hr] attendance created: ${attendanceCreated}`);

  const leaveRes = await api("GET", `/v1/hr/leave?branchCode=${encodeURIComponent(BRANCH)}`, token);
  const leaveList = Array.isArray(leaveRes.requests) ? leaveRes.requests : [];
  const pendingCount = leaveList.filter((l) => l.status === "pending").length;
  if (pendingCount === 0) {
    const pendingEmp = employees[employees.length - 1];
    await api("POST", "/v1/hr/leave", token, {
      branchCode: BRANCH,
      employeeId: pendingEmp.id,
      leaveType: "annual",
      startDate: plusDays(3),
      endDate: plusDays(4),
      reason: "Family event — pending approval",
    });
    console.log("[seed-hr] pending leave seeded");
  } else {
    console.log(`[seed-hr] pending leave already present: ${pendingCount}`);
  }

  const payRes = await api("GET", `/v1/hr/payroll?branchCode=${encodeURIComponent(BRANCH)}`, token);
  const runList = Array.isArray(payRes.runs) ? payRes.runs : [];
  if (runList.length === 0) {
    const run = await api("POST", "/v1/hr/payroll/run", token, {
      branchCode: BRANCH,
      periodStart: monthStartIso(),
      periodEnd: today,
      employees: employees.map((e) => ({ employeeId: e.id })),
      clientRequestId: `hr-demo-live-${BRANCH}-${today}`.slice(0, 80),
    });
    console.log(`[seed-hr] payroll run created: ${run.payrollRef || run.id}`);
  } else {
    console.log(`[seed-hr] payroll already present: ${runList.length}`);
  }

  const dash = await api("GET", `/v1/hr/dashboard?branchCode=${encodeURIComponent(BRANCH)}`, token);
  console.log("[seed-hr] dashboard", {
    activeEmployees: dash.activeEmployees,
    presentToday: dash.presentToday,
    lateToday: dash.lateToday,
    absentToday: dash.absentToday,
    pendingLeave: dash.pendingLeave,
    attendanceRows: (dash.todaysAttendance || []).length,
    latestPayroll: dash.latestPayroll?.payrollRef ?? null,
  });
  console.log("[seed-hr] done");
}

main().catch((err) => {
  console.error("[seed-hr] FAILED", err.message || err);
  process.exit(1);
});
