import "server-only";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import type { StoreSettings } from "@/lib/settings-schema";
import { getSettings } from "@/server/cache";
import { env } from "@/server/env";

/**
 * AKR AI configuration and provider. The provider and model come from the "ai" settings group
 * (Admin → AI → Settings); API keys come only from the server environment and are never sent to
 * the browser, stored in the database or logged.
 */

export type AiSettings = StoreSettings["ai"];

export async function getAiSettings(): Promise<AiSettings> {
  return (await getSettings()).ai;
}

export function providerKeyConfigured(provider: AiSettings["provider"]): boolean {
  const e = env();
  return provider === "openai" ? Boolean(e.OPENAI_API_KEY) : Boolean(e.GOOGLE_GENERATIVE_AI_API_KEY);
}

export type AiStatus = { available: boolean; enabled: boolean; keyConfigured: boolean; provider: AiSettings["provider"]; model: string; reason: string | null };

export function aiStatus(settings: AiSettings): AiStatus {
  const keyConfigured = providerKeyConfigured(settings.provider);
  const reason = !settings.enabled
    ? "AKR AI is switched off in AI settings."
    : !keyConfigured
      ? `No API key is set for ${settings.provider === "openai" ? "OpenAI (OPENAI_API_KEY)" : "Google Gemini (GOOGLE_GENERATIVE_AI_API_KEY)"}.`
      : null;
  return { available: reason === null, enabled: settings.enabled, keyConfigured, provider: settings.provider, model: settings.model, reason };
}

/** The model to use: the user's preferred model if the settings allow it, otherwise the default. */
export function effectiveModel(settings: AiSettings, preferred: string | null | undefined): string {
  return preferred && settings.allowedModels.includes(preferred) ? preferred : settings.model;
}

export function languageModel(settings: AiSettings, modelId: string): LanguageModel {
  const e = env();
  if (settings.provider === "openai") {
    if (!e.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not set.");
    return createOpenAI({ apiKey: e.OPENAI_API_KEY })(modelId);
  }
  if (!e.GOOGLE_GENERATIVE_AI_API_KEY) throw new Error("GOOGLE_GENERATIVE_AI_API_KEY is not set.");
  return createGoogleGenerativeAI({ apiKey: e.GOOGLE_GENERATIVE_AI_API_KEY })(modelId);
}

/** A short, safe message for provider failures (never echoes keys or raw provider payloads). */
export function describeProviderError(error: unknown): string {
  const status = typeof error === "object" && error && "statusCode" in error ? Number((error as { statusCode?: unknown }).statusCode) : null;
  const text = error instanceof Error ? error.message.toLowerCase() : "";
  if (status === 401 || status === 403 || text.includes("api key")) return "The AI provider rejected the API key. Check the key in the server environment.";
  if (status === 404 || text.includes("not found") || text.includes("model")) return "The AI model is not available. Choose another model in AI settings.";
  if (status === 429 || text.includes("quota") || text.includes("rate")) return "The AI provider is busy or the quota is used up. Please try again shortly.";
  if (text.includes("timeout") || text.includes("aborted")) return "The AI took too long to respond. Please try again.";
  return "The AI service had a problem answering. Please try again.";
}
