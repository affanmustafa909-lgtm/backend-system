import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  menuScanIngredientsResultSchema,
  menuScanResultSchema,
  scannedIngredientLineSchema,
  scannedMenuItemSchema,
  type MenuScanIngredientsResult,
  type MenuScanResult,
  type ScannedMenuItem,
} from "@platform/contracts";
import { PlatformService } from "../platform/platform.service";
import {
  chatCompletions,
  visionModelForProvider,
  type OpenAiContentPart,
} from "../restaurant-ai/openai-chat.client";
import { MenuUploadService } from "./menu-upload.service";
import type { MenuUploadedFile } from "./menu-upload.types";

function extractJsonObject(text: string): unknown {
  const trimmed = text.trim();
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = fence?.[1]?.trim() || trimmed;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start >= 0 && end > start) {
    return JSON.parse(raw.slice(start, end + 1)) as unknown;
  }
  return JSON.parse(raw) as unknown;
}

function normalizePrice(value: unknown): number | null {
  if (value == null || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.max(0, Math.round(value));
  }
  const digits = String(value).replace(/[^\d.]/g, "");
  if (!digits) return null;
  const n = Number(digits);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.round(n));
}

@Injectable()
export class MenuScanService {
  constructor(
    private readonly uploads: MenuUploadService,
    private readonly platform: PlatformService,
  ) {}

  async scanMenuImage(
    organizationId: string,
    file: MenuUploadedFile,
  ): Promise<MenuScanResult> {
    if (!file?.buffer?.length) {
      throw new BadRequestException("Menu photo is required");
    }

    const imageUrl = await this.uploads.saveMenuImage(organizationId, file);
    const openAi = await this.platform.resolveOpenAiConfig();
    if (!openAi.enabled || !openAi.configured || !openAi.apiKey) {
      throw new ServiceUnavailableException(
        "Menu scan needs an LLM key. Super Admin → Settings → LLM / Restaurant AI.",
      );
    }

    const model = visionModelForProvider(openAi.provider, openAi.model);
    const dataUrl = `data:${file.mimetype};base64,${file.buffer.toString("base64")}`;

    const userParts: OpenAiContentPart[] = [
      {
        type: "text",
        text: [
          "Extract every food/drink menu item visible in this restaurant menu photo.",
          "Return ONLY valid JSON with this shape:",
          '{"items":[{"name":"string","secondaryName":null,"categoryName":"string","price":1234,"notes":""}]}',
          "Rules:",
          "- name: dish name in Latin or original script (required)",
          "- secondaryName: Urdu/Arabic alternate name if clearly present, else null",
          "- categoryName: section heading (Appetizers, Mains, Drinks…). Use General if unknown",
          "- price: integer PKR amount only (no decimals). null if unreadable",
          "- Skip headers, phone numbers, addresses, and non-food text",
          "- Deduplicate identical names",
        ].join("\n"),
      },
      { type: "image_url", image_url: { url: dataUrl, detail: "high" } },
    ];

    let content: string | null = null;
    try {
      const result = await chatCompletions({
        apiKey: openAi.apiKey,
        model,
        baseUrl: openAi.baseUrl,
        provider: openAi.provider,
        temperature: 0.1,
        maxTokens: 2500,
        messages: [
          {
            role: "system",
            content:
              "You OCR restaurant menus into structured JSON. Never invent dishes that are not on the photo.",
          },
          { role: "user", content: userParts },
        ],
      });
      content = typeof result.message.content === "string" ? result.message.content : null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new ServiceUnavailableException(
        `Could not read menu photo (${model}): ${msg.slice(0, 220)}`,
      );
    }

    if (!content?.trim()) {
      throw new BadRequestException("Model returned no text from the menu photo");
    }

    let parsed: unknown;
    try {
      parsed = extractJsonObject(content);
    } catch {
      throw new BadRequestException("Could not parse extracted menu JSON. Try a clearer photo.");
    }

    const root = parsed as { items?: unknown[] };
    const items: ScannedMenuItem[] = [];
    for (const row of Array.isArray(root.items) ? root.items : []) {
      if (!row || typeof row !== "object") continue;
      const r = row as Record<string, unknown>;
      const name = String(r.name ?? "").trim();
      if (!name) continue;
      const draft = {
        name: name.slice(0, 120),
        secondaryName:
          r.secondaryName == null || r.secondaryName === ""
            ? null
            : String(r.secondaryName).trim().slice(0, 120),
        categoryName: String(r.categoryName ?? "General").trim().slice(0, 64) || "General",
        price: normalizePrice(r.price),
        notes:
          r.notes == null || r.notes === ""
            ? undefined
            : String(r.notes).trim().slice(0, 200),
      };
      const checked = scannedMenuItemSchema.safeParse(draft);
      if (checked.success) items.push(checked.data);
    }

    if (items.length === 0) {
      throw new BadRequestException(
        "No menu items found in the photo. Try a brighter, flatter shot of the menu.",
      );
    }

    return menuScanResultSchema.parse({
      imageUrl,
      items,
      model,
      provider: openAi.provider,
    });
  }

  async suggestIngredients(itemName: string): Promise<MenuScanIngredientsResult> {
    const name = itemName.trim();
    if (!name) throw new BadRequestException("Item name is required");

    const openAi = await this.platform.resolveOpenAiConfig();
    if (!openAi.enabled || !openAi.configured || !openAi.apiKey) {
      throw new ServiceUnavailableException(
        "Ingredient suggestions need an LLM key under Super Admin → Settings.",
      );
    }

    const result = await chatCompletions({
      apiKey: openAi.apiKey,
      model: openAi.model,
      baseUrl: openAi.baseUrl,
      provider: openAi.provider,
      temperature: 0.2,
      maxTokens: 600,
      messages: [
        {
          role: "system",
          content:
            "Suggest typical kitchen ingredients for a restaurant dish as JSON only. Units must be one of: Kg, Gram, Liter, ml, Piece, Packet.",
        },
        {
          role: "user",
          content: `Dish: ${name}\nReturn {"lines":[{"name":"Flour","qty":100,"unit":"Gram"}]}. Keep 3–8 practical lines. qty must be a positive integer.`,
        },
      ],
    });

    const content = typeof result.message.content === "string" ? result.message.content : "";
    let parsed: unknown;
    try {
      parsed = extractJsonObject(content);
    } catch {
      return menuScanIngredientsResultSchema.parse({ itemName: name, lines: [], model: openAi.model });
    }

    const root = parsed as { lines?: unknown[] };
    const lines = [];
    for (const row of Array.isArray(root.lines) ? root.lines : []) {
      if (!row || typeof row !== "object") continue;
      const r = row as Record<string, unknown>;
      const checked = scannedIngredientLineSchema.safeParse({
        name: String(r.name ?? "").trim().slice(0, 120),
        qty: Math.max(1, Math.round(Number(r.qty) || 1)),
        unit: r.unit,
      });
      if (checked.success) lines.push(checked.data);
    }

    return menuScanIngredientsResultSchema.parse({
      itemName: name,
      lines,
      model: openAi.model,
    });
  }
}
