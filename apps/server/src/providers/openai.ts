import type { ServerConfig } from "../config.js";

export interface TextGenRequest {
  apiKey: string;
  modelId: string;
  systemPrompt: string;
  prompt: string;
}

export interface ImageGenRequest {
  apiKey: string;
  modelId: string;
  prompt: string;
  size?: "1024x1024" | "1536x1024" | "1024x1536";
}

export interface GeneratedImage {
  bytes: Buffer;
  mimeType: string;
}

export async function openaiGenerateText(req: TextGenRequest): Promise<string> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${req.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: req.modelId,
      messages: [
        { role: "system", content: req.systemPrompt },
        { role: "user", content: req.prompt },
      ],
    }),
  });

  const data = (await res.json()) as {
    error?: { message?: string };
    choices?: Array<{ message?: { content?: string } }>;
  };
  if (!res.ok) {
    throw new Error(data.error?.message ?? `OpenAI HTTP ${res.status}`);
  }
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) {
    throw new Error("OpenAI returned an empty text response.");
  }
  return text;
}

export async function openaiGenerateImage(
  req: ImageGenRequest
): Promise<GeneratedImage> {
  const res = await fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${req.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: req.modelId,
      prompt: req.prompt,
      size: req.size ?? "1024x1024",
    }),
  });

  const data = (await res.json()) as {
    error?: { message?: string };
    data?: Array<{ b64_json?: string; url?: string }>;
  };
  if (!res.ok) {
    throw new Error(data.error?.message ?? `OpenAI image HTTP ${res.status}`);
  }

  const item = data.data?.[0];
  if (item?.b64_json) {
    return {
      bytes: Buffer.from(item.b64_json, "base64"),
      mimeType: "image/png",
    };
  }
  if (item?.url) {
    const imgRes = await fetch(item.url);
    if (!imgRes.ok) {
      throw new Error(`Failed to fetch OpenAI image URL (${imgRes.status})`);
    }
    const arr = await imgRes.arrayBuffer();
    return {
      bytes: Buffer.from(arr),
      mimeType: imgRes.headers.get("content-type") ?? "image/png",
    };
  }
  throw new Error("OpenAI image response did not include image bytes or URL.");
}

export function isOpenAiConfigured(config: ServerConfig): boolean {
  return Boolean(config.openaiApiKey);
}
