import fs from "node:fs";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import {
  CreateObjectInputSchema,
  ExtractFromGalleryInputSchema,
  GenerateImageInputSchema,
  GenerateTextInputSchema,
  PostMessageInputSchema,
  UpdateObjectInputSchema,
  type CanvasObject,
} from "@riverrun/shared";
import { saveAssetBytes } from "./assets.js";
import type { ServerConfig } from "./config.js";
import type { WorkspaceStore } from "./db.js";
import {
  listConfiguredModels,
  resolveModel,
  runImageGeneration,
  runTextGeneration,
} from "./providers/index.js";
import type { EventBus } from "./sse.js";

function buildContextPrompt(
  store: WorkspaceStore,
  projectId: string,
  contextObjectIds: string[]
): { systemPrompt: string; contextSummary: string; snapshotIds: string[] } {
  const allObjects = store.listObjects(projectId);
  const byId = new Map(allObjects.map((o) => [o.id, o]));

  // Layer 1: Persistent project values
  const values = allObjects.filter((o) => o.type === "value");
  // Layer 2: Explicit selected objects (expanding selected groups, never quarantined gallery items unless selected directly)
  const explicitSet = new Set<string>();
  for (const id of contextObjectIds) {
    const obj = byId.get(id);
    if (!obj) continue;
    explicitSet.add(obj.id);
    if (obj.type === "group") {
      for (const mId of obj.memberIds) {
        if (byId.has(mId)) explicitSet.add(mId);
      }
      for (const child of allObjects) {
        if (child.groupId === obj.id) explicitSet.add(child.id);
      }
    }
  }

  const valuesText =
    values.length > 0
      ? values
          .map((v) => `- ${v.title}${v.body ? `: ${v.body}` : ""}`)
          .join("\n")
      : "(none set yet)";

  const explicitObjects = [...explicitSet]
    .map((id) => byId.get(id))
    .filter((o): o is CanvasObject => Boolean(o));

  const contextSummary =
    explicitObjects.length > 0
      ? explicitObjects
          .map((o) => `[${o.type}] ${o.title}${o.body ? `\n${o.body}` : ""}`)
          .join("\n\n")
      : "(no explicit objects attached)";

  const systemPrompt = [
    "You are a creative collaborator inside Riverrun, a spatial workspace for exploration.",
    "Respect the project's persistent values and build thoughtfully on the explicitly selected context.",
    "",
    "Project Values:",
    valuesText,
    "",
    "Selected Context:",
    contextSummary,
  ].join("\n");

  return {
    systemPrompt,
    contextSummary,
    snapshotIds: [...explicitSet],
  };
}

export function createApp(
  config: ServerConfig,
  store: WorkspaceStore,
  events: EventBus
): Hono {
  const app = new Hono();

  app.use(
    "/api/*",
    cors({
      origin: "*",
      allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: ["Content-Type", "Authorization"],
    })
  );

  // Optional simple household/plugin auth token (open in local dev when unset)
  app.use("/api/*", async (c, next) => {
    if (c.req.path === "/api/health") return next();
    if (!config.authToken) return next();

    const authHeader = c.req.header("authorization") ?? "";
    const bearer = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : "";
    const queryToken = c.req.query("token") ?? "";
    if (bearer !== config.authToken && queryToken !== config.authToken) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    return next();
  });

  app.get("/api/health", (c) =>
    c.json({
      ok: true,
      version: "0.1.0",
      providers: {
        openai: Boolean(config.openaiApiKey),
        gemini: Boolean(config.geminiApiKey),
      },
    })
  );

  app.get("/api/models", (c) => c.json(listConfiguredModels(config)));

  app.get("/api/projects", (c) => c.json(store.listProjects()));

  app.get("/api/workspace", (c) => {
    const requestedId = c.req.query("projectId");
    const projects = store.listProjects();
    const project = requestedId
      ? store.getProject(requestedId)
      : projects[0] ?? null;

    if (!project) {
      return c.json({ error: "Project not found" }, 404);
    }

    return c.json({
      project,
      actors: store.listActors(),
      objects: store.listObjects(project.id),
      assets: store.listAssets(project.id),
      messages: store.listMessages(project.id),
    });
  });

  app.get("/api/search", (c) => {
    const projectId =
      c.req.query("projectId") ?? store.listProjects()[0]?.id ?? "";
    const q = c.req.query("q") ?? "";
    if (!projectId) return c.json({ error: "Missing projectId" }, 400);
    return c.json(store.searchObjects(projectId, q));
  });

  app.get("/api/objects/:id", (c) => {
    const obj = store.getObject(c.req.param("id"));
    if (!obj) return c.json({ error: "Object not found" }, 404);
    return c.json(obj);
  });

  app.post("/api/objects", async (c) => {
    const body = await c.req.json();
    const parsed = CreateObjectInputSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: "Invalid object payload", issues: parsed.error.issues },
        400
      );
    }

    const obj = store.createObject(parsed.data);

    // Keep gallery memberIds synchronized when adding directly into a gallery
    if (obj.galleryId) {
      const gal = store.getObject(obj.galleryId);
      if (gal && gal.type === "gallery" && !gal.memberIds.includes(obj.id)) {
        store.updateObject(gal.id, { memberIds: [...gal.memberIds, obj.id] });
      }
    }

    events.emit({
      type: "object.created",
      projectId: obj.projectId,
      objectId: obj.id,
    });
    return c.json(obj, 201);
  });

  app.patch("/api/objects/:id", async (c) => {
    const body = await c.req.json();
    const parsed = UpdateObjectInputSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: "Invalid update payload", issues: parsed.error.issues },
        400
      );
    }

    const result = store.updateObject(c.req.param("id"), parsed.data);
    if (!result) return c.json({ error: "Object not found" }, 404);
    if ("conflict" in result) {
      return c.json(
        { error: "Version conflict", current: result.conflict },
        409
      );
    }

    events.emit({
      type: "object.updated",
      projectId: result.object.projectId,
      objectId: result.object.id,
    });
    return c.json(result.object);
  });

  app.delete("/api/objects/:id", (c) => {
    const id = c.req.param("id");
    const existing = store.getObject(id);
    if (!existing) return c.json({ error: "Object not found" }, 404);
    store.deleteObject(id);
    events.emit({
      type: "object.deleted",
      projectId: existing.projectId,
      objectId: id,
    });
    return c.json({ deleted: true, id });
  });

  app.post("/api/galleries/:galleryId/extract", async (c) => {
    const galleryId = c.req.param("galleryId");
    const gallery = store.getObject(galleryId);
    if (!gallery || gallery.type !== "gallery") {
      return c.json({ error: "Gallery not found" }, 404);
    }

    const body = await c.req.json();
    const parsed = ExtractFromGalleryInputSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: "Invalid extract payload", issues: parsed.error.issues },
        400
      );
    }

    const source = store.getObject(parsed.data.sourceDocumentId);
    if (!source) {
      return c.json({ error: "Source document not found" }, 404);
    }

    // Immutable asset reference + independent Document row with provenance
    const extracted = store.createObject({
      projectId: gallery.projectId,
      type: "document",
      documentKind: source.documentKind ?? (source.assetId ? "image" : "text"),
      title: source.title,
      body: source.body,
      assetId: source.assetId ?? null,
      groupId: parsed.data.groupId ?? null,
      galleryId: null,
      x: parsed.data.x ?? gallery.x + 310,
      y: parsed.data.y ?? gallery.y,
      w: source.w ?? 240,
      createdByActorId: parsed.data.actorId ?? "actor_calvin",
      acceptanceState: "accepted",
      finalized: false,
      provenance: {
        ...source.provenance,
        sourceDocumentId: source.id,
        sourceGalleryId: gallery.id,
      },
    });

    events.emit({
      type: "object.created",
      projectId: extracted.projectId,
      objectId: extracted.id,
    });
    return c.json(extracted, 201);
  });

  app.post("/api/assets", async (c) => {
    const formData = await c.req.formData();
    const projectId = String(formData.get("projectId") ?? "");
    const actorId = String(formData.get("actorId") ?? "actor_calvin");
    const file = formData.get("file");

    if (!projectId || !store.getProject(projectId)) {
      return c.json({ error: "Valid projectId is required" }, 400);
    }
    if (!(file instanceof File)) {
      return c.json({ error: "file field is required" }, 400);
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const mimeType = file.type || "application/octet-stream";
    const stored = await saveAssetBytes({
      blobsDir: config.blobsDir,
      thumbsDir: config.thumbsDir,
      bytes,
      mimeType,
    });

    const asset = store.insertAsset({
      id: stored.id,
      projectId,
      mimeType: stored.mimeType,
      fileName: file.name || "upload",
      byteSize: stored.byteSize,
      width: stored.width,
      height: stored.height,
      blobPath: stored.blobPath,
      thumbPath: stored.thumbPath,
      createdByActorId: actorId,
    });

    events.emit({ type: "asset.created", projectId, objectId: asset.id });
    return c.json({ asset }, 201);
  });

  app.get("/api/assets/:id/raw", (c) => {
    const file = store.getAssetFile(c.req.param("id"), "raw");
    if (!file || !fs.existsSync(file.filePath)) {
      return c.json({ error: "Asset not found" }, 404);
    }
    const bytes = fs.readFileSync(file.filePath);
    return new Response(bytes, {
      headers: {
        "Content-Type": file.mimeType,
        "Content-Disposition": "inline",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  });

  app.get("/api/assets/:id/thumb", (c) => {
    const file = store.getAssetFile(c.req.param("id"), "thumb");
    if (!file || !fs.existsSync(file.filePath)) {
      return c.json({ error: "Thumbnail not found" }, 404);
    }
    const bytes = fs.readFileSync(file.filePath);
    return new Response(bytes, {
      headers: {
        "Content-Type": file.mimeType,
        "Content-Disposition": "inline",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  });

  app.post("/api/generate/text", async (c) => {
    const body = await c.req.json();
    const parsed = GenerateTextInputSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: "Invalid generate/text payload", issues: parsed.error.issues },
        400
      );
    }

    const input = parsed.data;
    try {
      const model = resolveModel(config, input.modelId, "text");
      const { systemPrompt, snapshotIds } = buildContextPrompt(
        store,
        input.projectId,
        input.contextObjectIds
      );
      const text = await runTextGeneration(
        config,
        model,
        systemPrompt,
        input.prompt
      );

      const agentActorId =
        model.provider === "openai" ? "actor_openai" : "actor_gemini";

      let doc: CanvasObject | undefined;
      if (input.saveAsDocument) {
        doc = store.createObject({
          projectId: input.projectId,
          type: "document",
          documentKind: "text",
          title:
            input.title ??
            `${model.label} Draft`,
          body: text,
          x: input.x ?? 700,
          y: input.y ?? 140,
          w: 260,
          createdByActorId: agentActorId,
          acceptanceState: "proposed",
          finalized: false,
          provenance: {
            sourceConversationId: input.conversationId,
            contextObjectIds: snapshotIds,
            provider: model.provider,
            modelId: model.modelId,
            prompt: input.prompt,
          },
        });
        events.emit({
          type: "object.created",
          projectId: doc.projectId,
          objectId: doc.id,
        });
      }

      let message;
      if (input.conversationId) {
        store.insertMessage({
          conversationId: input.conversationId,
          actorId: input.actorId ?? "actor_calvin",
          role: "user",
          content: input.prompt,
          contextSnapshotIds: snapshotIds,
        });
        message = store.insertMessage({
          conversationId: input.conversationId,
          actorId: agentActorId,
          role: "assistant",
          content: text,
          provider: model.provider,
          modelId: model.modelId,
          contextSnapshotIds: snapshotIds,
          outputObjectIds: doc ? [doc.id] : [],
        });
        events.emit({
          type: "message.created",
          projectId: input.projectId,
          objectId: input.conversationId,
        });
      }

      return c.json({ document: doc, message, text, model });
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : String(err) },
        400
      );
    }
  });

  app.post("/api/generate/image", async (c) => {
    const body = await c.req.json();
    const parsed = GenerateImageInputSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: "Invalid generate/image payload", issues: parsed.error.issues },
        400
      );
    }

    const input = parsed.data;
    try {
      const model = resolveModel(config, input.modelId, "image");
      const { contextSummary, snapshotIds } = buildContextPrompt(
        store,
        input.projectId,
        input.contextObjectIds
      );
      const enrichedPrompt =
        snapshotIds.length > 0
          ? `${input.prompt}\n\nVisual/story context:\n${contextSummary}`
          : input.prompt;

      const generated = await runImageGeneration(
        config,
        model,
        enrichedPrompt,
        input.size
      );

      const agentActorId =
        model.provider === "openai" ? "actor_openai" : "actor_gemini";

      const stored = await saveAssetBytes({
        blobsDir: config.blobsDir,
        thumbsDir: config.thumbsDir,
        bytes: generated.bytes,
        mimeType: generated.mimeType,
      });

      const asset = store.insertAsset({
        id: stored.id,
        projectId: input.projectId,
        mimeType: stored.mimeType,
        fileName: `${model.provider}-${stored.id}.png`,
        byteSize: stored.byteSize,
        width: stored.width,
        height: stored.height,
        blobPath: stored.blobPath,
        thumbPath: stored.thumbPath,
        createdByActorId: agentActorId,
      });

      const doc = store.createObject({
        projectId: input.projectId,
        type: "document",
        documentKind: "image",
        title: input.title ?? `${model.label} Study`,
        body: input.prompt,
        assetId: asset.id,
        galleryId: input.targetGalleryId ?? null,
        x: input.x ?? 720,
        y: input.y ?? 220,
        w: 250,
        createdByActorId: agentActorId,
        acceptanceState: input.targetGalleryId ? "accepted" : "proposed",
        finalized: false,
        provenance: {
          sourceGalleryId: input.targetGalleryId,
          contextObjectIds: snapshotIds,
          provider: model.provider,
          modelId: model.modelId,
          prompt: input.prompt,
        },
      });

      if (input.targetGalleryId) {
        const gal = store.getObject(input.targetGalleryId);
        if (gal && gal.type === "gallery") {
          store.updateObject(gal.id, { memberIds: [...gal.memberIds, doc.id] });
        }
      }

      events.emit({
        type: "object.created",
        projectId: doc.projectId,
        objectId: doc.id,
      });

      return c.json({ document: doc, model }, 201);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : String(err) },
        400
      );
    }
  });

  app.post("/api/conversations/:id/messages", async (c) => {
    const conversationId = c.req.param("id");
    const conv = store.getObject(conversationId);
    if (!conv || conv.type !== "conversation") {
      return c.json({ error: "Conversation not found" }, 404);
    }

    const body = await c.req.json();
    const parsed = PostMessageInputSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: "Invalid message payload", issues: parsed.error.issues },
        400
      );
    }

    const input = parsed.data;
    const activeContextIds =
      input.contextObjectIds.length > 0
        ? input.contextObjectIds
        : conv.contextObjectIds;
    const { systemPrompt, contextSummary, snapshotIds } = buildContextPrompt(
      store,
      conv.projectId,
      activeContextIds
    );

    const userMessage = store.insertMessage({
      conversationId,
      actorId: input.actorId,
      role: "user",
      content: input.content,
      contextSnapshotIds: snapshotIds,
    });

    // Update conversation's pinned active context & selected model
    store.updateObject(conversationId, {
      contextObjectIds: activeContextIds,
      ...(input.invokeModelId ? { activeModelId: input.invokeModelId } : {}),
    });

    events.emit({
      type: "message.created",
      projectId: conv.projectId,
      objectId: conversationId,
    });

    if (!input.invokeModelId) {
      return c.json({ userMessage }, 201);
    }

    try {
      const model =
        listConfiguredModels(config).find(
          (m) => m.id === input.invokeModelId || m.modelId === input.invokeModelId
        ) ?? null;
      if (!model) {
        return c.json(
          { userMessage, invokeError: `Unknown model: ${input.invokeModelId}` },
          201
        );
      }

      const agentActorId =
        model.provider === "openai" ? "actor_openai" : "actor_gemini";

      if (model.capabilities.includes("image")) {
        const enrichedPrompt =
          snapshotIds.length > 0
            ? `${input.content}\n\nVisual/story context:\n${contextSummary}`
            : input.content;
        const generated = await runImageGeneration(config, model, enrichedPrompt);
        const stored = await saveAssetBytes({
          blobsDir: config.blobsDir,
          thumbsDir: config.thumbsDir,
          bytes: generated.bytes,
          mimeType: generated.mimeType,
        });
        const asset = store.insertAsset({
          id: stored.id,
          projectId: conv.projectId,
          mimeType: stored.mimeType,
          fileName: `${model.provider}-${stored.id}.png`,
          byteSize: stored.byteSize,
          width: stored.width,
          height: stored.height,
          blobPath: stored.blobPath,
          thumbPath: stored.thumbPath,
          createdByActorId: agentActorId,
        });
        const outputDocument = store.createObject({
          projectId: conv.projectId,
          type: "document",
          documentKind: "image",
          title: `${model.label} — ${conv.title}`,
          body: input.content,
          assetId: asset.id,
          x: conv.x + 290,
          y: conv.y,
          w: 250,
          createdByActorId: agentActorId,
          acceptanceState: "proposed",
          finalized: false,
          provenance: {
            sourceConversationId: conversationId,
            contextObjectIds: snapshotIds,
            provider: model.provider,
            modelId: model.modelId,
            prompt: input.content,
          },
        });
        const assistantMessage = store.insertMessage({
          conversationId,
          actorId: agentActorId,
          role: "assistant",
          content: `Generated illustration study using ${model.label} (${model.modelId}).`,
          provider: model.provider,
          modelId: model.modelId,
          contextSnapshotIds: snapshotIds,
          outputObjectIds: [outputDocument.id],
        });
        events.emit({
          type: "object.created",
          projectId: conv.projectId,
          objectId: outputDocument.id,
        });
        events.emit({
          type: "message.created",
          projectId: conv.projectId,
          objectId: conversationId,
        });
        return c.json(
          { userMessage, assistantMessage, outputDocument, model },
          201
        );
      }

      // Include recent conversation history so switching models mid-thread preserves context
      const history = store
        .listMessages(conv.projectId)
        .filter((m) => m.conversationId === conversationId)
        .slice(-12)
        .map((m) => `${m.role === "user" ? "Human" : `Assistant (${m.modelId ?? m.actorId})`}: ${m.content}`)
        .join("\n\n");

      const fullPrompt = history
        ? `Conversation so far:\n${history}\n\nRespond to the latest message.`
        : input.content;

      const reply = await runTextGeneration(config, model, systemPrompt, fullPrompt);

      let outputDocument: CanvasObject | undefined;
      if (input.saveAsDocument) {
        outputDocument = store.createObject({
          projectId: conv.projectId,
          type: "document",
          documentKind: "text",
          title: `${model.label} Draft — ${conv.title}`,
          body: reply,
          x: conv.x + 290,
          y: conv.y,
          w: 260,
          createdByActorId: agentActorId,
          acceptanceState: "proposed",
          finalized: false,
          provenance: {
            sourceConversationId: conversationId,
            contextObjectIds: snapshotIds,
            provider: model.provider,
            modelId: model.modelId,
            prompt: input.content,
          },
        });
        events.emit({
          type: "object.created",
          projectId: conv.projectId,
          objectId: outputDocument.id,
        });
      }

      const assistantMessage = store.insertMessage({
        conversationId,
        actorId: agentActorId,
        role: "assistant",
        content: reply,
        provider: model.provider,
        modelId: model.modelId,
        contextSnapshotIds: snapshotIds,
        outputObjectIds: outputDocument ? [outputDocument.id] : [],
      });
      events.emit({
        type: "message.created",
        projectId: conv.projectId,
        objectId: conversationId,
      });

      return c.json(
        { userMessage, assistantMessage, outputDocument, model },
        201
      );
    } catch (err) {
      return c.json(
        {
          userMessage,
          invokeError: err instanceof Error ? err.message : String(err),
        },
        201
      );
    }
  });

  app.get("/api/events", (c) => {
    const projectFilter = c.req.query("projectId");
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({
        event: "ping",
        data: JSON.stringify({
          type: "ping",
          timestamp: new Date().toISOString(),
        }),
      });

      const unsubscribe = events.subscribe(async (evt) => {
        if (projectFilter && evt.projectId && evt.projectId !== projectFilter) {
          return;
        }
        await stream.writeSSE({
          event: evt.type,
          data: JSON.stringify(evt),
        });
      });

      const keepAlive = setInterval(() => {
        void stream.writeSSE({
          event: "ping",
          data: JSON.stringify({
            type: "ping",
            timestamp: new Date().toISOString(),
          }),
        });
      }, 25000);

      stream.onAbort(() => {
        clearInterval(keepAlive);
        unsubscribe();
      });

      // Keep stream open until aborted
      await new Promise(() => {});
    });
  });

  return app;
}
