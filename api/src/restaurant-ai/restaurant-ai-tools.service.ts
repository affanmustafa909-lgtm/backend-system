import { Injectable } from "@nestjs/common";
import { AccountingService } from "../accounting/accounting.service";
import { BillingService } from "../billing/billing.service";
import { InventoryService } from "../inventory/inventory.service";
import { KitchenService } from "../kitchen/kitchen.service";
import { ReportsService } from "../reports/reports.service";
import type { OpenAiToolDefinition } from "./openai-chat.client";
import {
  addDaysKey,
  revenueGrowthPct,
  summarizeBills as summarizeBillTotals,
} from "./restaurant-ai-sales.util";

export type ToolContext = {
  organizationId: string;
  branchCode: string;
  permissions: string[];
  from?: string;
  to?: string;
};

export type ToolResult = {
  facts: Record<string, unknown>;
  coverage: string;
  limitations: string[];
};

function hasPerm(permissions: string[], ...needed: string[]): boolean {
  if (permissions.includes("*")) return true;
  return needed.some((p) => permissions.includes(p));
}

function pktDateKey(d: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

type BillLike = {
  status: string;
  total: number;
  discount: number;
  createdAt: string;
  tableLabel: string;
  lines: Array<{ label: string; qty: number; unitPrice: number }>;
  notes?: string | null;
};

@Injectable()
export class RestaurantAiToolsService {
  constructor(
    private readonly billing: BillingService,
    private readonly reports: ReportsService,
    private readonly inventory: InventoryService,
    private readonly accounting: AccountingService,
    private readonly kitchen: KitchenService,
  ) {}

  toolDefinitionsFor(permissions: string[]): OpenAiToolDefinition[] {
    const all = this.allToolDefinitions();
    return all.filter((t) => this.canUseTool(t.function.name, permissions));
  }

  listToolNames(permissions: string[]): string[] {
    return this.toolDefinitionsFor(permissions).map((t) => t.function.name);
  }

  async execute(
    name: string,
    rawArgs: Record<string, unknown>,
    ctx: ToolContext,
  ): Promise<ToolResult> {
    if (!this.canUseTool(name, ctx.permissions)) {
      return {
        facts: {},
        coverage: "denied",
        limitations: [`Tool "${name}" is not available for this user's permissions.`],
      };
    }

    const from = typeof rawArgs.from === "string" ? rawArgs.from : ctx.from;
    const to = typeof rawArgs.to === "string" ? rawArgs.to : ctx.to;
    const scoped = { ...ctx, from, to };

    switch (name) {
      case "sales_summary":
        return this.salesSummary(scoped);
      case "sales_comparison":
        return this.salesComparison(scoped);
      case "product_performance":
        return this.productPerformance(scoped);
      case "profit_overview":
        return this.profitOverview(scoped);
      case "inventory_status":
        return this.inventoryStatus(scoped);
      case "kitchen_performance":
        return this.kitchenPerformance(scoped);
      case "sales_forecast":
        return this.salesForecast(scoped);
      case "customer_accounts":
        return this.customerAccounts(scoped);
      default:
        return {
          facts: {},
          coverage: "unknown",
          limitations: [`Unknown tool: ${name}`],
        };
    }
  }

  private canUseTool(name: string, permissions: string[]): boolean {
    if (name === "profit_overview" || name === "customer_accounts") {
      return hasPerm(permissions, "pops.accounting.manage", "pops.users.manage", "pops.ai.assistant");
    }
    if (name === "inventory_status") {
      return hasPerm(permissions, "pops.inventory.manage", "pops.users.manage", "pops.ai.assistant", "pops.read");
    }
    return hasPerm(permissions, "pops.ai.assistant", "pops.users.manage", "pops.read");
  }

  private allToolDefinitions(): OpenAiToolDefinition[] {
    const rangeParams = {
      type: "object",
      properties: {
        from: { type: "string", description: "Start date YYYY-MM-DD (PKT)" },
        to: { type: "string", description: "End date YYYY-MM-DD (PKT)" },
      },
      additionalProperties: false,
    };
    return [
      {
        type: "function",
        function: {
          name: "sales_summary",
          description: "Sales totals, order count, AOV, channel mix for a date range from completed bills.",
          parameters: rangeParams,
        },
      },
      {
        type: "function",
        function: {
          name: "sales_comparison",
          description:
            "Compare current period sales vs previous equal-length period (revenue, orders, AOV, growth %). Use for week/month compare questions and put results in a markdown overview table.",
          parameters: rangeParams,
        },
      },
      {
        type: "function",
        function: {
          name: "product_performance",
          description: "Top and slow-moving products by revenue and quantity from completed bills.",
          parameters: rangeParams,
        },
      },
      {
        type: "function",
        function: {
          name: "profit_overview",
          description:
            "Accounting dashboard / inventory accounting / P&L snapshot. Does not invent food-cost % without COGS data.",
          parameters: rangeParams,
        },
      },
      {
        type: "function",
        function: {
          name: "inventory_status",
          description:
            "Low stock, out of stock, waste today cost, purchase cost this month. Does NOT use todaysConsumption (hardcoded zero in ERP).",
          parameters: { type: "object", properties: {}, additionalProperties: false },
        },
      },
      {
        type: "function",
        function: {
          name: "kitchen_performance",
          description: "Kitchen ticket prep times (avg/max mins) and delayed ticket counts from live KOT data.",
          parameters: { type: "object", properties: {}, additionalProperties: false },
        },
      },
      {
        type: "function",
        function: {
          name: "sales_forecast",
          description:
            "Lightweight forecast from trailing completed-bill averages. Not a guarantee; returns confidence and method.",
          parameters: { type: "object", properties: {}, additionalProperties: false },
        },
      },
      {
        type: "function",
        function: {
          name: "customer_accounts",
          description:
            "Accounts-receivable style customer invoice counts only. CRM loyalty/campaigns are fixture-only and excluded.",
          parameters: { type: "object", properties: {}, additionalProperties: false },
        },
      },
    ];
  }

  private async loadCompletedBills(ctx: ToolContext): Promise<BillLike[]> {
    const { orders } = await this.billing.listOrders(ctx.organizationId, ctx.branchCode);
    return (orders as BillLike[]).filter((o) => o.status === "completed");
  }

  private filterByRange(bills: BillLike[], from?: string, to?: string): BillLike[] {
    const today = pktDateKey();
    const start = from?.trim() || today;
    const end = to?.trim() || today;
    return bills.filter((b) => {
      const key = b.createdAt.slice(0, 10);
      return key >= start && key <= end;
    });
  }

  private summarizeBills(bills: BillLike[]) {
    const base = summarizeBillTotals(bills);
    const hourBuckets = new Map<number, number>();
    for (const b of bills) {
      const hour = Number(
        new Intl.DateTimeFormat("en-GB", {
          timeZone: "Asia/Karachi",
          hour: "2-digit",
          hour12: false,
        }).format(new Date(b.createdAt)),
      );
      hourBuckets.set(hour, (hourBuckets.get(hour) ?? 0) + (b.total || 0));
    }
    const peakHours = [...hourBuckets.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([hour, amount]) => ({ hour, revenuePkr: Math.round(amount) }));

    return { ...base, peakHours };
  }

  private async salesSummary(ctx: ToolContext): Promise<ToolResult> {
    const today = pktDateKey();
    const from = ctx.from || today;
    const to = ctx.to || today;
    const bills = this.filterByRange(await this.loadCompletedBills(ctx), from, to);
    const summary = this.summarizeBills(bills);
    return {
      facts: { from, to, currency: "PKR", ...summary },
      coverage: "completed_bills",
      limitations:
        bills.length === 0
          ? ["No completed bills in this range."]
          : ["Figures from completed POS bills only (void/held excluded)."],
    };
  }

  private async salesComparison(ctx: ToolContext): Promise<ToolResult> {
    const today = pktDateKey();
    const to = ctx.to || today;
    const from = ctx.from || addDaysKey(to, -6);
    const start = new Date(`${from}T00:00:00+05:00`);
    const end = new Date(`${to}T00:00:00+05:00`);
    const days = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000) + 1);
    const prevTo = addDaysKey(from, -1);
    const prevFrom = addDaysKey(prevTo, -(days - 1));

    const all = await this.loadCompletedBills(ctx);
    const current = this.summarizeBills(this.filterByRange(all, from, to));
    const previous = this.summarizeBills(this.filterByRange(all, prevFrom, prevTo));
    const growthPct = revenueGrowthPct(current.revenuePkr, previous.revenuePkr);

    return {
      facts: {
        currency: "PKR",
        current: { from, to, ...current },
        previous: { from: prevFrom, to: prevTo, ...previous },
        revenueGrowthPct: growthPct,
      },
      coverage: "completed_bills_period_compare",
      limitations: ["Comparison uses equal-length prior window ending the day before the current from-date."],
    };
  }

  private async productPerformance(ctx: ToolContext): Promise<ToolResult> {
    const today = pktDateKey();
    const from = ctx.from || addDaysKey(today, -6);
    const to = ctx.to || today;
    const bills = this.filterByRange(await this.loadCompletedBills(ctx), from, to);
    const map = new Map<string, { label: string; qty: number; revenuePkr: number }>();
    for (const b of bills) {
      for (const line of b.lines ?? []) {
        const key = line.label || "Unknown";
        const row = map.get(key) ?? { label: key, qty: 0, revenuePkr: 0 };
        row.qty += line.qty || 0;
        row.revenuePkr += (line.unitPrice || 0) * (line.qty || 0);
        map.set(key, row);
      }
    }
    const items = [...map.values()].sort((a, b) => b.revenuePkr - a.revenuePkr);
    const top = items.slice(0, 10).map((i) => ({ ...i, revenuePkr: Math.round(i.revenuePkr) }));
    const slow = [...items].sort((a, b) => a.qty - b.qty).slice(0, 5);
    const totalRevenue = items.reduce((s, i) => s + i.revenuePkr, 0);
    const top5Share =
      totalRevenue > 0
        ? Math.round((items.slice(0, 5).reduce((s, i) => s + i.revenuePkr, 0) / totalRevenue) * 1000) / 10
        : 0;

    return {
      facts: { from, to, topProducts: top, slowProducts: slow, top5RevenueSharePct: top5Share },
      coverage: "bill_line_items",
      limitations: items.length === 0 ? ["No product lines in range."] : [],
    };
  }

  private async profitOverview(ctx: ToolContext): Promise<ToolResult> {
    const limitations: string[] = [];
    try {
      const [dash, invAcc, plRaw] = await Promise.all([
        this.accounting.getDashboard(ctx.organizationId, ctx.branchCode),
        this.accounting.getInventoryAccounting(ctx.organizationId, ctx.branchCode),
        this.reports.getReport(ctx.organizationId, ctx.branchCode, "profit-loss", {
          from: ctx.from,
          to: ctx.to,
        }),
      ]);
      const pl = plRaw as { title?: string; rows?: unknown[] };

      if (!invAcc?.cogsMonth && !invAcc?.cogsToday) {
        limitations.push(
          "COGS may be incomplete when recipes are missing — do not invent food-cost percentage.",
        );
      }
      limitations.push("Labour cost from estimated HR payroll is not included as verified profit input.");

      return {
        facts: {
          accountingDashboard: {
            todaySales: dash.todaySales,
            weeklySales: dash.weeklySales,
            monthlyRevenue: dash.monthlyRevenue,
            totalExpenses: dash.totalExpenses,
            profitLoss: dash.profitLoss,
            cashInHand: dash.cashInHand,
            bankBalance: dash.bankBalance,
          },
          inventoryAccounting: {
            stockValuation: invAcc.stockValuation,
            cogsToday: invAcc.cogsToday,
            cogsMonth: invAcc.cogsMonth,
            purchaseCostMonth: invAcc.purchaseCostMonth,
            wasteCostMonth: invAcc.wasteCostMonth,
          },
          profitLossReport: {
            title: pl.title ?? "Profit & Loss",
            rowCount: Array.isArray(pl.rows) ? pl.rows.length : 0,
            rowsSample: Array.isArray(pl.rows) ? pl.rows.slice(0, 12) : [],
          },
        },
        coverage: "accounting_and_inventory_accounting",
        limitations,
      };
    } catch (err) {
      return {
        facts: {},
        coverage: "accounting_error",
        limitations: [
          err instanceof Error ? err.message : "Accounting data unavailable",
          "Cannot compute verified profit without accounting records.",
        ],
      };
    }
  }

  private async inventoryStatus(ctx: ToolContext): Promise<ToolResult> {
    const dash = await this.inventory.getDashboard(ctx.organizationId, ctx.branchCode);
    const wasteReport = await this.inventory.getReport(ctx.organizationId, ctx.branchCode, "waste", {});
    const lowStockReport = await this.inventory.getReport(ctx.organizationId, ctx.branchCode, "low-stock", {});

    return {
      facts: {
        totalIngredients: dash.totalIngredients,
        inventoryValuePkr: dash.inventoryValue,
        lowStockItems: dash.lowStockItems,
        outOfStockItems: dash.outOfStockItems,
        expiringItems: dash.expiringItems,
        wasteTodayCostPkr: dash.wasteToday,
        purchaseCostThisMonthPkr: dash.purchaseCostThisMonth,
        alerts: dash.alerts?.slice(0, 15) ?? [],
        lowStockSample: Array.isArray(lowStockReport.data) ? lowStockReport.data.slice(0, 10) : [],
        wasteSample: Array.isArray(wasteReport.data) ? wasteReport.data.slice(0, 10) : [],
      },
      coverage: "inventory_dashboard",
      limitations: [
        "todaysConsumption is hardcoded to 0 in the ERP inventory dashboard and is intentionally omitted.",
        "Do not present demo-seeded stock as customer-verified without noting it may include seed data on empty branches.",
      ],
    };
  }

  private async kitchenPerformance(ctx: ToolContext): Promise<ToolResult> {
    const { tickets } = await this.kitchen.listTickets(ctx.organizationId, ctx.branchCode, "all");
    const withMins = (tickets as Array<{ mins?: number; status?: string; createdAt?: string }>).filter(
      (t) => typeof t.mins === "number",
    );
    const mins = withMins.map((t) => t.mins as number);
    const avg = mins.length ? mins.reduce((a, b) => a + b, 0) / mins.length : 0;
    const max = mins.length ? Math.max(...mins) : 0;
    const delayed = withMins.filter((t) => (t.mins ?? 0) >= 20).length;
    const active = (tickets as Array<{ status?: string }>).filter(
      (t) => t.status && t.status !== "done" && t.status !== "canceled",
    ).length;

    return {
      facts: {
        ticketCount: tickets.length,
        activeTickets: active,
        avgPrepMins: Math.round(avg * 10) / 10,
        maxPrepMins: max,
        delayedTicketsOver20Mins: delayed,
      },
      coverage: "kitchen_tickets",
      limitations: [
        "Prep minutes are derived from ticket startedAt/createdAt elapsed time — not a formal station SLA log.",
        "No printer success audit table; do not invent print-failure rates.",
      ],
    };
  }

  private async salesForecast(ctx: ToolContext): Promise<ToolResult> {
    const all = await this.loadCompletedBills(ctx);
    const today = pktDateKey();
    const trailingDays = 14;
    const daily = new Map<string, number>();
    for (let i = 1; i <= trailingDays; i++) {
      daily.set(addDaysKey(today, -i), 0);
    }
    for (const b of all) {
      const key = b.createdAt.slice(0, 10);
      if (daily.has(key)) daily.set(key, (daily.get(key) ?? 0) + (b.total || 0));
    }
    const values = [...daily.values()];
    const avg = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
    const tomorrowWeekday = new Date(`${addDaysKey(today, 1)}T12:00:00+05:00`).getUTCDay();
    const sameWeekdayKeys = [...daily.keys()].filter(
      (k) => new Date(`${k}T12:00:00+05:00`).getUTCDay() === tomorrowWeekday,
    );
    const sameWeekdayAvg =
      sameWeekdayKeys.length > 0
        ? sameWeekdayKeys.reduce((s, k) => s + (daily.get(k) ?? 0), 0) / sameWeekdayKeys.length
        : avg;

    const confidence =
      values.filter((v) => v > 0).length >= 7 ? "medium" : values.some((v) => v > 0) ? "low" : "low";

    return {
      facts: {
        method: "trailing_average_and_same_weekday",
        currency: "PKR",
        trailingDays,
        trailingDailyAveragePkr: Math.round(avg),
        tomorrowExpectedSalesPkr: Math.round(sameWeekdayAvg),
        next7DaysExpectedSalesPkr: Math.round(sameWeekdayAvg * 7),
        confidence,
        disclaimer: "Forecast is an estimate from historical completed bills — not a guaranteed outcome.",
      },
      coverage: "historical_bill_averages",
      limitations: [
        "Not guaranteed. Seasonal effects need more history than this lightweight model uses.",
        values.every((v) => v === 0) ? "Insufficient sales history for a meaningful forecast." : "",
      ].filter(Boolean),
    };
  }

  private async customerAccounts(ctx: ToolContext): Promise<ToolResult> {
    try {
      const rows = await this.accounting.listCustomerInvoices(ctx.organizationId, ctx.branchCode);
      return {
        facts: {
          arInvoiceCount: rows.length,
          sample: rows.slice(0, 10).map((r) => ({
            customerName: r.customerName,
            balance: r.balance,
            status: r.status,
          })),
        },
        coverage: "accounting_customer_invoices",
        limitations: [
          "CRM loyalty, segments, campaigns, and complaint trends are fixture-only in the UI and are not available as verified data.",
          "Returning-customer analytics from POS walk-in names are not authoritative and are omitted.",
        ],
      };
    } catch (err) {
      return {
        facts: {},
        coverage: "customer_accounts_unavailable",
        limitations: [
          err instanceof Error ? err.message : "Customer AR unavailable",
          "CRM fixtures must not be presented as live customer intelligence.",
        ],
      };
    }
  }
}
