/**
 * Smoke test for guest QR security helpers (haversine + POS charges).
 * Run: node api/scripts/test-guest-security.mjs
 */
function haversineMeters(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function resolveGuestPosCharges(raw, fallback, orderMode) {
  let charges = {
    servicePct: fallback.serviceTaxPct,
    taxPct: fallback.salesTaxPct,
    taxEnabled: true,
    serviceOnDineIn: true,
    serviceOnTakeaway: false,
    taxOnDineIn: true,
    taxOnTakeaway: false,
  };
  if (raw) {
    const parsed = JSON.parse(raw);
    charges = { ...charges, ...parsed };
  }
  const applyService =
    orderMode === "takeaway"
      ? Boolean(charges.serviceOnTakeaway)
      : charges.serviceOnDineIn !== false;
  const applyTax =
    charges.taxEnabled === false
      ? false
      : orderMode === "takeaway"
        ? Boolean(charges.taxOnTakeaway)
        : charges.taxOnDineIn !== false;
  return {
    servicePct: applyService ? Math.max(0, Math.floor(charges.servicePct)) : 0,
    taxPct: applyTax ? Math.max(0, Math.floor(charges.taxPct)) : 0,
  };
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

const near = haversineMeters(0, 0, 0.001, 0);
assert(near > 100 && near < 120, `haversine ~111m got ${near.toFixed(1)}`);

const dine = resolveGuestPosCharges(
  JSON.stringify({
    servicePct: 10,
    taxPct: 16,
    taxEnabled: true,
    serviceOnDineIn: true,
    serviceOnTakeaway: false,
    taxOnDineIn: true,
    taxOnTakeaway: false,
  }),
  { serviceTaxPct: 10, salesTaxPct: 15 },
  "dine-in",
);
assert(dine.servicePct === 10 && dine.taxPct === 16, "dine-in POS charges");

const take = resolveGuestPosCharges(
  JSON.stringify({
    servicePct: 10,
    taxPct: 16,
    taxEnabled: true,
    serviceOnDineIn: true,
    serviceOnTakeaway: false,
    taxOnDineIn: true,
    taxOnTakeaway: false,
  }),
  { serviceTaxPct: 10, salesTaxPct: 15 },
  "takeaway",
);
assert(take.servicePct === 0 && take.taxPct === 0, "takeaway POS charges off");

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nAll guest-security smoke tests passed");
