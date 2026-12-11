/**
 * Thin OpenAI-compatible Chat Completions client (raw fetch).
 * Supports OpenAI, OpenRouter, and Groq via baseUrl + apiKey.
 */

export type OpenAiChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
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

export async function chatCompletions(input: {
  apiKey: string;
  model?: string;
  baseUrl?: string;
  provider?: "openai" | "openrouter" | "groq";
  messages: OpenAiChatMessage[];
  tools?: OpenAiToolDefinition[];
  temperature?: number;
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
    // Keep replies short so Groq/OpenAI finish faster on POS chat.
    max_tokens: 700,
  };
  if (input.tools && input.tools.length > 0) {
    body.tools = input.tools;
    body.tool_choice = "auto";
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
  };
  // OpenRouter recommends these attribution headers.
  if (input.provider === "openrouter" || url.includes("openrouter.ai")) {
    headers["HTTP-Referer"] = process.env.APP_PUBLIC_URL?.trim() || "https://zivra.app";
    headers["X-Title"] = "Zivra Restaurant AI";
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
