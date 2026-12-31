import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildModelCatalog, CanvasObjectSchema, CreateObjectInputSchema } from "./index.js";

describe("shared schemas", () => {
  it("builds dual-provider GPT and Gemini model catalog", () => {
    const models = buildModelCatalog({
      openaiConfigured: true,
      geminiConfigured: false,
      openaiTextModel: "gpt-4.1",
      geminiTextModel: "gemini-2.5-pro",
    });

    assert.equal(models.length, 4);
    assert.ok(models.some((m) => m.provider === "openai" && m.capabilities.includes("text")));
    assert.ok(models.some((m) => m.provider === "openai" && m.capabilities.includes("image")));
    assert.ok(models.some((m) => m.provider === "gemini" && m.capabilities.includes("text")));
    assert.ok(models.some((m) => m.provider === "gemini" && m.capabilities.includes("image")));
    assert.equal(models.find((m) => m.id === "openai-text")?.configured, true);
    assert.equal(models.find((m) => m.id === "gemini-text")?.configured, false);
    assert.equal(models.find((m) => m.id === "gemini-text")?.modelId, "gemini-2.5-pro");
  });

  it("validates MVP object types and rejects deferred stream type", () => {
    const ok = CreateObjectInputSchema.parse({
      projectId: "proj_1",
      type: "value",
      title: "Cultivate wonder about the natural world",
    });
    assert.equal(ok.type, "value");

    const bad = CreateObjectInputSchema.safeParse({
      projectId: "proj_1",
      type: "stream",
      title: "Deferred",
    });
    assert.equal(bad.success, false);
  });

  it("keeps authorship, acceptance, and finalization orthogonal", () => {
    const obj = CanvasObjectSchema.parse({
      id: "doc_1",
      projectId: "proj_1",
      type: "document",
      title: "Spread 1 draft",
      createdByActorId: "actor_gemini",
      acceptanceState: "proposed",
      finalized: false,
      createdAt: "2026-12-30T00:00:00.000Z",
      updatedAt: "2026-12-30T00:00:00.000Z",
    });
    assert.equal(obj.acceptanceState, "proposed");
    assert.equal(obj.finalized, false);
    assert.equal(obj.createdByActorId, "actor_gemini");
  });
});
