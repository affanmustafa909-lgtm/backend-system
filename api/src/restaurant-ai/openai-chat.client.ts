/**
 * Thin OpenAI-compatible Chat Completions client (raw fetch).
 * Supports OpenAI, OpenRouter, and Groq via baseUrl + apiKey.
 * Multimodal (vision) content parts are supported for menu OCR.
 */

export type OpenAiTextPart = { type: "text"; text: string };
export type OpenAiImagePart = {
  type: "image_url";
  image_url: { url: string; detail?: "low" | "high" | "auto" };
};
export type OpenAiContentPart = OpenAiTextPart | OpenAiImagePart;

export type OpenAiChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null | OpenAiContentPart[];
  tool_call_id?: string;
  tool_calls?: OpenAiToolCall[];
  name?: string;
};

export type OpenAiToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type OpenAiToolDefinition = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export type OpenAiChatResult = {
  message: OpenAiChatMessage;
  finishReason: string | null;
};

/** @deprecated Prefer PlatformService.resolveOpenAiConfig(). */
export function isOpenAiConfigured(): boolean {
  return Boolean(process.env.OPENAI_API_KEY?.trim());
}

/** @deprecated Prefer PlatformService.resolveOpenAiConfig(). */
export function openAiModel(): string {
  return process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini";
}

/** Prefer a vision-capable model for the active provider. */
export function visionModelForProvider(
  provider: "openai" | "openrouter" | "groq",
  configuredModel?: string,
): string {
  const model = configuredModel?.trim() || "";
  if (provider === "openai") {
    if (/gpt-4o|gpt-4\.1|o1|vision/i.test(model)) return model;
    return "gpt-4o-mini";
  }
  if (provider === "openrouter") {
    if (/gpt-4o|claude-3|gemini|vision|llama-4/i.test(model)) return model;
    return "openai/gpt-4o-mini";
  }
  // Groq multimodal
  if (/llama-4|vision|scout/i.test(model)) return model;
  return "meta-llama/llama-4-scout-17b-16e-instruct";
}

export async function chatCompletions(input: {
  apiKey: string;
  model?: string;
  baseUrl?: string;
  provider?: "openai" | "openrouter" | "groq";
  messages: OpenAiChatMessage[];
  tools?: OpenAiToolDefinition[];
  temperature?: number;
  maxTokens?: number;
}): Promise<OpenAiChatResult> {
  const apiKey = input.apiKey?.trim();
  if (!apiKey) {
    throw new Error("LLM API key is not configured");
  }

  const url = (input.baseUrl?.trim() || "https://api.openai.com/v1/chat/completions").replace(
    /\/$/,
    "",
  );

  const body: Record<string, unknown> = {
    model: input.model?.trim() || process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini",
    messages: input.messages,
    temperature: input.temperature ?? 0.2,
    max_tokens: input.maxTokens ?? 650,
  };
  if (input.tools && input.tools.length > 0) {
    body.tools = input.tools;
    body.tool_choice = "auto";
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
  };
  if (input.provider === "openrouter" || url.includes("openrouter.ai")) {
    headers["HTTP-Referer"] = process.env.APP_PUBLIC_URL?.trim() || "https://azraos.app";
    headers["X-Title"] = "Azra OS Restaurant AI";
  }

  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`LLM error ${res.status}: ${text.slice(0, 300)}`);
  }

  const json = (await res.json()) as {
    choices?: Array<{
      finish_reason?: string;
      message?: {
        role?: string;
        content?: string | null;
        tool_calls?: OpenAiToolCall[];
      };
    }>;
  };

  const choice = json.choices?.[0];
  if (!choice?.message) {
    throw new Error("LLM returned an empty response");
  }

  return {
    finishReason: choice.finish_reason ?? null,
    message: {
      role: (choice.message.role as OpenAiChatMessage["role"]) ?? "assistant",
      content: choice.message.content ?? null,
      tool_calls: choice.message.tool_calls,
    },
  };
}
