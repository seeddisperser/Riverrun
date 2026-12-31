import React, { useEffect, useMemo, useState } from "react";
import type {
  CanvasObject,
  ConversationMessage,
  ModelInfo,
  WorkspaceSnapshot,
} from "../src/index.js";
import { AssetImage } from "./AssetImage.js";

export interface ObjectModalProps {
  object: CanvasObject;
  snapshot: WorkspaceSnapshot;
  models: ModelInfo[];
  actorNames: Map<string, string>;
  onClose: () => void;
  onUpdate: (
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
  ) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
  onExtract: (galleryId: string, sourceDocumentId: string) => Promise<void>;
  onOpenObject: (id: string) => void;
  onStartConversation?: (seedObject: CanvasObject) => Promise<CanvasObject | null>;
  onSendMessage?: (
    conversationId: string,
    input: {
      content: string;
      invokeModelId?: string;
      contextObjectIds: string[];
      saveAsDocument?: boolean;
    }
  ) => Promise<void>;
  onUploadToGallery?: (galleryId: string, file: File) => Promise<void>;
  onAttachToChat?: (objects: CanvasObject[]) => Promise<void>;
  canAttachContext?: boolean;
  loadAssetData?: (assetId: string, variant: "thumb" | "raw") => Promise<string | null>;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

export function ObjectModal({
  object,
  snapshot,
  models,
  actorNames,
  onClose,
  onUpdate,
  onDelete,
  onExtract,
  onOpenObject,
  onStartConversation,
  onSendMessage,
  onUploadToGallery,
  onAttachToChat,
  canAttachContext = false,
  loadAssetData,
}: ObjectModalProps) {
  const [title, setTitle] = useState(object.title);
  const [body, setBody] = useState(object.body);
  const [sideTab, setSideTab] = useState<"connections" | "chat">(
    object.type === "conversation" ? "chat" : "connections"
  );
  const [msgText, setMsgText] = useState("");
  const [invokeModelId, setInvokeModelId] = useState<string>(
    object.activeModelId ?? models[0]?.id ?? ""
  );
  const [saveReplyAsDoc, setSaveReplyAsDoc] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setTitle(object.title);
    setBody(object.body);
    setSideTab(object.type === "conversation" ? "chat" : "connections");
    setInvokeModelId(object.activeModelId ?? models[0]?.id ?? "");
  }, [object.id, object.title, object.body, object.type, object.activeModelId, models]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const byId = useMemo(
    () => new Map(snapshot.objects.map((o) => [o.id, o])),
    [snapshot.objects]
  );

  const isPdf =
    object.documentKind === "pdf" ||
    object.asset?.mimeType === "application/pdf";

  const isImage =
    !isPdf && Boolean(object.asset?.mimeType?.startsWith("image/"));

  const galleryItems = useMemo(() => {
    if (object.type !== "gallery") return [];
    const seen = new Set<string>();
    const list: CanvasObject[] = [];
    for (const id of object.memberIds) {
      const item = byId.get(id);
      if (item && !seen.has(item.id)) {
        seen.add(item.id);
        list.push(item);
      }
    }
    for (const o of snapshot.objects) {
      if (o.galleryId === object.id && !seen.has(o.id)) {
        seen.add(o.id);
        list.push(o);
      }
    }
    return list;
  }, [object, snapshot.objects, byId]);

  const groupMembers = useMemo(() => {
    if (object.type !== "group") return [];
    const seen = new Set<string>();
    const list: CanvasObject[] = [];
    for (const id of object.memberIds) {
      const item = byId.get(id);
      if (item && !seen.has(item.id)) {
        seen.add(item.id);
        list.push(item);
      }
    }
    for (const o of snapshot.objects) {
      if (o.groupId === object.id && !seen.has(o.id)) {
        seen.add(o.id);
        list.push(o);
      }
    }
    return list;
  }, [object, snapshot.objects, byId]);

  const linkedConversations = useMemo(() => {
    if (object.type === "conversation") return [object];
    return snapshot.objects.filter(
      (o) =>
        o.type === "conversation" && o.contextObjectIds.includes(object.id)
    );
  }, [object, snapshot.objects]);

  const activeConversation =
    object.type === "conversation" ? object : linkedConversations[0] ?? null;

  const convMessages: ConversationMessage[] = useMemo(() => {
    if (!activeConversation) return [];
    return snapshot.messages.filter(
      (m) => m.conversationId === activeConversation.id
    );
  }, [activeConversation, snapshot.messages]);

  const prov = object.provenance ?? {};
  const backlinks = useMemo(() => {
    const refs: Array<{ id: string; label: string; kind: string }> = [];
    const add = (id: string | undefined | null, kind: string) => {
      if (!id || id === object.id) return;
      const target = byId.get(id);
      if (target && !refs.some((r) => r.id === id)) {
        refs.push({ id: target.id, label: target.title, kind });
      }
    };
    add(prov.sourceGalleryId, "gallery");
    add(prov.sourceDocumentId, "source");
    add(prov.sourceConversationId, "conversation");
    add(object.groupId, "group");
    for (const c of linkedConversations) {
      if (c.id !== object.id) add(c.id, "conversation");
    }
    if (object.type === "conversation") {
      for (const cid of object.contextObjectIds) add(cid, "context");
    }
    // Also surface any document derived from this object
    for (const o of snapshot.objects) {
      if (
        o.provenance?.sourceDocumentId === object.id ||
        o.provenance?.sourceGalleryId === object.id ||
        o.provenance?.sourceConversationId === object.id
      ) {
        add(o.id, "derived");
      }
    }
    return refs;
  }, [object, prov, byId, linkedConversations, snapshot.objects]);

  const availableContextChoices = useMemo(() => {
    if (!activeConversation) return [];
    return snapshot.objects.filter(
      (o) =>
        o.id !== activeConversation.id &&
        !o.galleryId &&
        !activeConversation.contextObjectIds.includes(o.id)
    );
  }, [snapshot.objects, activeConversation]);

  const dirty = title !== object.title || body !== object.body;

  const saveEdits = async () => {
    if (!dirty) return;
    setBusy(true);
    try {
      await onUpdate(object.id, {
        title: title.trim() || object.title,
        body,
        expectedVersion: object.version,
      });
    } finally {
      setBusy(false);
    }
  };

  const moveMember = async (index: number, delta: -1 | 1) => {
    const ids = groupMembers.map((m) => m.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    await onUpdate(object.id, {
      memberIds: ids,
      ordered: true,
      expectedVersion: object.version,
    });
  };

  const sendConvMessage = async () => {
    if (!onSendMessage || !msgText.trim()) return;
    setBusy(true);
    try {
      let targetConv: CanvasObject | null = activeConversation;
      if (!targetConv && onStartConversation) {
        targetConv = await onStartConversation(object);
      }
      if (!targetConv) return;
      await onSendMessage(targetConv.id, {
        content: msgText.trim(),
        invokeModelId: invokeModelId || undefined,
        contextObjectIds: targetConv.contextObjectIds,
        saveAsDocument: saveReplyAsDoc,
      });
      setMsgText("");
    } finally {
      setBusy(false);
    }
  };

  const authorName =
    actorNames.get(object.createdByActorId) ?? object.createdByActorId;

  return (
    <div className="sj-modal-backdrop" onClick={onClose}>
      <div className="sj-modal-split" onClick={(e) => e.stopPropagation()}>
        {/* LEFT / CENTER — expansive content area + bottom backlinks */}
        <div className="sj-modal-main">
          <div
            className={`sj-modal-content ${
              object.type === "gallery" || object.type === "group" || isPdf
                ? "top-align"
                : ""
            }`}
          >
            {isImage && object.asset && (
              <AssetImage
                asset={object.asset}
                alt={object.title}
                className="sj-modal-image"
                variant="raw"
                loadAssetData={loadAssetData}
              />
            )}

            {isPdf && object.asset && (
              <div style={{ display: "flex", flexDirection: "column", gap: 10, height: "100%", width: "100%" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span className="sj-subtle">{object.asset.fileName}</span>
                  <a
                    className="sj-btn"
                    href={object.asset.url}
                    target="_blank"
                    rel="noreferrer"
                    style={{ textDecoration: "none" }}
                  >
                    Open PDF ↗
                  </a>
                </div>
                <iframe
                  className="sj-modal-pdf-frame"
                  src={object.asset.url}
                  title={object.title}
                />
              </div>
            )}

            {!isImage && !isPdf && object.type !== "gallery" && object.type !== "group" && (
              <textarea
                className="sj-modal-text-editor"
                value={body}
                placeholder="Start writing…"
                onChange={(e) => setBody(e.target.value)}
                onBlur={() => {
                  if (dirty) void saveEdits();
                }}
              />
            )}

            {object.type === "gallery" && (
              <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 16 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span className="sj-subtle">
                    {galleryItems.length} item(s) · quarantined until extracted
                  </span>
                  {onUploadToGallery && (
                    <label className="sj-btn" style={{ cursor: "pointer" }}>
                      + Upload image / PDF
                      <input
                        type="file"
                        accept="image/*,application/pdf"
                        style={{ display: "none" }}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void onUploadToGallery(object.id, file);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  )}
                </div>

                <div className="sj-gallery-grid">
                  {galleryItems.map((item) => {
                    const itemIsPdf =
                      item.documentKind === "pdf" ||
                      item.asset?.mimeType === "application/pdf";
                    return (
                      <div key={item.id} className="sj-gallery-item">
                        <div
                          className="sj-gallery-square"
                          style={{ cursor: "pointer" }}
                          onClick={() => onOpenObject(item.id)}
                        >
                          {itemIsPdf ? (
                            <div className="sj-pdf-sheet">PDF</div>
                          ) : item.asset ? (
                            <AssetImage
                              asset={item.asset}
                              alt={item.title}
                              loadAssetData={loadAssetData}
                            />
                          ) : (
                            <div className="sj-card-text-preview" style={{ fontSize: 11 }}>
                              {item.body || item.title}
                            </div>
                          )}
                        </div>
                        <div className="sj-card-caption">
                          <span className="sj-card-caption-title">{item.title}</span>
                          <span className="sj-card-caption-attr">
                            {actorNames.get(item.createdByActorId) ?? ""}
                          </span>
                        </div>
                        <button
                          className="sj-btn"
                          onClick={() => void onExtract(object.id, item.id)}
                        >
                          Extract to canvas
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {object.type === "group" && (
              <div className="sj-sequence-list">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                  <span className="sj-subtle">{groupMembers.length} member(s)</span>
                  <button
                    className={`sj-btn ${object.ordered ? "active" : ""}`}
                    onClick={() =>
                      void onUpdate(object.id, {
                        ordered: !object.ordered,
                        memberIds: groupMembers.map((m) => m.id),
                        expectedVersion: object.version,
                      })
                    }
                  >
                    {object.ordered ? "Ordered sequence" : "Enable ordering"}
                  </button>
                </div>
                {groupMembers.map((m, idx) => (
                  <div key={m.id} className="sj-sequence-row">
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      {object.ordered && (
                        <span className="sj-muted" style={{ width: 18 }}>
                          {idx + 1}
                        </span>
                      )}
                      <button
                        className="sj-btn ghost"
                        style={{ padding: "2px 4px", fontWeight: 500 }}
                        onClick={() => onOpenObject(m.id)}
                      >
                        {m.title}
                      </button>
                    </div>
                    {object.ordered && (
                      <div style={{ display: "flex", gap: 4 }}>
                        <button
                          className="sj-btn icon"
                          disabled={idx === 0}
                          onClick={() => void moveMember(idx, -1)}
                        >
                          ↑
                        </button>
                        <button
                          className="sj-btn icon"
                          disabled={idx === groupMembers.length - 1}
                          onClick={() => void moveMember(idx, 1)}
                        >
                          ↓
                        </button>
                      </div>
                    )}
                  </div>
                ))}
                {groupMembers.length === 0 && (
                  <div className="sj-muted">No items grouped yet.</div>
                )}
              </div>
            )}
          </div>

          {/* Bottom Backlinks & References strip */}
          <div className="sj-modal-backlinks">
            <div className="sj-modal-backlinks-label">
              Backlinks &amp; references ({backlinks.length})
            </div>
            {backlinks.length > 0 ? (
              <div className="sj-backlinks-list">
                {backlinks.map((ref) => (
                  <button
                    key={ref.id}
                    className="sj-btn"
                    onClick={() => onOpenObject(ref.id)}
                  >
                    {ref.label} <span className="sj-muted">· {ref.kind}</span>
                  </button>
                ))}
              </div>
            ) : (
              <span className="sj-muted">No references linked yet.</span>
            )}
          </div>
        </div>

        {/* RIGHT SIDEBAR — metadata, controls, connections & chat */}
        <aside className="sj-modal-side">
          <div className="sj-side-top">
            <button className="sj-btn icon" onClick={onClose} title="Close (Esc)">
              ×
            </button>
          </div>

          <div className="sj-side-meta">
            <input
              className="sj-input"
              style={{ fontSize: 15, fontWeight: 600, border: "none", padding: 0, background: "transparent" }}
              value={title}
              placeholder="Untitled"
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => {
                if (dirty) void saveEdits();
              }}
            />

            {(isImage || isPdf || object.type === "gallery" || object.type === "group") && (
              <textarea
                className="sj-textarea"
                rows={2}
                style={{ fontSize: 12, border: "none", padding: 0, background: "transparent", resize: "none", color: "var(--sj-text-muted)" }}
                value={body}
                placeholder="No description"
                onChange={(e) => setBody(e.target.value)}
                onBlur={() => {
                  if (dirty) void saveEdits();
                }}
              />
            )}

            <div className="sj-meta-table">
              <span className="sj-meta-key">Added</span>
              <span className="sj-meta-val">{formatDate(object.createdAt)}</span>
              <span className="sj-meta-key">By</span>
              <span className="sj-meta-val">{authorName}</span>
              <span className="sj-meta-key">Kind</span>
              <span className="sj-meta-val">
                {object.type === "document"
                  ? object.documentKind ?? "text"
                  : object.type}
              </span>
              {object.asset?.width && object.asset?.height && (
                <>
                  <span className="sj-meta-key">Dimensions</span>
                  <span className="sj-meta-val">
                    {object.asset.width} × {object.asset.height}
                  </span>
                </>
              )}
              {prov.modelId && (
                <>
                  <span className="sj-meta-key">Model</span>
                  <span className="sj-meta-val">{prov.modelId}</span>
                </>
              )}
              <span className="sj-meta-key">State</span>
              <span className="sj-meta-val">
                {object.finalized ? "finalized" : object.acceptanceState}
              </span>
            </div>

            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", paddingTop: 4 }}>
              {dirty && (
                <button
                  className="sj-btn primary"
                  disabled={busy}
                  onClick={() => void saveEdits()}
                >
                  Save
                </button>
              )}
              {object.acceptanceState === "proposed" && (
                <button
                  className="sj-btn primary"
                  onClick={() =>
                    void onUpdate(object.id, {
                      acceptanceState: "accepted",
                      expectedVersion: object.version,
                    })
                  }
                >
                  Accept
                </button>
              )}
              <button
                className={`sj-btn ${object.finalized ? "active" : ""}`}
                onClick={() =>
                  void onUpdate(object.id, {
                    finalized: !object.finalized,
                    expectedVersion: object.version,
                  })
                }
              >
                {object.finalized ? "Finalized" : "Finalize"}
              </button>
              {canAttachContext && onAttachToChat && (
                <button
                  className="sj-btn"
                  onClick={() => void onAttachToChat([object])}
                >
                  Attach to chat
                </button>
              )}
              {onDelete && (
                <button
                  className="sj-btn ghost"
                  style={{ color: "#8f2d2d" }}
                  onClick={() => {
                    void onDelete(object.id);
                    onClose();
                  }}
                >
                  Delete
                </button>
              )}
            </div>
          </div>

          <div className="sj-side-tabs">
            <button
              className={`sj-side-tab ${sideTab === "connections" ? "active" : ""}`}
              onClick={() => setSideTab("connections")}
            >
              Connections {backlinks.length > 0 ? `· ${backlinks.length}` : ""}
            </button>
            <button
              className={`sj-side-tab ${sideTab === "chat" ? "active" : ""}`}
              onClick={() => setSideTab("chat")}
            >
              Chat {convMessages.length > 0 ? `· ${convMessages.length}` : ""}
            </button>
          </div>

          {sideTab === "connections" ? (
            <div className="sj-side-panel">
              {prov.prompt && (
                <div className="sj-subtle" style={{ paddingBottom: 6, borderBottom: "1px solid var(--sj-border)" }}>
                  Prompt: “{prov.prompt}”
                </div>
              )}
              {backlinks.length > 0 ? (
                backlinks.map((ref) => (
                  <button
                    key={ref.id}
                    className="sj-conn-row"
                    onClick={() => onOpenObject(ref.id)}
                  >
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {ref.label}
                    </span>
                    <span className="sj-muted">{ref.kind}</span>
                  </button>
                ))
              ) : (
                <div className="sj-muted">No connections yet.</div>
              )}

              {activeConversation && availableContextChoices.length > 0 && (
                <select
                  className="sj-select"
                  value=""
                  onChange={(e) => {
                    if (!e.target.value) return;
                    void onUpdate(activeConversation.id, {
                      contextObjectIds: [
                        ...activeConversation.contextObjectIds,
                        e.target.value,
                      ],
                      expectedVersion: activeConversation.version,
                    });
                  }}
                >
                  <option value="">+ Connect context object…</option>
                  {availableContextChoices.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.title}
                    </option>
                  ))}
                </select>
              )}
            </div>
          ) : (
            <div className="sj-side-panel">
              <div className="sj-messages">
                {convMessages.length > 0 ? (
                  convMessages.map((m) => (
                    <div key={m.id} className={`sj-msg ${m.role}`}>
                      <div className="sj-msg-meta">
                        <span>
                          {actorNames.get(m.actorId) ?? m.actorId}
                          {m.modelId ? ` · ${m.modelId}` : ""}
                        </span>
                      </div>
                      <div>{m.content}</div>
                      {m.outputObjectIds.length > 0 && (
                        <div style={{ display: "flex", gap: 4, marginTop: 6, flexWrap: "wrap" }}>
                          {m.outputObjectIds.map((oid) => (
                            <button
                              key={oid}
                              className="sj-btn"
                              onClick={() => onOpenObject(oid)}
                            >
                              {byId.get(oid)?.title ?? oid}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                ) : (
                  <div className="sj-muted">
                    {activeConversation
                      ? "No messages yet."
                      : "Start a chat attached to this item using GPT or Gemini."}
                  </div>
                )}
              </div>

              {onSendMessage ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 6, borderTop: "1px solid var(--sj-border)", paddingTop: 10 }}>
                  <select
                    className="sj-select"
                    value={invokeModelId}
                    onChange={(e) => setInvokeModelId(e.target.value)}
                  >
                    <option value="">Note only (no model)</option>
                    {models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} ({m.configured ? m.modelId : "no key"})
                      </option>
                    ))}
                  </select>
                  {invokeModelId && (
                    <label className="sj-muted" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                      <input
                        type="checkbox"
                        checked={saveReplyAsDoc}
                        onChange={(e) => setSaveReplyAsDoc(e.target.checked)}
                      />
                      Save output to canvas
                    </label>
                  )}
                  <textarea
                    className="sj-textarea"
                    rows={2}
                    placeholder="Ask or discuss…"
                    value={msgText}
                    onChange={(e) => setMsgText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void sendConvMessage();
                      }
                    }}
                  />
                  <button
                    className="sj-btn primary"
                    disabled={busy || !msgText.trim()}
                    onClick={() => void sendConvMessage()}
                  >
                    {activeConversation ? "Send" : "Start chat & send"}
                  </button>
                </div>
              ) : (
                <div className="sj-muted">
                  Use <strong>Attach to chat</strong> above to discuss in Antigravity chat.
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
