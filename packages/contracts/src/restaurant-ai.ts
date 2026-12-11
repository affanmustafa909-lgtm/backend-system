import { z } from "zod";

export const restaurantAiLocaleSchema = z.enum(["en", "ur", "ar", "fr", "de"]);
export type RestaurantAiLocale = z.infer<typeof restaurantAiLocaleSchema>;

export const restaurantAiChatRequestSchema = z.object({
  conversationId: z.string().uuid().optional().nullable(),
  message: z.string().min(1).max(4000),
  branchCode: z.string().min(1).max(64),
  locale: restaurantAiLocaleSchema.optional().default("en"),
});
export type RestaurantAiChatRequest = z.infer<typeof restaurantAiChatRequestSchema>;

export const restaurantAiInsightCardSchema = z.object({
  id: z.string(),
  category: z.enum(["sales", "profit", "inventory", "forecast", "operations", "customers"]),
  title: z.string(),
  summary: z.string(),
  metricLabel: z.string().optional().nullable(),
  metricValue: z.string().optional().nullable(),
  severity: z.enum(["info", "positive", "warning", "critical"]).default("info"),
  limitations: z.array(z.string()).default([]),
});
export type RestaurantAiInsightCard = z.infer<typeof restaurantAiInsightCardSchema>;

export const restaurantAiInsightsSchema = z.object({
  branchCode: z.string(),
  from: z.string(),
  to: z.string(),
  openaiConfigured: z.boolean(),
  overview: z.string(),
  cards: z.array(restaurantAiInsightCardSchema),
  recommendations: z.array(z.string()).default([]),
  limitations: z.array(z.string()).default([]),
  dataAvailability: z.object({
    sales: z.boolean(),
    inventory: z.boolean(),
    accounting: z.boolean(),
    kitchen: z.boolean(),
    crm: z.literal(false),
  }),
});
export type RestaurantAiInsights = z.infer<typeof restaurantAiInsightsSchema>;

export const restaurantAiStatusSchema = z.object({
  openaiConfigured: z.boolean(),
  openaiEnabled: z.boolean().default(true),
  provider: z.enum(["openai", "openrouter", "groq"]).default("openai"),
  model: z.string(),
  /** Where the active key comes from: Super Admin settings, env, or none. */
  configSource: z.enum(["platform", "env", "none"]).default("none"),
  tools: z.array(z.string()),
  voice: z.object({
    mode: z.literal("browser_web_speech"),
    languages: z.array(z.string()),
  }),
});
export type RestaurantAiStatus = z.infer<typeof restaurantAiStatusSchema>;

export const restaurantAiConversationSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  locale: z.string(),
  branchId: z.string().uuid().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type RestaurantAiConversation = z.infer<typeof restaurantAiConversationSchema>;

export const restaurantAiMessageSchema = z.object({
  id: z.string().uuid(),
  role: z.enum(["user", "assistant", "system"]),
  content: z.string(),
  createdAt: z.string(),
  toolTrace: z.unknown().optional().nullable(),
});
export type RestaurantAiMessage = z.infer<typeof restaurantAiMessageSchema>;

export const restaurantAiConversationDetailSchema = restaurantAiConversationSchema.extend({
  messages: z.array(restaurantAiMessageSchema),
});
export type RestaurantAiConversationDetail = z.infer<typeof restaurantAiConversationDetailSchema>;

export const restaurantAiCreateConversationSchema = z.object({
  branchCode: z.string().min(1).max(64).optional(),
  locale: restaurantAiLocaleSchema.optional().default("en"),
  title: z.string().max(200).optional(),
});
export type RestaurantAiCreateConversation = z.infer<typeof restaurantAiCreateConversationSchema>;

export const restaurantAiChatResponseSchema = z.object({
  conversationId: z.string().uuid(),
  message: restaurantAiMessageSchema,
  factsUsed: z.array(z.string()).default([]),
  limitations: z.array(z.string()).default([]),
  openaiConfigured: z.boolean(),
});
export type RestaurantAiChatResponse = z.infer<typeof restaurantAiChatResponseSchema>;
