import * as bcrypt from "bcryptjs";
import {
  assertGuestWithinGeofence,
  haversineMeters,
  hashGuestOrderPin,
  localDateYmd,
  resolveGuestPosCharges,
  verifyGuestOrderPin,
} from "./guest-security";

describe("guest-security", () => {
  it("accepts valid daily PIN and rejects wrong/expired/missing", async () => {
    const tz = "Asia/Karachi";
    const today = localDateYmd(tz);
    const yesterday = localDateYmd(tz, new Date(Date.now() - 36 * 3600_000));
    const pinHash = await hashGuestOrderPin("482917");
    expect(pinHash.startsWith("$2")).toBe(true);
    expect(pinHash).not.toBe("482917");

    await expect(
      verifyGuestOrderPin({ pin: "0000", pinHash, pinDate: today, branchTimezone: tz }),
    ).rejects.toThrow(/Incorrect staff PIN/i);

    await expect(
      verifyGuestOrderPin({ pin: "482917", pinHash, pinDate: yesterday, branchTimezone: tz }),
    ).rejects.toThrow(/expired/i);

    await expect(
      verifyGuestOrderPin({ pin: "", pinHash, pinDate: today, branchTimezone: tz }),
    ).rejects.toThrow(/required/i);

    await expect(
      verifyGuestOrderPin({ pin: "482917", pinHash, pinDate: today, branchTimezone: tz }),
    ).resolves.toBeUndefined();
  });

  it("computes haversine distance for nearby points", () => {
    // ~111m north of equator at lon 0
    const m = haversineMeters(0, 0, 0.001, 0);
    expect(m).toBeGreaterThan(100);
    expect(m).toBeLessThan(120);
  });

  it("rejects outside geofence and allows inside", () => {
    expect(() =>
      assertGuestWithinGeofence({
        radiusM: 100,
        branchLat: 31.52,
        branchLng: 74.35,
        clientLat: 31.52,
        clientLng: 74.35,
      }),
    ).not.toThrow();

    expect(() =>
      assertGuestWithinGeofence({
        radiusM: 100,
        branchLat: 31.52,
        branchLng: 74.35,
        clientLat: 31.53,
        clientLng: 74.36,
      }),
    ).toThrow(/within 100m/i);
  });

  it("skips geo when radius 0 or branch coords missing", () => {
    expect(() =>
      assertGuestWithinGeofence({
        radiusM: 0,
        branchLat: 31.52,
        branchLng: 74.35,
      }),
    ).not.toThrow();
    expect(() =>
      assertGuestWithinGeofence({
        radiusM: 100,
        branchLat: null,
        branchLng: null,
      }),
    ).not.toThrow();
  });

  it("formats local date in Asia/Karachi", () => {
    const ymd = localDateYmd("Asia/Karachi", new Date("2026-03-10T12:00:00Z"));
    expect(ymd).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("applies POS dine-in service/tax defaults", () => {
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
    expect(dine).toEqual({ servicePct: 10, taxPct: 16 });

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
    expect(take).toEqual({ servicePct: 0, taxPct: 0 });
  });
});
