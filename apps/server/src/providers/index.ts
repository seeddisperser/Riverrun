import { buildModelCatalog, type ModelInfo } from "@riverrun/shared";
import type { ServerConfig } from "../config.js";
import { openaiGenerateImage, openaiGenerateText, type GeneratedImage } from "./openai.js";
import { geminiGenerateImage, geminiGenerateText } from "./gemini.js";

export function listConfiguredModels(config: ServerConfig): ModelInfo[] {
  return buildModelCatalog({
    openaiTextModel: config.openaiTextModel,
    openaiImageModel: config.openaiImageModel,
    geminiTextModel: config.geminiTextModel,
    geminiImageModel: config.geminiImageModel,
    openaiConfigured: Boolean(config.openaiApiKey),
    geminiConfigured: Boolean(config.geminiApiKey),
  });
}

export function resolveModel(
  config: ServerConfig,
  modelOrId: string,
  capability: "text" | "image"
): ModelInfo {
  const catalog = listConfiguredModels(config);
  const match =
    catalog.find((m) => m.id === modelOrId) ??
    catalog.find(
      (m) => m.modelId === modelOrId && m.capabilities.includes(capability)
    );
  if (!match) {
    throw new Error(`Unknown ${capability} model: ${modelOrId}`);
  }
  if (!match.capabilities.includes(capability)) {
    throw new Error(`Model ${match.id} does not support ${capability} generation`);
  }
  return match;
}

export async function runTextGeneration(
  config: ServerConfig,
  model: ModelInfo,
  systemPrompt: string,
  prompt: string
): Promise<string> {
  if (model.provider === "openai") {
    if (!config.openaiApiKey) {
      throw new Error("OPENAI_API_KEY is not configured on the server.");
    }
    return openaiGenerateText({
      apiKey: config.openaiApiKey,
      modelId: model.modelId,
      systemPrompt,
      prompt,
    });
  }

  if (!config.geminiApiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }
  return geminiGenerateText({
    apiKey: config.geminiApiKey,
    modelId: model.modelId,
    systemPrompt,
    prompt,
  });
}

export async function runImageGeneration(
  config: ServerConfig,
  model: ModelInfo,
  prompt: string,
  size?: "1024x1024" | "1536x1024" | "1024x1536"
): Promise<GeneratedImage> {
  if (model.provider === "openai") {
    if (!config.openaiApiKey) {
      throw new Error("OPENAI_API_KEY is not configured on the server.");
    }
    return openaiGenerateImage({
      apiKey: config.openaiApiKey,
      modelId: model.modelId,
      prompt,
      size,
    });
  }

  if (!config.geminiApiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }
  return geminiGenerateImage({
    apiKey: config.geminiApiKey,
    modelId: model.modelId,
    prompt,
    size,
  });
}
