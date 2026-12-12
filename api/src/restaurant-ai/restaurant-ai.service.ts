import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  restaurantAiChatRequestSchema,
  restaurantAiCreateConversationSchema,
  type RestaurantAiChatRequest,
  type RestaurantAiCreateConversation,
  type RestaurantAiInsights,
  type RestaurantAiInsightCard,
} from "@platform/contracts";
import {
  popsAiConversations,
  popsAiMessages,
  popsBranches,
  type PlatformPgDb,
} from "@platform/database-pg";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { DRIZZLE } from "../drizzle/drizzle.tokens";
import type { AccessJwtPayload } from "../auth/jwt.types";
import { PlatformService } from "../platform/platform.service";
import { chatCompletions, type OpenAiChatMessage } from "./openai-chat.client";
import { RestaurantAiToolsService, type ToolResult } from "./restaurant-ai-tools.service";

const MAX_TOOL_ROUNDS = 2;
const HISTORY_LIMIT = 6;

function isMissingRelationError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /pops_ai_(conversations|messages)/i.test(msg) && /does not exist/i.test(msg);
}

function localeInstruction(locale: string): string {
  switch (locale) {
    case "ur":
      return "Reply in Urdu (nastaliq-friendly plain text). Keep numbers and currency labels as PKR digits.";
    case "ar":
      return "Reply in Arabic. Keep numbers and currency labels as PKR digits.";
    case "fr":
      return "Reply in French. Keep numbers and currency labels as PKR digits.";
    case "de":
      return "Reply in German. Keep numbers and currency labels as PKR digits.";
    default:
      return "Reply in English.";
  }
}

function pktToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function addDaysKey(key: string, days: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function hasPerm(permissions: string[], ...needed: string[]): boolean {
  if (permissions.includes("*")) return true;
  return needed.some((p) => permissions.includes(p));
}

@Injectable()
export class RestaurantAiService implements OnModuleInit {
  private readonly logger = new Logger(RestaurantAiService.name);
  private tablesReady: boolean | null = null;

  constructor(
    @Inject(DRIZZLE) private readonly db: PlatformPgDb,
    private readonly tools: RestaurantAiToolsService,
    private readonly platform: PlatformService,
  ) {}

  onModuleInit(): void {
    void this.ensureAiTables().catch((err) => {
      this.logger.warn(
        `AI tables ensure deferred: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }

  /** Create conversation tables if bootstrap timed out before restaurant-ai DDL. */
  private async ensureAiTables(): Promise<boolean> {
    if (this.tablesReady === true) return true;
    try {
      await this.db.execute(sql`
        CREATE TABLE IF NOT EXISTS pops_ai_conversations (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
          branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL,
          user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          title text NOT NULL DEFAULT 'New conversation',
          locale text NOT NULL DEFAULT 'en',
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          deleted_at timestamptz
        )
      `);
      await this.db.execute(sql`
        CREATE INDEX IF NOT EXISTS pops_ai_conversations_org_user_idx
          ON pops_ai_conversations (organization_id, user_id)
      `);
      await this.db.execute(sql`
        CREATE TABLE IF NOT EXISTS pops_ai_messages (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          conversation_id uuid NOT NULL REFERENCES pops_ai_conversations(id) ON DELETE CASCADE,
          organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
          role text NOT NULL,
          content text NOT NULL,
          tool_trace_json jsonb,
          created_at timestamptz NOT NULL DEFAULT now()
        )
      `);
      await this.db.execute(sql`
        CREATE INDEX IF NOT EXISTS pops_ai_messages_conversation_idx
          ON pops_ai_messages (conversation_id, created_at)
      `);
      await this.db.execute(sql`
        CREATE INDEX IF NOT EXISTS pops_ai_messages_org_idx
          ON pops_ai_messages (organization_id)
      `);
      this.tablesReady = true;
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/already exists/i.test(msg)) {
        this.tablesReady = true;
        return true;
      }
      this.tablesReady = false;
      this.logger.warn(`ensureAiTables failed: ${msg}`);
      return false;
    }
  }

  private async withAiTables<T>(fn: () => Promise<T>): Promise<T> {
    await this.ensureAiTables();
    try {
      return await fn();
    } catch (err) {
      if (isMissingRelationError(err)) {
        this.tablesReady = false;
        const ok = await this.ensureAiTables();
        if (ok) {
          try {
            return await fn();
          } catch (retryErr) {
            if (isMissingRelationError(retryErr)) {
              throw new ServiceUnavailableException(
                "AI conversation storage is still initializing. Please retry in a few seconds.",
              );
            }
            throw retryErr;
          }
        }
        throw new ServiceUnavailableException(
          "AI conversation storage is still initializing. Please retry in a few seconds.",
        );
      }
      throw err;
    }
  }

  async getStatus(user: AccessJwtPayload) {
    const cfg = await this.platform.resolveOpenAiConfig();
    return {
      openaiConfigured: cfg.configured && cfg.enabled,
      openaiEnabled: cfg.enabled,
      provider: cfg.provider,
      model: cfg.model,
      configSource: cfg.source,
      tools: this.tools.listToolNames(user.permissions ?? []),
      voice: {
        mode: "browser_web_speech" as const,
        languages: ["en-US", "ur-PK", "ar-SA", "fr-FR", "de-DE"],
      },
    };
  }

  async getInsights(
    user: AccessJwtPayload,
    branchCode: string,
    query: { from?: string; to?: string } = {},
  ): Promise<RestaurantAiInsights> {
    const organizationId = user.organizationId;
    await this.resolveBranch(organizationId, branchCode, user.branchScope);

    const to = query.to?.trim() || pktToday();
    const from = query.from?.trim() || addDaysKey(to, -6);
    const ctx = {
      organizationId,
      branchCode,
      permissions: user.permissions ?? [],
      from,
      to,
    };

    const cards: RestaurantAiInsightCard[] = [];
    const limitations: string[] = [];
    const recommendations: string[] = [];

    const sales = await this.tools.execute("sales_summary", { from, to }, ctx);
    const compare = await this.tools.execute("sales_comparison", { from, to }, ctx);
    const products = await this.tools.execute("product_performance", { from, to }, ctx);
    const forecast = await this.tools.execute("sales_forecast", {}, ctx);

    limitations.push(...sales.limitations, ...compare.limitations, ...forecast.limitations);

    const growth = Number((compare.facts as { revenueGrowthPct?: number }).revenueGrowthPct ?? 0);
    const revenue = Number((sales.facts as { revenuePkr?: number }).revenuePkr ?? 0);
    const orders = Number((sales.facts as { orderCount?: number }).orderCount ?? 0);
    const aov = Number((sales.facts as { averageOrderValuePkr?: number }).averageOrderValuePkr ?? 0);

    cards.push({
      id: "sales-pulse",
      category: "sales",
      title: "How much did we sell?",
      summary:
        orders > 0
          ? `You took ${orders} completed orders for PKR ${revenue.toLocaleString("en-PK")}. Average bill was PKR ${aov.toLocaleString("en-PK")}. Versus the previous similar period: ${growth >= 0 ? "up" : "down"} ${Math.abs(growth)}%.`
          : "No completed sales in the selected dates yet — cards will fill as bills are paid.",
      metricLabel: "Total sales",
      metricValue: `PKR ${revenue.toLocaleString("en-PK")}`,
      severity: growth >= 5 ? "positive" : growth <= -5 ? "warning" : "info",
      limitations: sales.limitations,
    });

    const top5 = Number((products.facts as { top5RevenueSharePct?: number }).top5RevenueSharePct ?? 0);
    const topProducts = ((products.facts as { topProducts?: Array<{ label: string }> }).topProducts ?? [])
      .slice(0, 3)
      .map((p) => p.label);
    cards.push({
      id: "product-mix",
      category: "sales",
      title: "What sells best?",
      summary:
        topProducts.length > 0
          ? `Best sellers: ${topProducts.join(", ")}. Your top 5 items make about ${top5}% of item sales — useful for stocking and promos.`
          : "No item sales in this range yet.",
      metricLabel: "Top 5 share",
      metricValue: `${top5}%`,
      severity: "info",
      limitations: products.limitations,
    });

    let inventoryOk = false;
    if (hasPerm(user.permissions ?? [], "pops.inventory.manage", "pops.users.manage", "pops.ai.assistant", "pops.read")) {
      const inv = await this.tools.execute("inventory_status", {}, ctx);
      inventoryOk = true;
      limitations.push(...inv.limitations);
      const low = Number((inv.facts as { lowStockItems?: number }).lowStockItems ?? 0);
      const out = Number((inv.facts as { outOfStockItems?: number }).outOfStockItems ?? 0);
      cards.push({
        id: "inventory-alerts",
        category: "inventory",
        title: "Is stock healthy?",
        summary:
          out > 0 || low > 0
            ? `${low} item(s) are running low and ${out} are out of stock. Order soon so sales are not blocked.`
            : "Stock looks fine — nothing flagged as low or out of stock right now.",
        metricLabel: "Low stock items",
        metricValue: String(low),
        severity: out > 0 ? "critical" : low > 0 ? "warning" : "positive",
        limitations: inv.limitations,
      });
      if (low > 0 || out > 0) {
        recommendations.push("Open Inventory and raise a purchase order for low / out-of-stock items.");
      }
    }

    let accountingOk = false;
    if (hasPerm(user.permissions ?? [], "pops.accounting.manage", "pops.users.manage", "*")) {
      const profit = await this.tools.execute("profit_overview", { from, to }, ctx);
      accountingOk = profit.coverage !== "accounting_error";
      limitations.push(...profit.limitations);
      const pl = Number(
        ((profit.facts as { accountingDashboard?: { profitLoss?: number } }).accountingDashboard
          ?.profitLoss as number) ?? 0,
      );
      cards.push({
        id: "profit-snapshot",
        category: "profit",
        title: "Are we making money?",
        summary: accountingOk
          ? `This month’s accounting profit/loss (sales minus expenses) is PKR ${pl.toLocaleString("en-PK")}. ${pl >= 0 ? "You are in the green." : "Expenses are higher than revenue — review costs."}`
          : "Profit numbers are not available yet for this branch.",
        metricLabel: "Month profit / loss",
        metricValue: `PKR ${pl.toLocaleString("en-PK")}`,
        severity: pl >= 0 ? "positive" : "warning",
        limitations: profit.limitations,
      });
    }

    const kitchen = await this.tools.execute("kitchen_performance", {}, ctx);
    limitations.push(...kitchen.limitations);
    const delayed = Number((kitchen.facts as { delayedTicketsOver20Mins?: number }).delayedTicketsOver20Mins ?? 0);
    const avgPrep = Number((kitchen.facts as { avgPrepMins?: number }).avgPrepMins ?? 0);
    cards.push({
      id: "kitchen-ops",
      category: "operations",
      title: "Is the kitchen keeping up?",
      summary: `Tickets are open about ${avgPrep} minutes on average. ${delayed} ticket(s) have been waiting over 20 minutes.`,
      metricLabel: "Avg wait (min)",
      metricValue: String(avgPrep),
      severity: delayed > 3 ? "warning" : "info",
      limitations: kitchen.limitations,
    });

    const tomorrow = Number((forecast.facts as { tomorrowExpectedSalesPkr?: number }).tomorrowExpectedSalesPkr ?? 0);
    const confidence = String((forecast.facts as { confidence?: string }).confidence ?? "low");
    cards.push({
      id: "demand-forecast",
      category: "forecast",
      title: "What about tomorrow?",
      summary: `Rough estimate for tomorrow: about PKR ${tomorrow.toLocaleString("en-PK")} (${confidence} confidence). This is a guide from recent bills — not a promise.`,
      metricLabel: "Tomorrow estimate",
      metricValue: `PKR ${tomorrow.toLocaleString("en-PK")}`,
      severity: "info",
      limitations: forecast.limitations,
    });

    if (growth < -5) recommendations.push("Compare today’s sales with last week and check if a channel or item dropped.");
    if (delayed > 3) recommendations.push("Open Kitchen and clear tickets waiting over 20 minutes during peak hours.");

    const overview =
      orders > 0
        ? `In ${from === to ? from : `${from} to ${to}`}, this branch sold PKR ${revenue.toLocaleString("en-PK")} (${orders} orders). Sales are ${growth >= 0 ? "up" : "down"} ${Math.abs(growth)}% versus the previous period.`
        : `No completed sales from ${from} to ${to} yet. AI analytics will fill in as bills are paid.`;

    const cfg = await this.platform.resolveOpenAiConfig();
    return {
      branchCode,
      from,
      to,
      openaiConfigured: cfg.configured && cfg.enabled,
      overview,
      cards,
      recommendations,
      limitations: [...new Set(limitations)].filter(Boolean),
      dataAvailability: {
        sales: orders > 0,
        inventory: inventoryOk,
        accounting: accountingOk,
        kitchen: true,
        crm: false,
      },
    };
  }

  async listConversations(user: AccessJwtPayload) {
    return this.withAiTables(async () => {
      const rows = await this.db
        .select()
        .from(popsAiConversations)
        .where(
          and(
            eq(popsAiConversations.organizationId, user.organizationId),
            eq(popsAiConversations.userId, user.sub),
            isNull(popsAiConversations.deletedAt),
          ),
        )
        .orderBy(desc(popsAiConversations.updatedAt))
        .limit(50);

      return rows.map((r) => ({
        id: r.id,
        title: r.title,
        locale: r.locale,
        branchId: r.branchId,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      }));
    });
  }

  async getConversation(user: AccessJwtPayload, conversationId: string) {
    return this.withAiTables(async () => {
      const conv = await this.loadConversation(user, conversationId);
      const messages = await this.db
        .select()
        .from(popsAiMessages)
        .where(
          and(
            eq(popsAiMessages.conversationId, conv.id),
            eq(popsAiMessages.organizationId, user.organizationId),
          ),
        )
        .orderBy(asc(popsAiMessages.createdAt));

      return {
        id: conv.id,
        title: conv.title,
        locale: conv.locale,
        branchId: conv.branchId,
        createdAt: conv.createdAt.toISOString(),
        updatedAt: conv.updatedAt.toISOString(),
        messages: messages.map((m) => ({
          id: m.id,
          role: m.role as "user" | "assistant" | "system",
          content: m.content,
          createdAt: m.createdAt.toISOString(),
          toolTrace: m.toolTraceJson ?? null,
        })),
      };
    });
  }

  async createConversation(user: AccessJwtPayload, input: RestaurantAiCreateConversation) {
    return this.withAiTables(async () => {
      const data = restaurantAiCreateConversationSchema.parse(input);
      let branchId: string | null = null;
      if (data.branchCode) {
        const branch = await this.resolveBranch(user.organizationId, data.branchCode, user.branchScope);
        branchId = branch.id;
      }
      const [row] = await this.db
        .insert(popsAiConversations)
        .values({
          organizationId: user.organizationId,
          branchId,
          userId: user.sub,
          title: data.title?.trim() || "New conversation",
          locale: data.locale ?? "en",
        })
        .returning();
      if (!row) throw new BadRequestException("Could not create conversation");
      return {
        id: row.id,
        title: row.title,
        locale: row.locale,
        branchId: row.branchId,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    });
  }

  async deleteConversation(user: AccessJwtPayload, conversationId: string) {
    return this.withAiTables(async () => {
      const conv = await this.loadConversation(user, conversationId);
      await this.db
        .update(popsAiConversations)
        .set({ deletedAt: new Date(), updatedAt: new Date() })
        .where(
          and(
            eq(popsAiConversations.id, conv.id),
            eq(popsAiConversations.organizationId, user.organizationId),
          ),
        );
      return { ok: true };
    });
  }

  async chat(user: AccessJwtPayload, input: RestaurantAiChatRequest) {
    const data = restaurantAiChatRequestSchema.parse(input);
    await this.resolveBranch(user.organizationId, data.branchCode, user.branchScope);

    const openAi = await this.platform.resolveOpenAiConfig();
    if (!openAi.enabled) {
      throw new ServiceUnavailableException(
        "AI Assistant is disabled by Super Admin. Enable LLM under Super Admin → Settings → OpenAI / Restaurant AI.",
      );
    }
    if (!openAi.configured || !openAi.apiKey) {
      throw new ServiceUnavailableException(
        `AI Assistant is awaiting configuration. Super Admin must set the ${openAi.provider} API key under Settings (or set the matching env key on the API host).`,
      );
    }

    return this.withAiTables(async () => {
    let conversationId = data.conversationId ?? null;
    if (!conversationId) {
      const created = await this.createConversation(user, {
        branchCode: data.branchCode,
        locale: data.locale,
        title: data.message.slice(0, 80),
      });
      conversationId = created.id;
    } else {
      await this.loadConversation(user, conversationId);
    }

    await this.db.insert(popsAiMessages).values({
      conversationId,
      organizationId: user.organizationId,
      role: "user",
      content: data.message,
    });

    const historyRows = await this.db
      .select()
      .from(popsAiMessages)
      .where(
        and(
          eq(popsAiMessages.conversationId, conversationId),
          eq(popsAiMessages.organizationId, user.organizationId),
        ),
      )
      .orderBy(desc(popsAiMessages.createdAt))
      .limit(HISTORY_LIMIT);

    const history = historyRows.reverse();
    const toolDefs = this.tools.toolDefinitionsFor(user.permissions ?? []);
    const systemPrompt = [
      "You are Azra OS Restaurant AI for this restaurant tenant.",
      "Use only tool numbers. Never invent figures. Currency is PKR.",
      "Skip CRM and inventory todaysConsumption. Forecasts are estimates only.",
      "For normal questions: lead with key numbers, then 2–4 short bullets.",
      "For comparison / vs / week-over-week / period compare questions: always include a COMPLETE markdown overview table.",
      "Comparison table format (exact pipe markdown so the UI renders it):",
      "| Metric | Current period | Previous period | Change |",
      "| --- | --- | --- | --- |",
      "Include rows for: Date range, Revenue (PKR), Orders, Average order value (PKR), Revenue growth %, and any channel/dine-in figures tools provide.",
      "After the table, add 2–4 takeaway bullets. Do not omit the table on comparison asks.",
      `Branch: ${data.branchCode}.`,
      localeInstruction(data.locale ?? "en"),
    ].join(" ");

    const messages: OpenAiChatMessage[] = [
      { role: "system", content: systemPrompt },
      ...history.map((m) => ({
        role: m.role as "user" | "assistant" | "system",
        content: m.content,
      })),
    ];

    const toolTrace: Array<{ name: string; result: ToolResult }> = [];
    const factsUsed: string[] = [];
    const allLimitations: string[] = [];

    let finalText = "";
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      let result;
      try {
        result = await chatCompletions({
          apiKey: openAi.apiKey!,
          model: openAi.model,
          baseUrl: openAi.baseUrl,
          provider: openAi.provider,
          messages,
          tools: toolDefs.length > 0 ? toolDefs : undefined,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "LLM request failed";
        throw new ServiceUnavailableException(msg);
      }

      const toolCalls = result.message.tool_calls ?? [];
      if (toolCalls.length === 0) {
        finalText =
          (typeof result.message.content === "string" ? result.message.content.trim() : "") ||
          "I could not produce an answer from the available data.";
        break;
      }

      messages.push({
        role: "assistant",
        content: result.message.content,
        tool_calls: toolCalls,
      });

      for (const call of toolCalls) {
        let args: Record<string, unknown> = {};
        try {
          args = JSON.parse(call.function.arguments || "{}") as Record<string, unknown>;
        } catch {
          args = {};
        }
        const toolResult = await this.tools.execute(call.function.name, args, {
          organizationId: user.organizationId,
          branchCode: data.branchCode,
          permissions: user.permissions ?? [],
        });
        toolTrace.push({ name: call.function.name, result: toolResult });
        factsUsed.push(call.function.name);
        allLimitations.push(...toolResult.limitations);
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify(toolResult),
        });
      }
    }

    if (!finalText) {
      try {
        const last = await chatCompletions({
          apiKey: openAi.apiKey!,
          model: openAi.model,
          baseUrl: openAi.baseUrl,
          provider: openAi.provider,
          messages,
        });
        finalText =
          (typeof last.message.content === "string" ? last.message.content.trim() : "") ||
          "Analysis complete, but no narrative was returned.";
      } catch (err) {
        const msg = err instanceof Error ? err.message : "LLM request failed";
        throw new ServiceUnavailableException(msg);
      }
    }

    const [assistantRow] = await this.db
      .insert(popsAiMessages)
      .values({
        conversationId,
        organizationId: user.organizationId,
        role: "assistant",
        content: finalText,
        toolTraceJson: toolTrace.length ? toolTrace : null,
      })
      .returning();

    await this.db
      .update(popsAiConversations)
      .set({
        updatedAt: new Date(),
        title: data.message.slice(0, 80),
      })
      .where(
        and(
          eq(popsAiConversations.id, conversationId),
          eq(popsAiConversations.organizationId, user.organizationId),
        ),
      );

    return {
      conversationId,
      message: {
        id: assistantRow!.id,
        role: "assistant" as const,
        content: assistantRow!.content,
        createdAt: assistantRow!.createdAt.toISOString(),
        toolTrace: assistantRow!.toolTraceJson ?? null,
      },
      factsUsed: [...new Set(factsUsed)],
      limitations: [...new Set(allLimitations)].filter(Boolean),
      openaiConfigured: true,
    };
    });
  }

  private async loadConversation(user: AccessJwtPayload, conversationId: string) {
    const rows = await this.db
      .select()
      .from(popsAiConversations)
      .where(
        and(
          eq(popsAiConversations.id, conversationId),
          eq(popsAiConversations.organizationId, user.organizationId),
          eq(popsAiConversations.userId, user.sub),
          isNull(popsAiConversations.deletedAt),
        ),
      )
      .limit(1);
    const conv = rows[0];
    if (!conv) throw new NotFoundException("Conversation not found");
    return conv;
  }

  private async resolveBranch(organizationId: string, branchCode: string, branchScope: string) {
    const code = branchCode.trim();
    if (branchScope && branchScope !== "all" && branchScope !== code) {
      throw new BadRequestException("Branch is outside your assigned scope");
    }
    const rows = await this.db
      .select()
      .from(popsBranches)
      .where(and(eq(popsBranches.organizationId, organizationId), eq(popsBranches.code, code)))
      .limit(1);
    const branch = rows[0];
    if (!branch) throw new NotFoundException("Branch not found");
    return branch;
  }
}
