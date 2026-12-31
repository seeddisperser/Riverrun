import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { WorkspaceStore } from "./db.js";
import { seedIfEmpty } from "./seed.js";
import { EventBus } from "./sse.js";

describe("riverrun server API", () => {
  it("seeds starter children's book workspace, supports drag updates with version conflict, gallery extraction, and models list", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "riverrun-test-"));
    const config = loadConfig({
      port: 4319,
      dataDir: tmp,
      publicBaseUrl: "http://localhost:4319",
      openaiApiKey: "sk-test",
      geminiApiKey: "",
    });
    const store = new WorkspaceStore(config.dbPath, config.publicBaseUrl);
    await seedIfEmpty(store, config);
    const app = createApp(config, store, new EventBus());

    // 1. Models endpoint reflects configured providers
    const modelsRes = await app.request("/api/models");
    assert.equal(modelsRes.status, 200);
    const models = (await modelsRes.json()) as Array<{ id: string; configured: boolean }>;
    assert.equal(models.find((m) => m.id === "openai-text")?.configured, true);
    assert.equal(models.find((m) => m.id === "gemini-text")?.configured, false);

    // 2. Workspace returns seeded children's book with actors + thumbnails
    const wsRes = await app.request("/api/workspace");
    assert.equal(wsRes.status, 200);
    const ws = (await wsRes.json()) as {
      project: { id: string; name: string };
      actors: Array<{ id: string }>;
      objects: Array<{ id: string; type: string; version: number }>;
      assets: Array<{ id: string; thumbnailUrl: string }>;
    };
    assert.equal(ws.project.name, "The Lantern in the Moss");
    assert.ok(ws.actors.length >= 4);
    assert.ok(ws.assets.length >= 3);

    // 3. Thumbnail route serves real bytes
    const thumbRes = await app.request(`/api/assets/${ws.assets[0].id}/thumb`);
    assert.equal(thumbRes.status, 200);
    const thumbText = await thumbRes.text();
    assert.ok(thumbText.includes("<svg"));

    // 4. Optimistic concurrency on drag update
    const doc = ws.objects.find((o) => o.id === "doc_opening_line")!;
    const patchOk = await app.request(`/api/objects/${doc.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ x: 420, y: 120, expectedVersion: doc.version }),
    });
    assert.equal(patchOk.status, 200);

    const patchConflict = await app.request(`/api/objects/${doc.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ x: 500, y: 120, expectedVersion: doc.version }),
    });
    assert.equal(patchConflict.status, 409);

    // 5. Gallery extraction preserves provenance & immutable asset
    const extractRes = await app.request("/api/galleries/gal_refs/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceDocumentId: "doc_ref_lantern", x: 600, y: 500 }),
    });
    assert.equal(extractRes.status, 201);
    const extracted = (await extractRes.json()) as {
      galleryId: string | null;
      assetId: string;
      provenance: { sourceGalleryId?: string; sourceDocumentId?: string };
    };
    assert.equal(extracted.galleryId, null);
    assert.equal(extracted.assetId, "asset_seed_lantern");
    assert.equal(extracted.provenance.sourceGalleryId, "gal_refs");
    assert.equal(extracted.provenance.sourceDocumentId, "doc_ref_lantern");

    // 6. Post human note into Conversation with context snapshot preserved
    const msgRes = await app.request("/api/conversations/conv_opening/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        actorId: "actor_wife",
        content: "Let's keep the lantern soft amber, never harsh yellow.",
        contextObjectIds: ["doc_opening_line", "doc_pip_sketch"],
      }),
    });
    assert.equal(msgRes.status, 201);
    const msgData = (await msgRes.json()) as {
      userMessage: { actorId: string; contextSnapshotIds: string[] };
    };
    assert.equal(msgData.userMessage.actorId, "actor_wife");
    assert.ok(msgData.userMessage.contextSnapshotIds.includes("doc_opening_line"));

    store.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });
});
