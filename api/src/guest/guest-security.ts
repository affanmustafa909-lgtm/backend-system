import { BadRequestException } from "@nestjs/common";
import * as bcrypt from "bcryptjs";

/** Haversine distance in meters between two WGS84 points. */
export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Local calendar date YYYY-MM-DD for an IANA timezone. */
export function localDateYmd(timeZone: string, at = new Date()): string {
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

export async function hashGuestOrderPin(pin: string): Promise<string> {
  const trimmed = pin.trim();
  if (!/^\d{4,8}$/.test(trimmed)) {
    throw new BadRequestException("PIN must be 4–8 digits");
  }
  return bcrypt.hash(trimmed, 10);
}

export async function verifyGuestOrderPin(opts: {
  pin?: string | null;
  pinHash: string | null | undefined;
  pinDate: string | null | undefined;
  branchTimezone: string;
}): Promise<void> {
  const today = localDateYmd(opts.branchTimezone || "Asia/Karachi");
  if (!opts.pinHash || !opts.pinDate) {
    // Staff have not set a daily PIN — allow ordering.
    return;
  }
  if (opts.pinDate !== today) {
    throw new BadRequestException(
      "Today's staff PIN has expired. Ask restaurant staff for the new daily PIN.",
    );
  }
  const pin = opts.pin?.trim() ?? "";
  if (!pin) {
    throw new BadRequestException("Staff PIN is required to place this order");
  }
  const ok = await bcrypt.compare(pin, opts.pinHash).catch(() => false);
  if (!ok) {
    throw new BadRequestException("Incorrect staff PIN");
  }
}

export function assertGuestWithinGeofence(opts: {
  radiusM: number;
  branchLat: number | null;
  branchLng: number | null;
  clientLat?: number | null;
  clientLng?: number | null;
}): void {
  if (!opts.radiusM || opts.radiusM <= 0) return;
  if (opts.branchLat == null || opts.branchLng == null) return;
  if (opts.clientLat == null || opts.clientLng == null) {
    throw new BadRequestException(
      "Location is required. Enable GPS and stay near the restaurant to order.",
    );
  }
  const meters = haversineMeters(
    opts.branchLat,
    opts.branchLng,
    opts.clientLat,
    opts.clientLng,
  );
  if (meters > opts.radiusM) {
    throw new BadRequestException(
      `You must be within ${opts.radiusM}m of the restaurant to order (≈${Math.round(meters)}m away).`,
    );
  }
}

/** Simple in-process rate limiter for public guest APIs. */
const buckets = new Map<string, { count: number; resetAt: number }>();

export function assertPublicRateLimit(key: string, limit = 30, windowMs = 60_000): void {
  const now = Date.now();
  const hit = buckets.get(key);
  if (!hit || hit.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  hit.count += 1;
  if (hit.count > limit) {
    throw new BadRequestException("Too many requests. Please wait a moment and try again.");
  }
}

export type PosChargesLike = {
  servicePct: number;
  taxPct: number;
  taxEnabled?: boolean;
  serviceOnDineIn?: boolean;
  serviceOnTakeaway?: boolean;
  taxOnDineIn?: boolean;
  taxOnTakeaway?: boolean;
};

export function resolveGuestPosCharges(
  raw: string | null | undefined,
  fallback: { serviceTaxPct: number; salesTaxPct: number },
  orderMode: "dine-in" | "takeaway",
): { servicePct: number; taxPct: number } {
  let charges: PosChargesLike = {
    servicePct: fallback.serviceTaxPct,
    taxPct: fallback.salesTaxPct,
    taxEnabled: true,
    serviceOnDineIn: true,
    serviceOnTakeaway: false,
    taxOnDineIn: true,
    taxOnTakeaway: false,
  };
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<PosChargesLike>;
      if (parsed && typeof parsed.servicePct === "number") {
        charges = {
          servicePct: Number(parsed.servicePct) || 0,
          taxPct: Number(parsed.taxPct) || fallback.salesTaxPct,
          taxEnabled: parsed.taxEnabled ?? true,
          serviceOnDineIn: parsed.serviceOnDineIn ?? true,
          serviceOnTakeaway: parsed.serviceOnTakeaway ?? false,
          taxOnDineIn: parsed.taxOnDineIn ?? true,
          taxOnTakeaway: parsed.taxOnTakeaway ?? false,
        };
      }
    } catch {
      /* use fallback */
    }
  }
  // takeaway defaults false; dine-in defaults true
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
