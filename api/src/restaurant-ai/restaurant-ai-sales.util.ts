/** Pure helpers for restaurant AI sales aggregations (unit-tested). */

export function orderChannel(tableLabel: string): "dine_in" | "takeaway" | "delivery" {
  const t = tableLabel.toLowerCase();
  if (t.includes("delivery")) return "delivery";
  if (t.includes("takeaway") || t.includes("take-away") || t.includes("take away") || t.includes("parcel")) {
    return "takeaway";
  }
  return "dine_in";
}

export function addDaysKey(key: string, days: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function summarizeBills(
  bills: Array<{ total: number; discount: number; tableLabel: string }>,
): {
  revenuePkr: number;
  orderCount: number;
  averageOrderValuePkr: number;
  discountPkr: number;
  byChannel: { dine_in: number; takeaway: number; delivery: number };
} {
  const revenue = bills.reduce((s, b) => s + (b.total || 0), 0);
  const discounts = bills.reduce((s, b) => s + (b.discount || 0), 0);
  const orderCount = bills.length;
  const aov = orderCount > 0 ? revenue / orderCount : 0;
  const byChannel = { dine_in: 0, takeaway: 0, delivery: 0 };
  for (const b of bills) {
    byChannel[orderChannel(b.tableLabel)] += b.total || 0;
  }
  return {
    revenuePkr: Math.round(revenue),
    orderCount,
    averageOrderValuePkr: Math.round(aov),
    discountPkr: Math.round(discounts),
    byChannel: {
      dine_in: Math.round(byChannel.dine_in),
      takeaway: Math.round(byChannel.takeaway),
      delivery: Math.round(byChannel.delivery),
    },
  };
}

export function revenueGrowthPct(current: number, previous: number): number {
  if (previous === 0) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}
