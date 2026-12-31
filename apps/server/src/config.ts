import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface ServerConfig {
  port: number;
  dataDir: string;
  dbPath: string;
  blobsDir: string;
  thumbsDir: string;
  publicBaseUrl: string;
  authToken?: string;
  openaiApiKey?: string;
  openaiTextModel: string;
  openaiImageModel: string;
  geminiApiKey?: string;
  geminiTextModel: string;
  geminiImageModel: string;
}

/**
 * Tiny zero-dependency .env loader so putting OPENAI_API_KEY / GEMINI_API_KEY
 * in the repo root `.env` works automatically without extra flags.
 */
function loadDotEnvIfPresent(): void {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(__dirname, "../../../.env"),
  ];
  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) continue;
    const raw = fs.readFileSync(filePath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
    break;
  }
}

export function loadConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  loadDotEnvIfPresent();

  const port = overrides.port ?? Number(process.env.PORT ?? 4310);
  const dataDir = path.resolve(
    overrides.dataDir ?? process.env.DATA_DIR ?? "./data"
  );
  const publicBaseUrl = (
    overrides.publicBaseUrl ??
    process.env.PUBLIC_BASE_URL ??
    `http://localhost:${port}`
  ).replace(/\/+$/, "");

  const rawToken = overrides.authToken ?? process.env.RIVERRUN_AUTH_TOKEN ?? "";
  const openaiKey = overrides.openaiApiKey ?? process.env.OPENAI_API_KEY ?? "";
  const geminiKey = overrides.geminiApiKey ?? process.env.GEMINI_API_KEY ?? "";

  return {
    port,
    dataDir,
    dbPath: overrides.dbPath ?? path.join(dataDir, "riverrun.sqlite"),
    blobsDir: overrides.blobsDir ?? path.join(dataDir, "blobs"),
    thumbsDir: overrides.thumbsDir ?? path.join(dataDir, "thumbs"),
    publicBaseUrl,
    authToken: rawToken.trim() || undefined,
    openaiApiKey: openaiKey.trim() || undefined,
    openaiTextModel:
      overrides.openaiTextModel ?? process.env.OPENAI_TEXT_MODEL ?? "gpt-4.1",
    openaiImageModel:
      overrides.openaiImageModel ??
      process.env.OPENAI_IMAGE_MODEL ??
      "gpt-image-1",
    geminiApiKey: geminiKey.trim() || undefined,
    geminiTextModel:
      overrides.geminiTextModel ??
      process.env.GEMINI_TEXT_MODEL ??
      "gemini-2.5-flash",
    geminiImageModel:
      overrides.geminiImageModel ??
      process.env.GEMINI_IMAGE_MODEL ??
      "gemini-2.5-flash-image",
  };
}
