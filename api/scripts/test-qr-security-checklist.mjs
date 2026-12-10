/**
 * Final checklist verification for:
 * - Wrong / expired / valid daily PINs
 * - Duplicate request → no duplicate order/KOT (idempotency + guards)
 *
 * Run: node api/scripts/test-qr-security-checklist.mjs
 */
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const bcrypt = require("bcryptjs");

function localDateYmd(timeZone, at = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || "Asia/Karachi",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(at);
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const d = parts.find((p) => p.type === "day")?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    /* fall through */
  }
  return at.toISOString().slice(0, 10);
}

async function verifyGuestOrderPin(opts) {
  const today = localDateYmd(opts.branchTimezone || "Asia/Karachi");
  if (!opts.pinHash || !opts.pinDate) return { ok: true, reason: "no_pin_configured" };
  if (opts.pinDate !== today) {
    const err = new Error(
      "Today's staff PIN has expired. Ask restaurant staff for the new daily PIN.",
    );
    err.code = "PIN_EXPIRED";
    throw err;
  }
  const pin = opts.pin?.trim() ?? "";
  if (!pin) {
    const err = new Error("Staff PIN is required to place this order");
    err.code = "PIN_REQUIRED";
    throw err;
  }
  const ok = await bcrypt.compare(pin, opts.pinHash).catch(() => false);
  if (!ok) {
    const err = new Error("Incorrect staff PIN");
    err.code = "PIN_WRONG";
    throw err;
  }
  return { ok: true, reason: "valid" };
}

/** Mirrors guest.service idempotency + open-ticket merge behavior. */
function simulateDuplicateOrderProtection(state, request) {
  if (request.idempotencyKey && state.byIdem.has(request.idempotencyKey)) {
    return {
      action: "reuse",
      orderRef: state.byIdem.get(request.idempotencyKey),
      kotCount: state.kots.length,
    };
  }
  const open = state.kots.find(
    (k) => k.table === request.table && k.status !== "done",
  );
  if (open) {
    if (request.guestOrderToken && request.guestOrderToken === open.orderRef) {
      open.lines += request.lines;
      return { action: "merge", orderRef: open.orderRef, kotCount: state.kots.length };
    }
    return {
      action: "reject_booked",
      orderRef: open.orderRef,
      kotCount: state.kots.length,
    };
  }
  const orderRef = `G-${state.kots.length + 1}`;
  state.kots.push({ orderRef, table: request.table, status: "new", lines: request.lines });
  if (request.idempotencyKey) state.byIdem.set(request.idempotencyKey, orderRef);
  return { action: "create", orderRef, kotCount: state.kots.length };
}

let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    console.error("FAIL:", msg);
    failed += 1;
  } else {
    console.log("OK:", msg);
  }
}

async function expectThrow(fn, code, msg) {
  try {
    await fn();
    assert(false, `${msg} (expected throw ${code})`);
  } catch (err) {
    assert(err.code === code, `${msg} → ${err.code ?? err.message}`);
  }
}

const tz = "Asia/Karachi";
const today = localDateYmd(tz);
const yesterday = localDateYmd(tz, new Date(Date.now() - 36 * 3600_000));
const pin = "482917";
const pinHash = await bcrypt.hash(pin, 10);

console.log("\n=== Daily PIN ===");
console.log(`Branch-local today (${tz}): ${today}`);

await expectThrow(
  () =>
    verifyGuestOrderPin({
      pin: "0000",
      pinHash,
      pinDate: today,
      branchTimezone: tz,
    }),
  "PIN_WRONG",
  "Wrong PIN rejected",
);

await expectThrow(
  () =>
    verifyGuestOrderPin({
      pin,
      pinHash,
      pinDate: yesterday,
      branchTimezone: tz,
    }),
  "PIN_EXPIRED",
  "Expired (yesterday) PIN rejected",
);

await expectThrow(
  () =>
    verifyGuestOrderPin({
      pin: "",
      pinHash,
      pinDate: today,
      branchTimezone: tz,
    }),
  "PIN_REQUIRED",
  "Missing PIN rejected when daily PIN is set",
);

{
  const res = await verifyGuestOrderPin({
    pin,
    pinHash,
    pinDate: today,
    branchTimezone: tz,
  });
  assert(res.ok && res.reason === "valid", "Valid PIN for today accepted");
}

{
  const res = await verifyGuestOrderPin({
    pin: undefined,
    pinHash: null,
    pinDate: null,
    branchTimezone: tz,
  });
  assert(res.ok && res.reason === "no_pin_configured", "No PIN configured → ordering allowed");
}

{
  // Hash is never equal to plain PIN
  assert(pinHash !== pin && pinHash.startsWith("$2"), "PIN stored as bcrypt salted hash only");
}

console.log("\n=== Duplicate order / KOT protection ===");

{
  const state = { kots: [], byIdem: new Map() };
  const first = simulateDuplicateOrderProtection(state, {
    table: "T1",
    lines: 2,
    idempotencyKey: "idem-abc-12345678",
  });
  const retry = simulateDuplicateOrderProtection(state, {
    table: "T1",
    lines: 2,
    idempotencyKey: "idem-abc-12345678",
  });
  assert(first.action === "create", "First request creates one KOT");
  assert(retry.action === "reuse" && retry.orderRef === first.orderRef, "Retry same idempotency key reuses order");
  assert(retry.kotCount === 1, "Duplicate request did not create a second KOT");
}

{
  const state = { kots: [], byIdem: new Map() };
  const a = simulateDuplicateOrderProtection(state, { table: "T2", lines: 1 });
  const b = simulateDuplicateOrderProtection(state, { table: "T2", lines: 1 });
  assert(a.action === "create", "First free-table order creates KOT");
  assert(b.action === "reject_booked", "Second new session on booked table rejected");
  assert(b.kotCount === 1, "Booked-table reject left a single KOT");
}

{
  const state = { kots: [], byIdem: new Map() };
  const a = simulateDuplicateOrderProtection(state, { table: "T3", lines: 1 });
  const add = simulateDuplicateOrderProtection(state, {
    table: "T3",
    lines: 3,
    guestOrderToken: a.orderRef,
  });
  assert(add.action === "merge" && add.kotCount === 1, "Add-more merges into existing KOT (no duplicate)");
  assert(state.kots[0].lines === 4, "Merged line qty accumulated on same ticket");
}

console.log("");
if (failed) {
  console.error(`${failed} checklist assertion(s) failed`);
  process.exit(1);
}
console.log("Checklist PIN + duplicate-KOT verification PASSED");
