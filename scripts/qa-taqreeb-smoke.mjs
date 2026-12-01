/**
 * Live smoke against hosted API: login → dashboard → halls → bookings.
 *   node scripts/qa-taqreeb-smoke.mjs
 */
const API = (process.env.API_BASE_URL || "https://backend-system-production-28a3.up.railway.app").replace(/\/$/, "");
const EMAIL = (process.env.TAQREEB_ADMIN_EMAIL || "admin.taqreeb@hall.demo").toLowerCase();
const PASSWORD = process.env.SEED_USER_PASSWORD || "Owner@12345";

async function main() {
  console.log("API", API);
  const loginRes = await fetch(`${API}/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  const login = await loginRes.json().catch(() => ({}));
  if (!loginRes.ok) {
    console.error("Login failed", loginRes.status, login);
    process.exit(1);
  }
  const token = login.accessToken || login.token || login.access_token;
  if (!token) {
    console.error("No token in login response", Object.keys(login));
    process.exit(1);
  }
  console.log("Login OK", EMAIL, "systemType=", login.organization?.systemType || login.systemType);

  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  for (const path of [
    "/v1/taqreeb/dashboard",
    "/v1/taqreeb/halls",
    "/v1/taqreeb/bookings",
    "/v1/taqreeb/customers",
    "/v1/taqreeb/reports/profit",
    "/v1/taqreeb/reports/cashflow",
  ]) {
    const res = await fetch(`${API}${path}`, { headers });
    const body = await res.json().catch(() => null);
    console.log(res.status, path, Array.isArray(body) ? `items=${body.length}` : typeof body);
    if (!res.ok) {
      console.error(body);
      process.exit(1);
    }
  }

  const ai = await fetch(`${API}/v1/taqreeb/ai/query`, {
    method: "POST",
    headers,
    body: JSON.stringify({ question: "Show hall overview" }),
  });
  const aiJson = await ai.json().catch(() => ({}));
  console.log(ai.status, "ai/query intent=", aiJson.intent);
  if (!ai.ok) process.exit(1);

  console.log("\nTaqreeb smoke PASS");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
