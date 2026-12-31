import React, { useMemo, useRef, useState } from "react";
import type {
  CanvasObject,
  ModelInfo,
  ObjectType,
  WorkspaceSnapshot,
} from "../src/index.js";
import { AssetImage } from "./AssetImage.js";
import { ObjectModal } from "./ObjectModal.js";
import "./RiverrunCanvas.css";

type ToolMode = "select" | "marquee" | "pan";

interface DragState {
  id: string;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  originX: number;
  originY: number;
  currentX: number;
  currentY: number;
  hasMoved: boolean;
  captured: boolean;
}

interface MarqueeState {
  startX: number;
  startY: number;
  currX: number;
  currY: number;
}

interface PanState {
  startClientX: number;
  startClientY: number;
  scrollLeft: number;
  scrollTop: number;
}

export interface RiverrunCanvasProps {
  snapshot: WorkspaceSnapshot | null;
  models: ModelInfo[];
  status: string;
  modeLabel?: string;
  canAttachContext?: boolean;
  canSendMessage?: boolean;
  onRefresh: () => Promise<void>;
  onCreateObject: (input: {
    type: ObjectType;
    title: string;
    body?: string;
    x?: number;
    y?: number;
    activeModelId?: string;
    contextObjectIds?: string[];
  }) => Promise<CanvasObject | null | void>;
  onMoveObject: (
    id: string,
    x: number,
    y: number,
    expectedVersion?: number
  ) => Promise<void>;
  onUpdateObject: (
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
  onDeleteObject?: (id: string) => Promise<void>;
  onExtractFromGallery: (
    galleryId: string,
    sourceDocumentId: string
  ) => Promise<void>;
  onGenerateWithModel: (
    model: ModelInfo,
    prompt: string,
    contextObjectIds: string[]
  ) => Promise<void>;
  onAttachToChat?: (objects: CanvasObject[]) => Promise<void>;
  onAskInChat?: (objects: CanvasObject[]) => Promise<void>;
  onSendMessage?: (
    conversationId: string,
    input: {
      content: string;
      invokeModelId?: string;
      contextObjectIds: string[];
      saveAsDocument?: boolean;
    }
  ) => Promise<void>;
  onDropFiles?: (files: File[], x: number, y: number) => Promise<void>;
  onUploadToGallery?: (galleryId: string, file: File) => Promise<void>;
  loadAssetData?: (
    assetId: string,
    variant: "thumb" | "raw"
  ) => Promise<string | null>;
  extraHeaderSlot?: React.ReactNode;
}

interface EdgeLine {
  key: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  active: boolean;
}

const CARD_SIZE = 220;

function objectRect(obj: CanvasObject): { x: number; y: number; w: number; h: number } {
  const w = obj.w ?? (obj.type === "group" ? 420 : CARD_SIZE);
  const h = obj.h ?? (obj.type === "group" ? 300 : CARD_SIZE);
  return { x: obj.x, y: obj.y, w, h };
}

function objectCenter(obj: CanvasObject): { x: number; y: number } {
  const r = objectRect(obj);
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

export function RiverrunCanvas({
  snapshot,
  models,
  status,
  modeLabel,
  canAttachContext = false,
  canSendMessage = false,
  onRefresh,
  onCreateObject,
  onMoveObject,
  onUpdateObject,
  onDeleteObject,
  onExtractFromGallery,
  onGenerateWithModel,
  onAttachToChat,
  onAskInChat,
  onSendMessage,
  onDropFiles,
  onUploadToGallery,
  loadAssetData,
  extraHeaderSlot,
}: RiverrunCanvasProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const justDraggedAtRef = useRef<number>(0);

  const [toolMode, setToolMode] = useState<ToolMode>("select");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [openObjectId, setOpenObjectId] = useState<string | null>(null);
  const [openKebabId, setOpenKebabId] = useState<string | null>(null);
  const [showNewMenu, setShowNewMenu] = useState(false);
  const [showGenMenu, setShowGenMenu] = useState(false);
  const [showAllLinks, setShowAllLinks] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [zoom, setZoom] = useState(1);
  const [activeModelId, setActiveModelId] = useState(
    models[0]?.id ?? "openai-text"
  );
  const [genPrompt, setGenPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [marquee, setMarquee] = useState<MarqueeState | null>(null);
  const [pan, setPan] = useState<PanState | null>(null);
  const [dropActive, setDropActive] = useState(false);

  const actorNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of snapshot?.actors ?? []) {
      map.set(a.id, a.name);
    }
    return map;
  }, [snapshot]);

  const byId = useMemo(
    () => new Map((snapshot?.objects ?? []).map((o) => [o.id, o])),
    [snapshot]
  );

  const canvasObjects = useMemo(
    () => (snapshot?.objects ?? []).filter((o) => !o.galleryId),
    [snapshot]
  );

  const groups = useMemo(
    () => canvasObjects.filter((o) => o.type === "group"),
    [canvasObjects]
  );

  const cards = useMemo(
    () => canvasObjects.filter((o) => o.type !== "group"),
    [canvasObjects]
  );

  const selectedObjects = useMemo(
    () =>
      selectedIds
        .map((id) => byId.get(id))
        .filter((o): o is CanvasObject => Boolean(o)),
    [selectedIds, byId]
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const isMatch = (obj: CanvasObject) => {
    if (!normalizedQuery) return true;
    return (
      obj.title.toLowerCase().includes(normalizedQuery) ||
      obj.body.toLowerCase().includes(normalizedQuery) ||
      obj.type.toLowerCase().includes(normalizedQuery)
    );
  };

  const renderCoords = (obj: CanvasObject) => {
    if (drag && drag.id === obj.id) {
      return { x: drag.currentX, y: drag.currentY };
    }
    return { x: obj.x, y: obj.y };
  };

  // Subtle Obsidian-style solid hairlines (no dashes, no loud colors)
  const edges: EdgeLine[] = useMemo(() => {
    const list: EdgeLine[] = [];
    const seen = new Set<string>();
    const visibleById = new Map<string, CanvasObject>(
      canvasObjects.map((o) => [
        o.id,
        drag && drag.id === o.id
          ? { ...o, x: drag.currentX, y: drag.currentY }
          : o,
      ])
    );

    const addEdge = (fromId: string, toId: string) => {
      if (fromId === toId) return;
      const key = fromId < toId ? `${fromId}:${toId}` : `${toId}:${fromId}`;
      if (seen.has(key)) return;
      const a = visibleById.get(fromId);
      const b = visibleById.get(toId);
      if (!a || !b) return;
      const active =
        selectedIds.includes(fromId) ||
        selectedIds.includes(toId) ||
        hoveredId === fromId ||
        hoveredId === toId;
      if (!showAllLinks && !active) return;
      seen.add(key);
      const p1 = objectCenter(a);
      const p2 = objectCenter(b);
      list.push({ key, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, active });
    };

    for (const obj of visibleById.values()) {
      if (obj.type === "conversation") {
        for (const ctxId of obj.contextObjectIds) addEdge(ctxId, obj.id);
      }
      if (obj.provenance?.sourceGalleryId)
        addEdge(obj.provenance.sourceGalleryId, obj.id);
      if (obj.provenance?.sourceDocumentId)
        addEdge(obj.provenance.sourceDocumentId, obj.id);
      if (obj.provenance?.sourceConversationId)
        addEdge(obj.provenance.sourceConversationId, obj.id);
    }
    return list;
  }, [canvasObjects, drag, showAllLinks, selectedIds, hoveredId]);

  const toggleSelect = (id: string, additive: boolean) => {
    setSelectedIds((prev) => {
      if (!additive) return [id];
      return prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
    });
  };

  const toCanvasCoords = (clientX: number, clientY: number) => {
    const vp = viewportRef.current;
    if (!vp) return { x: 0, y: 0 };
    const rect = vp.getBoundingClientRect();
    return {
      x: (clientX - rect.left + vp.scrollLeft) / zoom,
      y: (clientY - rect.top + vp.scrollTop) / zoom,
    };
  };

  const handleViewportPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    setOpenKebabId(null);
    setShowNewMenu(false);
    setShowGenMenu(false);

    if (toolMode === "pan") {
      const vp = viewportRef.current;
      if (!vp) return;
      setPan({
        startClientX: e.clientX,
        startClientY: e.clientY,
        scrollLeft: vp.scrollLeft,
        scrollTop: vp.scrollTop,
      });
      return;
    }

    const target = e.target as HTMLElement;
    const isBg =
      target === e.currentTarget || target.dataset.canvasBg === "true";

    if (toolMode === "marquee" && isBg) {
      const pt = toCanvasCoords(e.clientX, e.clientY);
      setMarquee({ startX: pt.x, startY: pt.y, currX: pt.x, currY: pt.y });
    }
  };

  const handleCardPointerDown = (e: React.PointerEvent, obj: CanvasObject) => {
    if (toolMode === "pan" || toolMode === "marquee") return;
    if ((e.target as HTMLElement).closest("button,input,select,textarea,label")) {
      return;
    }
    if (e.button !== 0) return;
    e.stopPropagation();

    setDrag({
      id: obj.id,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: obj.x,
      originY: obj.y,
      currentX: obj.x,
      currentY: obj.y,
      hasMoved: false,
      captured: false,
    });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (pan) {
      const vp = viewportRef.current;
      if (!vp) return;
      vp.scrollLeft = pan.scrollLeft - (e.clientX - pan.startClientX);
      vp.scrollTop = pan.scrollTop - (e.clientY - pan.startClientY);
      return;
    }

    if (marquee) {
      const pt = toCanvasCoords(e.clientX, e.clientY);
      setMarquee({ ...marquee, currX: pt.x, currY: pt.y });
      return;
    }

    if (!drag) return;
    const dx = (e.clientX - drag.startClientX) / zoom;
    const dy = (e.clientY - drag.startClientY) / zoom;
    const movedEnough = drag.hasMoved || Math.hypot(dx, dy) > 4;
    if (!movedEnough) return;

    if (!drag.captured) {
      try {
        (e.currentTarget as HTMLElement).setPointerCapture(drag.pointerId);
      } catch {
        // Ignore if pointer already released
      }
    }

    setDrag({
      ...drag,
      hasMoved: true,
      captured: true,
      currentX: Math.max(0, drag.originX + dx),
      currentY: Math.max(0, drag.originY + dy),
    });
  };

  const handlePointerUp = async () => {
    if (pan) {
      setPan(null);
      return;
    }

    if (marquee) {
      const minX = Math.min(marquee.startX, marquee.currX);
      const maxX = Math.max(marquee.startX, marquee.currX);
      const minY = Math.min(marquee.startY, marquee.currY);
      const maxY = Math.max(marquee.startY, marquee.currY);
      setMarquee(null);
      if (maxX - minX > 4 || maxY - minY > 4) {
        const hits = canvasObjects
          .filter((o) => {
            const r = objectRect(o);
            return r.x < maxX && r.x + r.w > minX && r.y < maxY && r.y + r.h > minY;
          })
          .map((o) => o.id);
        setSelectedIds(hits);
        justDraggedAtRef.current = Date.now();
      }
      return;
    }

    if (!drag) return;
    const finished = drag;
    setDrag(null);
    if (!finished.hasMoved) return;

    justDraggedAtRef.current = Date.now();
    const existing = byId.get(finished.id);
    await onMoveObject(
      finished.id,
      Math.round(finished.currentX),
      Math.round(finished.currentY),
      existing?.version
    );
  };

  const handleCardClick = (e: React.MouseEvent, obj: CanvasObject) => {
    if (toolMode === "pan") return;
    e.stopPropagation();
    setOpenKebabId(null);
    if (Date.now() - justDraggedAtRef.current < 160) return;
    toggleSelect(obj.id, e.shiftKey || e.metaKey || e.ctrlKey);
  };

  const handleBackgroundClick = (e: React.MouseEvent) => {
    if (Date.now() - justDraggedAtRef.current < 160) return;
    const target = e.target as HTMLElement;
    if (target === e.currentTarget || target.dataset.canvasBg === "true") {
      setSelectedIds([]);
      setOpenKebabId(null);
      setShowNewMenu(false);
      setShowGenMenu(false);
    }
  };

  const handleQuickCreate = async (type: ObjectType) => {
    setShowNewMenu(false);
    const labelMap: Record<ObjectType, string> = {
      value: "Untitled value",
      document: "Untitled note",
      gallery: "New gallery",
      conversation: "New conversation",
      group: "New group",
    };
    const vp = viewportRef.current;
    const baseX = vp ? Math.round((vp.scrollLeft + 160) / zoom) : 140;
    const baseY = vp ? Math.round((vp.scrollTop + 120) / zoom) : 140;
    const offset = (canvasObjects.length % 5) * 24;
    const created = await onCreateObject({
      type,
      title: labelMap[type],
      body: "",
      x: baseX + offset,
      y: baseY + offset,
      activeModelId: type === "conversation" ? activeModelId : undefined,
    });
    if (created && "id" in created) {
      setOpenObjectId(created.id);
    }
  };

  const handleStartConversationFromObject = async (
    seedObject: CanvasObject
  ): Promise<CanvasObject | null> => {
    const created = await onCreateObject({
      type: "conversation",
      title: `Chat · ${seedObject.title}`,
      body: "",
      x: seedObject.x + 260,
      y: seedObject.y,
      activeModelId,
      contextObjectIds: [seedObject.id],
    });
    if (created && "id" in created) return created;
    return null;
  };

  const handleGenerate = async () => {
    const model =
      models.find((m) => m.id === activeModelId) ?? models[0] ?? null;
    if (!model || !genPrompt.trim()) return;
    setBusy(true);
    try {
      await onGenerateWithModel(model, genPrompt.trim(), selectedIds);
      setGenPrompt("");
      setShowGenMenu(false);
    } finally {
      setBusy(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDropActive(false);
    if (!onDropFiles || e.dataTransfer.files.length === 0) return;
    const pt = toCanvasCoords(e.clientX, e.clientY);
    await onDropFiles(
      Array.from(e.dataTransfer.files),
      Math.round(Math.max(20, pt.x)),
      Math.round(Math.max(20, pt.y))
    );
  };

  const handleFileInputChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = "";
    if (!onDropFiles || files.length === 0) return;
    const vp = viewportRef.current;
    const x = vp ? Math.round((vp.scrollLeft + 180) / zoom) : 160;
    const y = vp ? Math.round((vp.scrollTop + 120) / zoom) : 120;
    await onDropFiles(files, x, y);
  };

  const openObject = openObjectId ? byId.get(openObjectId) ?? null : null;

  const galleryThumbs = (g: CanvasObject) => {
    const items = (snapshot?.objects ?? []).filter(
      (o) =>
        (o.galleryId === g.id || g.memberIds.includes(o.id)) &&
        o.asset?.mimeType?.startsWith("image/")
    );
    return items.slice(0, 4);
  };

  const latestMessage = (convId: string) => {
    const list = (snapshot?.messages ?? []).filter(
      (m) => m.conversationId === convId
    );
    return list[list.length - 1]?.content ?? "";
  };

  return (
    <div className="sj-shell">
      {/* Hidden shared upload input for images & PDFs */}
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*,application/pdf"
        multiple
        style={{ display: "none" }}
        onChange={(e) => void handleFileInputChange(e)}
      />

      {/* Minimal floating top header */}
      <div className="sj-topbar">
        <div className="sj-topbar-pill">
          <span className="sj-title">
            {snapshot?.project.name ?? "Riverrun"}
          </span>
          {modeLabel && <span className="sj-muted">{modeLabel}</span>}
        </div>

        <div className="sj-topbar-pill">
          {extraHeaderSlot}
          <button
            className="sj-btn ghost"
            style={{ padding: "3px 7px" }}
            onClick={() => void onRefresh()}
            title="Refresh workspace"
          >
            ↻
          </button>
        </div>
      </div>

      {status && (
        <div className="sj-status-toast">{status}</div>
      )}

      {/* Main canvas viewport */}
      <div
        ref={viewportRef}
        className={`sj-viewport mode-${toolMode} ${pan ? "is-panning" : ""} ${
          dropActive ? "drop-active" : ""
        }`}
        data-canvas-bg="true"
        onPointerDown={handleViewportPointerDown}
        onClick={handleBackgroundClick}
        onPointerMove={handlePointerMove}
        onPointerUp={() => void handlePointerUp()}
        onDragOver={(e) => {
          if (!onDropFiles) return;
          e.preventDefault();
          setDropActive(true);
        }}
        onDragLeave={() => setDropActive(false)}
        onDrop={(e) => void handleDrop(e)}
      >
        {dropActive && (
          <div className="sj-drop-hint">Drop images or PDFs to import</div>
        )}

        <div
          className="sj-canvas-scale"
          data-canvas-bg="true"
          style={{
            transform: `scale(${zoom})`,
            width: 1800 * zoom,
            height: 1200 * zoom,
          }}
        >
          <div
            className="sj-canvas"
            data-canvas-bg="true"
            onClick={handleBackgroundClick}
          >
            {/* Subtle Obsidian-style solid monochrome lines */}
            <svg className="sj-edges-layer">
              {edges.map((e) => (
                <line
                  key={e.key}
                  x1={e.x1}
                  y1={e.y1}
                  x2={e.x2}
                  y2={e.y2}
                  stroke={e.active ? "var(--sj-line-active)" : "var(--sj-line)"}
                  strokeWidth={e.active ? 1.25 : 1}
                />
              ))}
            </svg>

            {marquee && (
              <div
                className="sj-marquee-box"
                style={{
                  left: Math.min(marquee.startX, marquee.currX),
                  top: Math.min(marquee.startY, marquee.currY),
                  width: Math.abs(marquee.currX - marquee.startX),
                  height: Math.abs(marquee.currY - marquee.startY),
                }}
              />
            )}

            {/* Groups */}
            {groups.map((g) => {
              const pos = renderCoords(g);
              const selected = selectedIds.includes(g.id);
              const dimmed = normalizedQuery && !isMatch(g);
              return (
                <div
                  key={g.id}
                  className={`sj-group ${selected ? "selected" : ""} ${
                    dimmed ? "dimmed" : ""
                  }`}
                  style={{
                    left: pos.x,
                    top: pos.y,
                    width: g.w ?? 420,
                    height: g.h ?? 300,
                  }}
                  onPointerDown={(e) => handleCardPointerDown(e, g)}
                  onClick={(e) => handleCardClick(e, g)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setOpenObjectId(g.id);
                  }}
                  onMouseEnter={() => setHoveredId(g.id)}
                  onMouseLeave={() => setHoveredId(null)}
                >
                  <div className="sj-group-head">
                    <span className="sj-group-label">{g.title}</span>
                    <button
                      type="button"
                      className="sj-btn ghost"
                      style={{ padding: "2px 6px", fontSize: 11 }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenObjectId(g.id);
                      }}
                    >
                      Open
                    </button>
                  </div>
                </div>
              );
            })}

            {/* Rigid monochrome Are.na squares */}
            {cards.map((obj) => {
              const pos = renderCoords(obj);
              const selected = selectedIds.includes(obj.id);
              const dimmed = normalizedQuery && !isMatch(obj);
              const author =
                actorNames.get(obj.createdByActorId) ?? obj.createdByActorId;
              const isPdf =
                obj.documentKind === "pdf" ||
                obj.asset?.mimeType === "application/pdf";
              const isImage =
                !isPdf && Boolean(obj.asset?.mimeType?.startsWith("image/"));
              const kebabOpen = openKebabId === obj.id;
              const thumbs = obj.type === "gallery" ? galleryThumbs(obj) : [];

              return (
                <div
                  key={obj.id}
                  className={`sj-card-wrap ${selected ? "selected" : ""} ${
                    obj.acceptanceState === "proposed" ? "proposed" : ""
                  } ${dimmed ? "dimmed" : ""}`}
                  style={{ left: pos.x, top: pos.y }}
                  onPointerDown={(e) => handleCardPointerDown(e, obj)}
                  onClick={(e) => handleCardClick(e, obj)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setOpenObjectId(obj.id);
                  }}
                  onMouseEnter={() => setHoveredId(obj.id)}
                  onMouseLeave={() => setHoveredId(null)}
                >
                  <div className="sj-card-square">
                    {isImage && obj.asset && (
                      <AssetImage
                        asset={obj.asset}
                        alt={obj.title}
                        className="sj-card-image"
                        loadAssetData={loadAssetData}
                        fallbackLabel={obj.title}
                      />
                    )}

                    {isPdf && (
                      <div className="sj-card-pdf">
                        <div className="sj-pdf-sheet">PDF</div>
                        <span className="sj-subtle" style={{ maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {obj.asset?.fileName ?? obj.title}
                        </span>
                      </div>
                    )}

                    {obj.type === "gallery" && (
                      <div className="sj-gallery-grid-mini">
                        {[0, 1, 2, 3].map((idx) =>
                          thumbs[idx]?.asset ? (
                            <AssetImage
                              key={thumbs[idx].id}
                              asset={thumbs[idx].asset!}
                              alt={thumbs[idx].title}
                              loadAssetData={loadAssetData}
                            />
                          ) : (
                            <div key={idx} className="sj-gallery-grid-cell-empty" />
                          )
                        )}
                      </div>
                    )}

                    {!isImage && !isPdf && obj.type !== "gallery" && (
                      <div
                        className={`sj-card-text-preview ${
                          obj.type === "value" ? "is-value" : ""
                        }`}
                      >
                        {obj.type === "conversation"
                          ? latestMessage(obj.id) || obj.body || obj.title
                          : obj.body || obj.title}
                      </div>
                    )}

                    {/* Hover kebab button */}
                    <button
                      type="button"
                      className={`sj-kebab-btn ${kebabOpen ? "open" : ""}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenKebabId(kebabOpen ? null : obj.id);
                      }}
                      title="Actions"
                    >
                      ⋯
                    </button>

                    {kebabOpen && (
                      <div
                        className="sj-kebab-menu"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          className="sj-menu-item"
                          onClick={() => {
                            setOpenKebabId(null);
                            setOpenObjectId(obj.id);
                          }}
                        >
                          Open detail
                        </button>
                        <button
                          className="sj-menu-item"
                          onClick={() => {
                            setOpenKebabId(null);
                            toggleSelect(obj.id, true);
                          }}
                        >
                          {selected ? "Deselect" : "Select"}
                        </button>
                        {canAttachContext && onAttachToChat && (
                          <button
                            className="sj-menu-item"
                            onClick={() => {
                              setOpenKebabId(null);
                              void onAttachToChat([obj]);
                            }}
                          >
                            Attach to chat
                          </button>
                        )}
                        {obj.acceptanceState === "proposed" && (
                          <button
                            className="sj-menu-item"
                            onClick={() => {
                              setOpenKebabId(null);
                              void onUpdateObject(obj.id, {
                                acceptanceState: "accepted",
                                expectedVersion: obj.version,
                              });
                            }}
                          >
                            Accept proposal
                          </button>
                        )}
                        <button
                          className="sj-menu-item"
                          onClick={() => {
                            setOpenKebabId(null);
                            void onUpdateObject(obj.id, {
                              finalized: !obj.finalized,
                              expectedVersion: obj.version,
                            });
                          }}
                        >
                          {obj.finalized ? "Unfinalize" : "Mark finalized"}
                        </button>
                        {onDeleteObject && (
                          <button
                            className="sj-menu-item danger"
                            onClick={() => {
                              setOpenKebabId(null);
                              void onDeleteObject(obj.id);
                            }}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Sparse Are.na caption: Title left, Attribution right */}
                  <div className="sj-card-caption">
                    <span className="sj-card-caption-title">{obj.title}</span>
                    <span className="sj-card-caption-attr">
                      {obj.finalized ? "✓ " : ""}
                      {author}
                      {obj.acceptanceState === "proposed" ? " ·" : ""}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Contextual selection bar above bottom dock */}
      {selectedObjects.length > 0 && (
        <div className="sj-selection-float">
          <strong>{selectedObjects.length} selected</strong>
          {selectedObjects.length === 1 && (
            <button
              className="sj-btn ghost"
              onClick={() => setOpenObjectId(selectedObjects[0].id)}
            >
              Open
            </button>
          )}
          {canAttachContext && onAttachToChat && (
            <button
              className="sj-btn primary"
              onClick={() => void onAttachToChat(selectedObjects)}
            >
              Attach to chat
            </button>
          )}
          {canSendMessage && onAskInChat && (
            <button
              className="sj-btn"
              onClick={() => void onAskInChat(selectedObjects)}
            >
              Ask
            </button>
          )}
          <button className="sj-btn ghost" onClick={() => setSelectedIds([])}>
            ×
          </button>
        </div>
      )}

      {/* Figma-inspired bottom floating dock */}
      <div className="sj-dock">
        {/* Bottom-left: Search pill */}
        <div className="sj-dock-pill search">
          <span className="sj-muted" style={{ fontSize: 13 }}>⌕</span>
          <input
            className="sj-dock-search-input"
            placeholder="Search…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              className="sj-btn ghost"
              style={{ padding: "0 4px" }}
              onClick={() => setSearchQuery("")}
            >
              ×
            </button>
          )}
        </div>

        {/* Bottom-center: Mouse tools + expandable New (+) + Links + Generate */}
        <div className="sj-dock-pill">
          <button
            className={`sj-btn icon ${toolMode === "select" ? "active" : ""}`}
            onClick={() => setToolMode("select")}
            title="Select / Move"
          >
            ↖
          </button>
          <button
            className={`sj-btn icon ${toolMode === "marquee" ? "active" : ""}`}
            onClick={() => setToolMode("marquee")}
            title="Box select (multi-select)"
          >
            ⬚
          </button>
          <button
            className={`sj-btn icon ${toolMode === "pan" ? "active" : ""}`}
            onClick={() => setToolMode("pan")}
            title="Pan canvas"
          >
            ✋
          </button>

          <div className="sj-dock-divider" />

          <div style={{ position: "relative" }}>
            <button
              className={`sj-btn icon ${showNewMenu ? "active" : ""}`}
              onClick={() => {
                setShowNewMenu((v) => !v);
                setShowGenMenu(false);
              }}
              title="Add new object or upload"
              style={{ fontSize: 16, fontWeight: 400 }}
            >
              +
            </button>

            {showNewMenu && (
              <div className="sj-popover-up">
                <button
                  className="sj-menu-item"
                  onClick={() => void handleQuickCreate("value")}
                >
                  <span>Value</span>
                  <span className="sj-muted">north star</span>
                </button>
                <button
                  className="sj-menu-item"
                  onClick={() => void handleQuickCreate("document")}
                >
                  <span>Note / Text</span>
                  <span className="sj-muted">document</span>
                </button>
                {onDropFiles && (
                  <button
                    className="sj-menu-item"
                    onClick={() => {
                      setShowNewMenu(false);
                      uploadInputRef.current?.click();
                    }}
                  >
                    <span>Upload image / PDF</span>
                    <span className="sj-muted">file</span>
                  </button>
                )}
                <button
                  className="sj-menu-item"
                  onClick={() => void handleQuickCreate("gallery")}
                >
                  <span>Gallery</span>
                  <span className="sj-muted">collection</span>
                </button>
                <button
                  className="sj-menu-item"
                  onClick={() => void handleQuickCreate("group")}
                >
                  <span>Group</span>
                  <span className="sj-muted">frame</span>
                </button>
                <button
                  className="sj-menu-item"
                  onClick={() => void handleQuickCreate("conversation")}
                >
                  <span>Conversation</span>
                  <span className="sj-muted">chat</span>
                </button>
              </div>
            )}
          </div>

          <div className="sj-dock-divider" />

          <button
            className={`sj-btn ghost ${showAllLinks ? "active" : ""}`}
            style={{ borderRadius: 7, padding: "5px 8px" }}
            onClick={() => setShowAllLinks((v) => !v)}
            title="Show all graph links"
          >
            Links
          </button>

          <div style={{ position: "relative" }}>
            <button
              className={`sj-btn ghost ${showGenMenu ? "active" : ""}`}
              style={{ borderRadius: 7, padding: "5px 8px" }}
              onClick={() => {
                setShowGenMenu((v) => !v);
                setShowNewMenu(false);
              }}
              title="Generate draft or image with GPT / Gemini"
            >
              Generate
            </button>

            {showGenMenu && (
              <div className="sj-popover-up sj-gen-popover">
                <select
                  className="sj-select"
                  value={activeModelId}
                  onChange={(e) => setActiveModelId(e.target.value)}
                >
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} ({m.configured ? m.modelId : "no key"})
                    </option>
                  ))}
                </select>
                <textarea
                  className="sj-textarea"
                  rows={2}
                  placeholder={
                    selectedIds.length > 0
                      ? `Prompt using ${selectedIds.length} selected item(s)…`
                      : "Prompt selected GPT/Gemini model…"
                  }
                  value={genPrompt}
                  onChange={(e) => setGenPrompt(e.target.value)}
                />
                <button
                  className="sj-btn primary"
                  disabled={busy || !genPrompt.trim()}
                  onClick={() => void handleGenerate()}
                >
                  {busy ? "Generating…" : "Generate"}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Bottom-right: Zoom pill */}
        <div className="sj-dock-pill">
          <button
            className="sj-btn icon"
            onClick={() =>
              setZoom((z) => Math.max(0.4, Number((z - 0.1).toFixed(2))))
            }
            title="Zoom out"
          >
            −
          </button>
          <button
            className="sj-btn ghost"
            style={{ minWidth: 44, padding: "4px 4px", fontSize: 11.5 }}
            onClick={() => setZoom(1)}
            title="Reset zoom"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            className="sj-btn icon"
            onClick={() =>
              setZoom((z) => Math.min(1.8, Number((z + 0.1).toFixed(2))))
            }
            title="Zoom in"
          >
            +
          </button>
        </div>
      </div>

      {/* Full-screen split detail modal */}
      {openObject && snapshot && (
        <ObjectModal
          object={openObject}
          snapshot={snapshot}
          models={models}
          actorNames={actorNames}
          onClose={() => setOpenObjectId(null)}
          onUpdate={onUpdateObject}
          onDelete={onDeleteObject}
          onExtract={onExtractFromGallery}
          onOpenObject={(id) => setOpenObjectId(id)}
          onStartConversation={handleStartConversationFromObject}
          onSendMessage={onSendMessage}
          onUploadToGallery={onUploadToGallery}
          onAttachToChat={onAttachToChat}
          canAttachContext={canAttachContext}
          loadAssetData={loadAssetData}
        />
      )}
    </div>
  );
}
