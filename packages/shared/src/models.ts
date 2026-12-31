import { z } from "zod";

export const ModelProviderSchema = z.enum(["openai", "gemini"]);
export type ModelProvider = z.infer<typeof ModelProviderSchema>;

export const ModelCapabilitySchema = z.enum(["text", "image"]);
export type ModelCapability = z.infer<typeof ModelCapabilitySchema>;

export const ModelInfoSchema = z.object({
  id: z.string(),
  provider: ModelProviderSchema,
  label: z.string(),
  description: z.string(),
  capabilities: z.array(ModelCapabilitySchema),
  modelId: z.string(),
  configured: z.boolean().default(false),
  defaultFor: z.array(ModelCapabilitySchema).default([]),
});
export type ModelInfo = z.infer<typeof ModelInfoSchema>;

export interface ModelCatalogDefaults {
  openaiTextModel?: string;
  openaiImageModel?: string;
  geminiTextModel?: string;
  geminiImageModel?: string;
  openaiConfigured?: boolean;
  geminiConfigured?: boolean;
}

export function buildModelCatalog(
  options: ModelCatalogDefaults = {}
): ModelInfo[] {
  const openaiConfigured = Boolean(options.openaiConfigured);
  const geminiConfigured = Boolean(options.geminiConfigured);

  return [
    {
      id: "openai-text",
      provider: "openai",
      label: "GPT (Text)",
      description: "OpenAI text generation & ideation",
      capabilities: ["text"],
      modelId: options.openaiTextModel ?? "gpt-4.1",
      configured: openaiConfigured,
      defaultFor: ["text"],
    },
    {
      id: "gemini-text",
      provider: "gemini",
      label: "Gemini (Text)",
      description: "Google Gemini text generation & ideation",
      capabilities: ["text"],
      modelId: options.geminiTextModel ?? "gemini-2.5-flash",
      configured: geminiConfigured,
      defaultFor: [],
    },
    {
      id: "openai-image",
      provider: "openai",
      label: "GPT Image",
      description: "OpenAI image generation for illustrations & concepts",
      capabilities: ["image"],
      modelId: options.openaiImageModel ?? "gpt-image-1",
      configured: openaiConfigured,
      defaultFor: ["image"],
    },
    {
      id: "gemini-image",
      provider: "gemini",
      label: "Gemini Image",
      description: "Google Gemini image generation for illustrations & concepts",
      capabilities: ["image"],
      modelId: options.geminiImageModel ?? "gemini-2.5-flash-image",
      configured: geminiConfigured,
      defaultFor: [],
    },
  ];
}
