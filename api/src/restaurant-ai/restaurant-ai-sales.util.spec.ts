import { describe, expect, it } from "vitest";
import {
  addDaysKey,
  orderChannel,
  revenueGrowthPct,
  summarizeBills,
} from "./restaurant-ai-sales.util";

describe("restaurant-ai-sales.util", () => {
  it("classifies order channels from table labels", () => {
    expect(orderChannel("T1")).toBe("dine_in");
    expect(orderChannel("Delivery - Ali")).toBe("delivery");
    expect(orderChannel("Takeaway 3")).toBe("takeaway");
  });

  it("summarizes completed bill totals without inventing figures", () => {
    const summary = summarizeBills([
      { total: 1000, discount: 50, tableLabel: "T1" },
      { total: 500, discount: 0, tableLabel: "Delivery 1" },
    ]);
    expect(summary.revenuePkr).toBe(1500);
    expect(summary.orderCount).toBe(2);
    expect(summary.averageOrderValuePkr).toBe(750);
    expect(summary.byChannel.dine_in).toBe(1000);
    expect(summary.byChannel.delivery).toBe(500);
  });

  it("computes period growth and date shifts", () => {
    expect(revenueGrowthPct(118, 100)).toBe(18);
    expect(revenueGrowthPct(0, 0)).toBe(0);
    expect(addDaysKey("2026-12-11", -1)).toBe("2026-12-10");
  });
});
