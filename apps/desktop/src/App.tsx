import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  RiverrunClient,
  type ModelInfo,
  type ObjectType,
  type WorkspaceSnapshot,
} from "@riverrun/shared";
import { RiverrunCanvas } from "../../../packages/shared/ui/RiverrunCanvas";

const ENV_SERVER =
  (import.meta as { env?: Record<string, string> }).env?.VITE_RIVERRUN_SERVER_URL ??
  "http://localhost:4310";

export function App() {
  const [serverUrl, setServerUrl] = useState(
    () => localStorage.getItem("riverrun.serverUrl") || ENV_SERVER
  );
  const [authToken, setAuthToken] = useState(
    () => localStorage.getItem("riverrun.authToken") || ""
  );
  const [actorId, setActorId] = useState(
    () => localStorage.getItem("riverrun.actorId") || "actor_calvin"
  );
  const [showSettings, setShowSettings] = useState(false);

  const client = useMemo(
    () =>
      new RiverrunClient({
        baseUrl: serverUrl,
        authToken: authToken.trim() || undefined,
      }),
    [serverUrl, authToken]
  );

  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [status, setStatus] = useState("Connecting…");

  const load = useCallback(async () => {
    try {
      const [ws, ms] = await Promise.all([
        client.getWorkspace(),
        client.listModels(),
      ]);
      setSnapshot(ws);
      setModels(ms);
      setStatus(`Live · ${ws.objects.length} objects`);
    } catch (err) {
      setStatus(
        `Server unreachable (${serverUrl}): ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }, [client, serverUrl]);

  useEffect(() => {
    void load();
    const es = new EventSource(client.eventsUrl());
    const onUpdate = () => void load();
    es.addEventListener("object.created", onUpdate);
    es.addEventListener("object.updated", onUpdate);
    es.addEventListener("object.deleted", onUpdate);
    es.addEventListener("asset.created", onUpdate);
    es.addEventListener("message.created", onUpdate);
    return () => es.close();
  }, [client, load]);

  const handleCreateObject = async (input: {
    type: ObjectType;
    title: string;
    body?: string;
    x?: number;
    y?: number;
    activeModelId?: string;
    contextObjectIds?: string[];
  }) => {
    if (!snapshot) return null;
    const created = await client.createObject({
      projectId: snapshot.project.id,
      ...input,
      createdByActorId: actorId,
      acceptanceState: "accepted",
    });
    await load();
    setStatus(`Created ${input.type}`);
    return created;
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
            objects: prev.objects.map((o) => (o.id === id ? { ...o, x, y } : o)),
          }
        : prev
    );
    try {
      const updated = await client.updateObject(id, { x, y, expectedVersion });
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
      setStatus("Saved");
    } catch (err) {
      setStatus(`Save conflict: ${err instanceof Error ? err.message : String(err)}`);
      await load();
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
    await client.updateObject(id, patch);
    await load();
    setStatus("Updated");
  };

  const handleDeleteObject = async (id: string) => {
    await client.deleteObject(id);
    await load();
    setStatus("Deleted");
  };

  const handleExtract = async (galleryId: string, sourceDocumentId: string) => {
    await client.extractFromGallery(galleryId, { sourceDocumentId, actorId });
    await load();
    setStatus("Extracted reference onto canvas");
  };

  const handleGenerate = async (
    model: ModelInfo,
    prompt: string,
    contextObjectIds: string[]
  ) => {
    if (!snapshot) return;
    setStatus(`Calling ${model.label}…`);
    try {
      if (model.capabilities.includes("image")) {
        await client.generateImage({
          projectId: snapshot.project.id,
          modelId: model.id,
          prompt,
          contextObjectIds,
          actorId,
        });
      } else {
        await client.generateText({
          projectId: snapshot.project.id,
          modelId: model.id,
          prompt,
          contextObjectIds,
          actorId,
          saveAsDocument: true,
        });
      }
      await load();
      setStatus(`Created draft with ${model.label}`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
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
    setStatus(input.invokeModelId ? "Sending to model…" : "Posting note…");
    const res = await client.postMessage(conversationId, {
      actorId,
      content: input.content,
      invokeModelId: input.invokeModelId,
      contextObjectIds: input.contextObjectIds,
      saveAsDocument: Boolean(input.saveAsDocument),
    });
    await load();
    setStatus(res.invokeError ? `Note saved (${res.invokeError})` : "Message saved");
  };

  const handleDropFiles = async (files: File[], x: number, y: number) => {
    if (!snapshot) return;
    setStatus(`Uploading ${files.length} file(s)…`);
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const { asset } = await client.uploadAsset(
        snapshot.project.id,
        file,
        file.name,
        actorId
      );
      await client.createObject({
        projectId: snapshot.project.id,
        type: "document",
        documentKind: file.type.startsWith("image/")
          ? "image"
          : file.type === "application/pdf"
            ? "pdf"
            : "artifact",
        title: file.name,
        assetId: asset.id,
        x: x + i * 24,
        y: y + i * 24,
        createdByActorId: actorId,
        acceptanceState: "accepted",
      });
    }
    await load();
    setStatus(`Imported ${files.length} file(s)`);
  };

  const handleUploadToGallery = async (galleryId: string, file: File) => {
    if (!snapshot) return;
    setStatus(`Uploading ${file.name} to gallery…`);
    const { asset } = await client.uploadAsset(
      snapshot.project.id,
      file,
      file.name,
      actorId
    );
    await client.createObject({
      projectId: snapshot.project.id,
      type: "document",
      documentKind: file.type === "application/pdf" ? "pdf" : "image",
      title: file.name,
      assetId: asset.id,
      galleryId,
      createdByActorId: actorId,
      acceptanceState: "accepted",
      provenance: { sourceGalleryId: galleryId },
    });
    await load();
    setStatus(`Added ${file.name} to gallery`);
  };

  const saveSettings = () => {
    localStorage.setItem("riverrun.serverUrl", serverUrl.trim());
    localStorage.setItem("riverrun.authToken", authToken.trim());
    localStorage.setItem("riverrun.actorId", actorId);
    setShowSettings(false);
    void load();
  };

  const humanActors = (snapshot?.actors ?? []).filter((a) => a.kind === "human");

  return (
    <div style={{ width: "100vw", height: "100vh", position: "relative" }}>
      <RiverrunCanvas
        snapshot={snapshot}
        models={models}
        status={status}
        modeLabel="desktop"
        onRefresh={load}
        onCreateObject={handleCreateObject}
        onMoveObject={handleMoveObject}
        onUpdateObject={handleUpdateObject}
        onDeleteObject={handleDeleteObject}
        onExtractFromGallery={handleExtract}
        onGenerateWithModel={handleGenerate}
        onSendMessage={handleSendMessage}
        onDropFiles={handleDropFiles}
        onUploadToGallery={handleUploadToGallery}
        extraHeaderSlot={
          <>
            <select
              className="sj-select"
              value={actorId}
              onChange={(e) => {
                setActorId(e.target.value);
                localStorage.setItem("riverrun.actorId", e.target.value);
              }}
              title="Active collaborator"
            >
              {humanActors.map((a) => (
                <option key={a.id} value={a.id}>
                  As {a.name}
                </option>
              ))}
            </select>
            <button
              className="sj-btn"
              onClick={() => setShowSettings((v) => !v)}
            >
              Server
            </button>
          </>
        }
      />

      {showSettings && (
        <div
          className="sj-modal-backdrop"
          onClick={() => setShowSettings(false)}
        >
          <div
            style={{
              width: 420,
              margin: "auto",
              background: "var(--sj-surface)",
              border: "1px solid var(--sj-border)",
              padding: 20,
              display: "flex",
              flexDirection: "column",
              gap: 10,
              boxShadow: "0 20px 50px rgba(0,0,0,0.16)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong>Server connection</strong>
              <button className="sj-btn icon" onClick={() => setShowSettings(false)}>
                ×
              </button>
            </div>
            <label className="sj-subtle">
              Riverrun Server URL (localhost or Railway)
            </label>
            <input
              className="sj-input"
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
            />
            <label className="sj-subtle">
              Auth Token (optional in local dev)
            </label>
            <input
              className="sj-input"
              type="password"
              value={authToken}
              onChange={(e) => setAuthToken(e.target.value)}
            />
            <button className="sj-btn primary" onClick={saveSettings}>
              Save &amp; reconnect
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
