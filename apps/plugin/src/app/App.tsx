import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  App as McpApp,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";
import type {
  CanvasObject,
  ModelInfo,
  ObjectType,
  WorkspaceSnapshot,
} from "@riverrun/shared";
import { RiverrunCanvas } from "../../../../packages/shared/ui/RiverrunCanvas";

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

export function App() {
  const appRef = useRef<McpApp | null>(null);
  const assetCacheRef = useRef<Map<string, string>>(new Map());
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [status, setStatus] = useState("Connecting…");
  const [canAttachContext, setCanAttachContext] = useState(false);
  const [canSendMessage, setCanSendMessage] = useState(false);

  const applyPayload = useCallback((raw: unknown) => {
    if (!raw || typeof raw !== "object") return;
    const data = raw as { snapshot?: WorkspaceSnapshot; models?: ModelInfo[] };
    if (data.snapshot) setSnapshot(data.snapshot);
    if (Array.isArray(data.models)) setModels(data.models);
  }, []);

  const callTool = useCallback(
    async (name: string, args: Record<string, unknown>) => {
      const app = appRef.current;
      if (!app) throw new Error("MCP host not connected");
      const res = await app.callServerTool({ name, arguments: args });
      if (res.isError) {
        const msg =
          res.content?.[0] && "text" in res.content[0]
            ? String(res.content[0].text)
            : `Tool ${name} failed`;
        throw new Error(msg);
      }
      return res;
    },
    []
  );

  const refresh = useCallback(async () => {
    if (!appRef.current) return;
    try {
      const res = await callTool("riverrun_app_get_workspace", {});
      applyPayload(res.structuredContent);
      setStatus("");
    } catch (err) {
      setStatus(`Sync error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [applyPayload, callTool]);

  useEffect(() => {
    const app = new McpApp({ name: "Riverrun", version: "0.1.0" }, {});
    appRef.current = app;

    app.ontoolinput = () => setStatus("Loading…");
    app.ontoolresult = (result) => {
      applyPayload(result.structuredContent);
      setStatus("");
    };
    app.onhostcontextchanged = (ctx) => {
      if (ctx.theme) applyDocumentTheme(ctx.theme);
      if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
    };

    app
      .connect()
      .then(() => {
        const ctx = app.getHostContext();
        if (ctx?.theme) applyDocumentTheme(ctx.theme);
        if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);

        const caps = app.getHostCapabilities() as Record<string, unknown> | undefined;
        setCanAttachContext(Boolean(caps?.updateModelContext));
        setCanSendMessage(Boolean(caps?.message));
        return refresh();
      })
      .catch((err) => {
        setStatus(`Connection error: ${err instanceof Error ? err.message : String(err)}`);
      });
  }, [applyPayload, refresh]);

  const loadAssetData = useCallback(
    async (assetId: string, variant: "thumb" | "raw"): Promise<string | null> => {
      const key = `${assetId}:${variant}`;
      const cached = assetCacheRef.current.get(key);
      if (cached) return cached;
      try {
        const res = await callTool("riverrun_app_get_asset_data", {
          assetId,
          variant,
        });
        const dataUri = (res.structuredContent as { dataUri?: string } | undefined)?.dataUri;
        if (dataUri) {
          assetCacheRef.current.set(key, dataUri);
          return dataUri;
        }
      } catch {
        // Leave fallback empty if fetch fails
      }
      return null;
    },
    [callTool]
  );

  const handleCreateObject = async (input: {
    type: ObjectType;
    title: string;
    body?: string;
    x?: number;
    y?: number;
    activeModelId?: string;
    contextObjectIds?: string[];
  }): Promise<CanvasObject | null> => {
    if (!snapshot) return null;
    try {
      const res = await callTool("riverrun_app_create_object", {
        projectId: snapshot.project.id,
        ...input,
      });
      const created = (res.structuredContent as { object?: CanvasObject } | undefined)?.object ?? null;
      await refresh();
      setStatus(`Created ${input.type}`);
      return created;
    } catch (err) {
      setStatus(`Create failed: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  };

  const handleMoveObject = async (
    id: string,
    x: number,
    y: number,
    expectedVersion?: number
  ) => {
    setSnapshot((prev) =>
      prev
        ? {
            ...prev,
            objects: prev.objects.map((o) =>
              o.id === id ? { ...o, x, y } : o
            ),
          }
        : prev
    );
    try {
      const res = await callTool("riverrun_app_move_object", {
        id,
        x,
        y,
        expectedVersion,
      });
      const updated = (res.structuredContent as { object?: CanvasObject } | undefined)?.object;
      if (updated) {
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                objects: prev.objects.map((o) =>
                  o.id === updated.id ? updated : o
                ),
              }
            : prev
        );
      }
      setStatus("");
    } catch (err) {
      setStatus(`Save error: ${err instanceof Error ? err.message : String(err)}`);
      await refresh();
    }
  };

  const handleUpdateObject = async (
    id: string,
    patch: {
      title?: string;
      body?: string;
      acceptanceState?: "accepted" | "proposed";
      finalized?: boolean;
      ordered?: boolean;
      memberIds?: string[];
      activeModelId?: string | null;
      contextObjectIds?: string[];
      expectedVersion?: number;
    }
  ) => {
    try {
      await callTool("riverrun_app_update_object", { id, ...patch });
      await refresh();
      setStatus("Saved");
    } catch (err) {
      setStatus(`Update failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleDeleteObject = async (id: string) => {
    try {
      await callTool("riverrun_app_delete_object", { id });
      await refresh();
      setStatus("Deleted");
    } catch (err) {
      setStatus(`Delete failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleExtract = async (galleryId: string, sourceDocumentId: string) => {
    try {
      await callTool("riverrun_app_extract_from_gallery", {
        galleryId,
        sourceDocumentId,
      });
      await refresh();
      setStatus("Extracted");
    } catch (err) {
      setStatus(`Extract failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleGenerate = async (
    model: ModelInfo,
    prompt: string,
    contextObjectIds: string[]
  ) => {
    if (!snapshot) return;
    setStatus(`Calling ${model.label}…`);
    try {
      const toolName = model.capabilities.includes("image")
        ? "riverrun_app_generate_image"
        : "riverrun_app_generate_text";
      await callTool(toolName, {
        projectId: snapshot.project.id,
        modelId: model.id,
        prompt,
        contextObjectIds,
      });
      await refresh();
      setStatus(`Generated with ${model.label}`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAttachToChat = async (selected: CanvasObject[]) => {
    const app = appRef.current;
    if (!app || !canAttachContext || !snapshot || selected.length === 0) return;
    const content = selected.map((obj) => ({
      type: "text" as const,
      text: `[Riverrun ${obj.type}] ${obj.title} (${obj.id})\n${obj.body || ""}`.trim(),
      _meta: {
        "com.google.antigravity/ui": {
          label: obj.title,
          description: `${obj.type} from ${snapshot.project.name}`,
          ...(selected.length > 1
            ? { group: { label: `Riverrun (${selected.length})` } }
            : {}),
        },
      },
    }));
    try {
      await app.updateModelContext({ content });
      setStatus(`Attached ${selected.length} to chat`);
    } catch (err) {
      setStatus(`Attach failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleAskInChat = async (selected: CanvasObject[]) => {
    const app = appRef.current;
    if (!app || !canSendMessage || !snapshot) return;
    await handleAttachToChat(selected);
    const names = selected.map((o) => `"${o.title}"`).join(", ");
    await app.sendMessage({
      role: "user",
      content: [
        {
          type: "text",
          text:
            selected.length > 0
              ? `Using the attached Riverrun context (${names}), help me explore the next step for "${snapshot.project.name}".`
              : `Help me explore ideas for "${snapshot.project.name}".`,
        },
      ],
    });
  };

  const handleSendMessage = async (
    conversationId: string,
    input: {
      content: string;
      invokeModelId?: string;
      contextObjectIds: string[];
      saveAsDocument?: boolean;
    }
  ) => {
    try {
      setStatus(input.invokeModelId ? "Sending…" : "Posting note…");
      const res = await callTool("riverrun_app_send_message", {
        conversationId,
        ...input,
      });
      await refresh();
      const payload = res.structuredContent as { invokeError?: string } | undefined;
      setStatus(payload?.invokeError ? `Note saved (${payload.invokeError})` : "Sent");
    } catch (err) {
      setStatus(`Message failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const uploadOne = async (
    file: File,
    opts: { galleryId?: string; x?: number; y?: number }
  ) => {
    if (!snapshot) return;
    if (file.size > 720 * 1024) {
      setStatus("Files > 700 KB: upload via the desktop app (MCP tool limit)");
      return;
    }
    const base64Data = await fileToBase64(file);
    await callTool("riverrun_app_upload_asset", {
      projectId: snapshot.project.id,
      fileName: file.name,
      mimeType: file.type || "application/octet-stream",
      base64Data,
      galleryId: opts.galleryId,
      x: opts.x,
      y: opts.y,
    });
  };

  const handleDropFiles = async (files: File[], x: number, y: number) => {
    if (!snapshot) return;
    setStatus(`Uploading ${files.length} file(s)…`);
    try {
      for (let i = 0; i < files.length; i++) {
        await uploadOne(files[i], { x: x + i * 24, y: y + i * 24 });
      }
      await refresh();
      setStatus(`Uploaded ${files.length} file(s)`);
    } catch (err) {
      setStatus(`Upload failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleUploadToGallery = async (galleryId: string, file: File) => {
    setStatus(`Uploading ${file.name}…`);
    try {
      await uploadOne(file, { galleryId });
      await refresh();
      setStatus(`Added ${file.name}`);
    } catch (err) {
      setStatus(`Upload failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <RiverrunCanvas
      snapshot={snapshot}
      models={models}
      status={status}
      modeLabel={canAttachContext ? "side pane" : "global"}
      canAttachContext={canAttachContext}
      canSendMessage={canSendMessage}
      onRefresh={refresh}
      onCreateObject={handleCreateObject}
      onMoveObject={handleMoveObject}
      onUpdateObject={handleUpdateObject}
      onDeleteObject={handleDeleteObject}
      onExtractFromGallery={handleExtract}
      onGenerateWithModel={handleGenerate}
      onAttachToChat={handleAttachToChat}
      onAskInChat={handleAskInChat}
      onSendMessage={handleSendMessage}
      onDropFiles={handleDropFiles}
      onUploadToGallery={handleUploadToGallery}
      loadAssetData={loadAssetData}
    />
  );
}
