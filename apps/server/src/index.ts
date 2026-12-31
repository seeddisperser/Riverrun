import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { WorkspaceStore } from "./db.js";
import { seedIfEmpty } from "./seed.js";
import { EventBus } from "./sse.js";

async function main() {
  const config = loadConfig();
  const store = new WorkspaceStore(
    config.dbPath,
    config.publicBaseUrl,
    config.authToken
  );
  await seedIfEmpty(store, config);

  const events = new EventBus();
  const app = createApp(config, store, events);

  serve(
    {
      fetch: app.fetch,
      port: config.port,
    },
    (info) => {
      console.log(
        `Riverrun server listening on http://localhost:${info.port} (data: ${config.dataDir})`
      );
      console.log(
        `Models configured — OpenAI: ${Boolean(config.openaiApiKey)}, Gemini: ${Boolean(config.geminiApiKey)}`
      );
    }
  );
}

main().catch((err) => {
  console.error("Failed to start Riverrun server:", err);
  process.exit(1);
});
