import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import Database from "better-sqlite3";
import type {
  Actor,
  Asset,
  CanvasObject,
  ConversationMessage,
  Project,
  Provenance,
} from "@riverrun/shared";

export class WorkspaceStore {
  public readonly db: Database.Database;

  constructor(
    dbPath: string,
    private readonly publicBaseUrl: string,
    private readonly authToken?: string
  ) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS actors (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('human', 'agent')),
        name TEXT NOT NULL,
        provider TEXT,
        model_id TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS assets (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        mime_type TEXT NOT NULL,
        file_name TEXT NOT NULL,
        byte_size INTEGER NOT NULL,
        width INTEGER,
        height INTEGER,
        blob_path TEXT NOT NULL,
        thumb_path TEXT NOT NULL,
        created_by_actor_id TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS objects (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL DEFAULT '',
        document_kind TEXT,
        asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
        member_ids_json TEXT NOT NULL DEFAULT '[]',
        ordered INTEGER NOT NULL DEFAULT 0,
        group_id TEXT,
        gallery_id TEXT,
        active_model_id TEXT,
        context_object_ids_json TEXT NOT NULL DEFAULT '[]',
        x REAL NOT NULL DEFAULT 0,
        y REAL NOT NULL DEFAULT 0,
        w REAL,
        h REAL,
        created_by_actor_id TEXT NOT NULL,
        acceptance_state TEXT NOT NULL DEFAULT 'accepted',
        finalized INTEGER NOT NULL DEFAULT 0,
        provenance_json TEXT NOT NULL DEFAULT '{}',
        version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_objects_project ON objects(project_id);
      CREATE INDEX IF NOT EXISTS idx_objects_gallery ON objects(gallery_id);
      CREATE INDEX IF NOT EXISTS idx_objects_group ON objects(group_id);

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES objects(id) ON DELETE CASCADE,
        actor_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        model_id TEXT,
        provider TEXT,
        context_snapshot_ids_json TEXT NOT NULL DEFAULT '[]',
        output_object_ids_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id);
    `);
  }

  private assetUrls(id: string): { url: string; thumbnailUrl: string } {
    const tokenQuery = this.authToken
      ? `?token=${encodeURIComponent(this.authToken)}`
      : "";
    return {
      url: `${this.publicBaseUrl}/api/assets/${encodeURIComponent(id)}/raw${tokenQuery}`,
      thumbnailUrl: `${this.publicBaseUrl}/api/assets/${encodeURIComponent(id)}/thumb${tokenQuery}`,
    };
  }

  private mapAsset(row: Record<string, unknown>): Asset {
    const id = String(row.id);
    const urls = this.assetUrls(id);
    return {
      id,
      projectId: String(row.project_id),
      mimeType: String(row.mime_type),
      fileName: String(row.file_name),
      byteSize: Number(row.byte_size),
      width: row.width == null ? null : Number(row.width),
      height: row.height == null ? null : Number(row.height),
      url: urls.url,
      thumbnailUrl: urls.thumbnailUrl,
      createdByActorId: String(row.created_by_actor_id),
      createdAt: String(row.created_at),
    };
  }

  private mapObject(
    row: Record<string, unknown>,
    assetMap?: Map<string, Asset>
  ): CanvasObject {
    const assetId = row.asset_id == null ? null : String(row.asset_id);
    return {
      id: String(row.id),
      projectId: String(row.project_id),
      type: String(row.type) as CanvasObject["type"],
      title: String(row.title),
      body: String(row.body ?? ""),
      documentKind:
        row.document_kind == null
          ? null
          : (String(row.document_kind) as CanvasObject["documentKind"]),
      assetId,
      asset: assetId ? assetMap?.get(assetId) ?? this.getAsset(assetId) : null,
      memberIds: JSON.parse(String(row.member_ids_json ?? "[]")),
      ordered: Boolean(row.ordered),
      groupId: row.group_id == null ? null : String(row.group_id),
      galleryId: row.gallery_id == null ? null : String(row.gallery_id),
      activeModelId:
        row.active_model_id == null ? null : String(row.active_model_id),
      contextObjectIds: JSON.parse(
        String(row.context_object_ids_json ?? "[]")
      ),
      x: Number(row.x),
      y: Number(row.y),
      w: row.w == null ? null : Number(row.w),
      h: row.h == null ? null : Number(row.h),
      createdByActorId: String(row.created_by_actor_id),
      acceptanceState: String(
        row.acceptance_state
      ) as CanvasObject["acceptanceState"],
      finalized: Boolean(row.finalized),
      provenance: JSON.parse(String(row.provenance_json ?? "{}")) as Provenance,
      version: Number(row.version),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapMessage(row: Record<string, unknown>): ConversationMessage {
    return {
      id: String(row.id),
      conversationId: String(row.conversation_id),
      actorId: String(row.actor_id),
      role: String(row.role) as ConversationMessage["role"],
      content: String(row.content),
      modelId: row.model_id == null ? null : String(row.model_id),
      provider:
        row.provider == null
          ? null
          : (String(row.provider) as ConversationMessage["provider"]),
      contextSnapshotIds: JSON.parse(
        String(row.context_snapshot_ids_json ?? "[]")
      ),
      outputObjectIds: JSON.parse(String(row.output_object_ids_json ?? "[]")),
      createdAt: String(row.created_at),
    };
  }

  listProjects(): Project[] {
    const rows = this.db
      .prepare("SELECT * FROM projects ORDER BY updated_at DESC")
      .all() as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      description: String(r.description ?? ""),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  getProject(id: string): Project | null {
    const row = this.db
      .prepare("SELECT * FROM projects WHERE id = ?")
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      name: String(row.name),
      description: String(row.description ?? ""),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  createProject(input: {
    id?: string;
    name: string;
    description?: string;
  }): Project {
    const now = new Date().toISOString();
    const id = input.id ?? `proj_${crypto.randomUUID().slice(0, 8)}`;
    this.db
      .prepare(
        "INSERT INTO projects (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"
      )
      .run(id, input.name, input.description ?? "", now, now);
    return {
      id,
      name: input.name,
      description: input.description ?? "",
      createdAt: now,
      updatedAt: now,
    };
  }

  listActors(): Actor[] {
    const rows = this.db
      .prepare("SELECT * FROM actors ORDER BY created_at ASC")
      .all() as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      kind: String(r.kind) as Actor["kind"],
      name: String(r.name),
      provider:
        r.provider == null ? null : (String(r.provider) as Actor["provider"]),
      modelId: r.model_id == null ? null : String(r.model_id),
      createdAt: String(r.created_at),
    }));
  }

  upsertActor(actor: Omit<Actor, "createdAt"> & { createdAt?: string }): Actor {
    const createdAt = actor.createdAt ?? new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO actors (id, kind, name, provider, model_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, provider = excluded.provider, model_id = excluded.model_id`
      )
      .run(
        actor.id,
        actor.kind,
        actor.name,
        actor.provider ?? null,
        actor.modelId ?? null,
        createdAt
      );
    return {
      id: actor.id,
      kind: actor.kind,
      name: actor.name,
      provider: actor.provider ?? null,
      modelId: actor.modelId ?? null,
      createdAt,
    };
  }

  insertAsset(input: {
    id?: string;
    projectId: string;
    mimeType: string;
    fileName: string;
    byteSize: number;
    width?: number | null;
    height?: number | null;
    blobPath: string;
    thumbPath: string;
    createdByActorId: string;
  }): Asset {
    const id = input.id ?? `asset_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO assets (id, project_id, mime_type, file_name, byte_size, width, height, blob_path, thumb_path, created_by_actor_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.projectId,
        input.mimeType,
        input.fileName,
        input.byteSize,
        input.width ?? null,
        input.height ?? null,
        input.blobPath,
        input.thumbPath,
        input.createdByActorId,
        now
      );
    const urls = this.assetUrls(id);
    return {
      id,
      projectId: input.projectId,
      mimeType: input.mimeType,
      fileName: input.fileName,
      byteSize: input.byteSize,
      width: input.width ?? null,
      height: input.height ?? null,
      url: urls.url,
      thumbnailUrl: urls.thumbnailUrl,
      createdByActorId: input.createdByActorId,
      createdAt: now,
    };
  }

  getAsset(id: string): Asset | null {
    const row = this.db
      .prepare("SELECT * FROM assets WHERE id = ?")
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapAsset(row) : null;
  }

  getAssetFile(id: string, kind: "raw" | "thumb"): { filePath: string; mimeType: string; fileName: string } | null {
    const row = this.db
      .prepare("SELECT blob_path, thumb_path, mime_type, file_name FROM assets WHERE id = ?")
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    if (kind === "thumb") {
      const thumbPath = String(row.thumb_path);
      const isSvg = thumbPath.endsWith(".svg");
      return {
        filePath: thumbPath,
        mimeType: isSvg ? "image/svg+xml" : "image/webp",
        fileName: `${String(row.file_name)}.thumb`,
      };
    }
    return {
      filePath: String(row.blob_path),
      mimeType: String(row.mime_type),
      fileName: String(row.file_name),
    };
  }

  listAssets(projectId: string): Asset[] {
    const rows = this.db
      .prepare("SELECT * FROM assets WHERE project_id = ? ORDER BY created_at DESC")
      .all(projectId) as Record<string, unknown>[];
    return rows.map((r) => this.mapAsset(r));
  }

  listObjects(projectId: string): CanvasObject[] {
    const assets = this.listAssets(projectId);
    const assetMap = new Map(assets.map((a) => [a.id, a]));
    const rows = this.db
      .prepare("SELECT * FROM objects WHERE project_id = ? ORDER BY created_at ASC")
      .all(projectId) as Record<string, unknown>[];
    return rows.map((r) => this.mapObject(r, assetMap));
  }

  getObject(id: string): CanvasObject | null {
    const row = this.db
      .prepare("SELECT * FROM objects WHERE id = ?")
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapObject(row) : null;
  }

  searchObjects(projectId: string, query: string): CanvasObject[] {
    const q = `%${query.trim()}%`;
    const assets = this.listAssets(projectId);
    const assetMap = new Map(assets.map((a) => [a.id, a]));
    const rows = this.db
      .prepare(
        `SELECT * FROM objects
         WHERE project_id = ?
           AND (title LIKE ? OR body LIKE ?)
         ORDER BY updated_at DESC
         LIMIT 50`
      )
      .all(projectId, q, q) as Record<string, unknown>[];
    return rows.map((r) => this.mapObject(r, assetMap));
  }

  createObject(input: {
    id?: string;
    projectId: string;
    type: CanvasObject["type"];
    title: string;
    body?: string;
    documentKind?: CanvasObject["documentKind"];
    assetId?: string | null;
    memberIds?: string[];
    ordered?: boolean;
    groupId?: string | null;
    galleryId?: string | null;
    activeModelId?: string | null;
    contextObjectIds?: string[];
    x?: number;
    y?: number;
    w?: number | null;
    h?: number | null;
    createdByActorId?: string;
    acceptanceState?: CanvasObject["acceptanceState"];
    finalized?: boolean;
    provenance?: Provenance;
  }): CanvasObject {
    const now = new Date().toISOString();
    const id =
      input.id ?? `${input.type.slice(0, 3)}_${crypto.randomUUID().slice(0, 8)}`;

    this.db
      .prepare(
        `INSERT INTO objects (
          id, project_id, type, title, body, document_kind, asset_id,
          member_ids_json, ordered, group_id, gallery_id, active_model_id,
          context_object_ids_json, x, y, w, h, created_by_actor_id,
          acceptance_state, finalized, provenance_json, version, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      )
      .run(
        id,
        input.projectId,
        input.type,
        input.title,
        input.body ?? "",
        input.documentKind ?? (input.type === "document" ? "text" : null),
        input.assetId ?? null,
        JSON.stringify(input.memberIds ?? []),
        input.ordered ? 1 : 0,
        input.groupId ?? null,
        input.galleryId ?? null,
        input.activeModelId ?? null,
        JSON.stringify(input.contextObjectIds ?? []),
        input.x ?? 80,
        input.y ?? 80,
        input.w ?? null,
        input.h ?? null,
        input.createdByActorId ?? "actor_calvin",
        input.acceptanceState ?? "accepted",
        input.finalized ? 1 : 0,
        JSON.stringify(input.provenance ?? {}),
        now,
        now
      );

    return this.getObject(id)!;
  }

  updateObject(
    id: string,
    patch: Partial<{
      title: string;
      body: string;
      groupId: string | null;
      galleryId: string | null;
      memberIds: string[];
      ordered: boolean;
      activeModelId: string | null;
      contextObjectIds: string[];
      x: number;
      y: number;
      w: number | null;
      h: number | null;
      acceptanceState: CanvasObject["acceptanceState"];
      finalized: boolean;
      provenance: Provenance;
      expectedVersion: number;
    }>
  ): { object: CanvasObject } | { conflict: CanvasObject } | null {
    const existing = this.getObject(id);
    if (!existing) return null;

    if (
      patch.expectedVersion !== undefined &&
      patch.expectedVersion !== existing.version
    ) {
      return { conflict: existing };
    }

    const nextVersion = existing.version + 1;
    const now = new Date().toISOString();

    this.db
      .prepare(
        `UPDATE objects SET
          title = ?, body = ?, group_id = ?, gallery_id = ?,
          member_ids_json = ?, ordered = ?, active_model_id = ?,
          context_object_ids_json = ?, x = ?, y = ?, w = ?, h = ?,
          acceptance_state = ?, finalized = ?, provenance_json = ?,
          version = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        patch.title ?? existing.title,
        patch.body ?? existing.body,
        patch.groupId !== undefined ? patch.groupId : existing.groupId ?? null,
        patch.galleryId !== undefined
          ? patch.galleryId
          : existing.galleryId ?? null,
        JSON.stringify(patch.memberIds ?? existing.memberIds),
        (patch.ordered ?? existing.ordered) ? 1 : 0,
        patch.activeModelId !== undefined
          ? patch.activeModelId
          : existing.activeModelId ?? null,
        JSON.stringify(patch.contextObjectIds ?? existing.contextObjectIds),
        patch.x ?? existing.x,
        patch.y ?? existing.y,
        patch.w !== undefined ? patch.w : existing.w ?? null,
        patch.h !== undefined ? patch.h : existing.h ?? null,
        patch.acceptanceState ?? existing.acceptanceState,
        (patch.finalized ?? existing.finalized) ? 1 : 0,
        JSON.stringify(patch.provenance ?? existing.provenance),
        nextVersion,
        now,
        id
      );

    return { object: this.getObject(id)! };
  }

  deleteObject(id: string): boolean {
    const info = this.db.prepare("DELETE FROM objects WHERE id = ?").run(id);
    return info.changes > 0;
  }

  listMessages(projectId: string): ConversationMessage[] {
    const rows = this.db
      .prepare(
        `SELECT m.* FROM messages m
         JOIN objects o ON o.id = m.conversation_id
         WHERE o.project_id = ?
         ORDER BY m.created_at ASC`
      )
      .all(projectId) as Record<string, unknown>[];
    return rows.map((r) => this.mapMessage(r));
  }

  insertMessage(input: {
    conversationId: string;
    actorId: string;
    role: ConversationMessage["role"];
    content: string;
    modelId?: string | null;
    provider?: ConversationMessage["provider"];
    contextSnapshotIds?: string[];
    outputObjectIds?: string[];
  }): ConversationMessage {
    const id = `msg_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO messages (
          id, conversation_id, actor_id, role, content, model_id, provider,
          context_snapshot_ids_json, output_object_ids_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.conversationId,
        input.actorId,
        input.role,
        input.content,
        input.modelId ?? null,
        input.provider ?? null,
        JSON.stringify(input.contextSnapshotIds ?? []),
        JSON.stringify(input.outputObjectIds ?? []),
        now
      );
    return {
      id,
      conversationId: input.conversationId,
      actorId: input.actorId,
      role: input.role,
      content: input.content,
      modelId: input.modelId ?? null,
      provider: input.provider ?? null,
      contextSnapshotIds: input.contextSnapshotIds ?? [],
      outputObjectIds: input.outputObjectIds ?? [],
      createdAt: now,
    };
  }

  close(): void {
    this.db.close();
  }
}
