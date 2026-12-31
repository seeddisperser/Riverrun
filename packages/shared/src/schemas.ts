import { z } from "zod";
import { ModelProviderSchema } from "./models.js";

/**
 * Actors represent humans and agents collaborating on the canvas.
 * Kept distinct from canvas object primitives.
 */
export const ActorKindSchema = z.enum(["human", "agent"]);
export type ActorKind = z.infer<typeof ActorKindSchema>;

export const ActorSchema = z.object({
  id: z.string().min(1),
  kind: ActorKindSchema,
  name: z.string().min(1),
  provider: ModelProviderSchema.nullable().optional(),
  modelId: z.string().nullable().optional(),
  createdAt: z.string(),
});
export type Actor = z.infer<typeof ActorSchema>;

/**
 * Five active MVP object primitives.
 * `stream` is reserved in the schema concept but intentionally deferred from MVP UI/runtime.
 */
export const ObjectTypeSchema = z.enum([
  "value",
  "document",
  "gallery",
  "conversation",
  "group",
]);
export type ObjectType = z.infer<typeof ObjectTypeSchema>;

export const DocumentKindSchema = z.enum(["text", "image", "pdf", "artifact"]);
export type DocumentKind = z.infer<typeof DocumentKindSchema>;

export const AcceptanceStateSchema = z.enum(["accepted", "proposed"]);
export type AcceptanceState = z.infer<typeof AcceptanceStateSchema>;

export const ProvenanceSchema = z.object({
  sourceDocumentId: z.string().optional(),
  sourceGalleryId: z.string().optional(),
  sourceConversationId: z.string().optional(),
  contextObjectIds: z.array(z.string()).optional(),
  provider: ModelProviderSchema.optional(),
  modelId: z.string().optional(),
  prompt: z.string().optional(),
  externalSource: z.string().optional(),
});
export type Provenance = z.infer<typeof ProvenanceSchema>;

export const PositionSchema = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number().optional(),
  h: z.number().optional(),
});
export type Position = z.infer<typeof PositionSchema>;

export const AssetSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  mimeType: z.string(),
  fileName: z.string(),
  byteSize: z.number().int().nonnegative(),
  width: z.number().int().positive().nullable().optional(),
  height: z.number().int().positive().nullable().optional(),
  url: z.string(),
  thumbnailUrl: z.string(),
  createdByActorId: z.string(),
  createdAt: z.string(),
});
export type Asset = z.infer<typeof AssetSchema>;

export const CanvasObjectSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  type: ObjectTypeSchema,
  title: z.string(),
  body: z.string().default(""),
  documentKind: DocumentKindSchema.nullable().optional(),
  assetId: z.string().nullable().optional(),
  asset: AssetSchema.nullable().optional(),
  /** For gallery/group membership references (ordered when group.ordered === true). */
  memberIds: z.array(z.string()).default([]),
  ordered: z.boolean().default(false),
  /** Optional parent group id for exposed canvas grouping. */
  groupId: z.string().nullable().optional(),
  /** For gallery-only quarantined items (hidden from canvas unless extracted). */
  galleryId: z.string().nullable().optional(),
  /** For conversations: active model selection (can switch per turn). */
  activeModelId: z.string().nullable().optional(),
  /** Explicit context references attached to a conversation. */
  contextObjectIds: z.array(z.string()).default([]),
  /** Spatial layout on the canvas. */
  x: z.number().default(0),
  y: z.number().default(0),
  w: z.number().nullable().optional(),
  h: z.number().nullable().optional(),
  /** Three orthogonal lifecycle dimensions. */
  createdByActorId: z.string(),
  acceptanceState: AcceptanceStateSchema.default("accepted"),
  finalized: z.boolean().default(false),
  provenance: ProvenanceSchema.default({}),
  version: z.number().int().positive().default(1),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CanvasObject = z.infer<typeof CanvasObjectSchema>;

export const ConversationMessageSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  actorId: z.string(),
  role: z.enum(["user", "assistant", "system"]),
  content: z.string(),
  modelId: z.string().nullable().optional(),
  provider: ModelProviderSchema.nullable().optional(),
  contextSnapshotIds: z.array(z.string()).default([]),
  outputObjectIds: z.array(z.string()).default([]),
  createdAt: z.string(),
});
export type ConversationMessage = z.infer<typeof ConversationMessageSchema>;

export const ProjectSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  description: z.string().default(""),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Project = z.infer<typeof ProjectSchema>;

export const WorkspaceSnapshotSchema = z.object({
  project: ProjectSchema,
  actors: z.array(ActorSchema),
  objects: z.array(CanvasObjectSchema),
  assets: z.array(AssetSchema),
  messages: z.array(ConversationMessageSchema).default([]),
});
export type WorkspaceSnapshot = z.infer<typeof WorkspaceSnapshotSchema>;

export const CreateObjectInputSchema = z.object({
  projectId: z.string().min(1),
  type: ObjectTypeSchema,
  title: z.string().min(1).max(240),
  body: z.string().optional(),
  documentKind: DocumentKindSchema.nullable().optional(),
  assetId: z.string().nullable().optional(),
  groupId: z.string().nullable().optional(),
  galleryId: z.string().nullable().optional(),
  memberIds: z.array(z.string()).optional(),
  ordered: z.boolean().optional(),
  activeModelId: z.string().nullable().optional(),
  contextObjectIds: z.array(z.string()).optional(),
  x: z.number().optional(),
  y: z.number().optional(),
  w: z.number().nullable().optional(),
  h: z.number().nullable().optional(),
  createdByActorId: z.string().optional(),
  acceptanceState: AcceptanceStateSchema.optional(),
  finalized: z.boolean().optional(),
  provenance: ProvenanceSchema.optional(),
});
export type CreateObjectInput = z.infer<typeof CreateObjectInputSchema>;

export const UpdateObjectInputSchema = z.object({
  title: z.string().min(1).max(240).optional(),
  body: z.string().optional(),
  groupId: z.string().nullable().optional(),
  galleryId: z.string().nullable().optional(),
  memberIds: z.array(z.string()).optional(),
  ordered: z.boolean().optional(),
  activeModelId: z.string().nullable().optional(),
  contextObjectIds: z.array(z.string()).optional(),
  x: z.number().optional(),
  y: z.number().optional(),
  w: z.number().nullable().optional(),
  h: z.number().nullable().optional(),
  acceptanceState: AcceptanceStateSchema.optional(),
  finalized: z.boolean().optional(),
  provenance: ProvenanceSchema.optional(),
  /** Optional optimistic concurrency check. */
  expectedVersion: z.number().int().positive().optional(),
});
export type UpdateObjectInput = z.infer<typeof UpdateObjectInputSchema>;

export const ExtractFromGalleryInputSchema = z.object({
  sourceDocumentId: z.string().min(1),
  x: z.number().optional(),
  y: z.number().optional(),
  groupId: z.string().nullable().optional(),
  actorId: z.string().optional(),
});
export type ExtractFromGalleryInput = z.infer<typeof ExtractFromGalleryInputSchema>;

export const GenerateTextInputSchema = z.object({
  projectId: z.string().min(1),
  modelId: z.string().min(1),
  prompt: z.string().min(1),
  contextObjectIds: z.array(z.string()).default([]),
  conversationId: z.string().optional(),
  title: z.string().optional(),
  actorId: z.string().optional(),
  x: z.number().optional(),
  y: z.number().optional(),
  saveAsDocument: z.boolean().default(true),
});
export type GenerateTextInput = z.infer<typeof GenerateTextInputSchema>;

export const GenerateImageInputSchema = z.object({
  projectId: z.string().min(1),
  modelId: z.string().min(1),
  prompt: z.string().min(1),
  contextObjectIds: z.array(z.string()).default([]),
  targetGalleryId: z.string().optional(),
  title: z.string().optional(),
  size: z.enum(["1024x1024", "1536x1024", "1024x1536"]).optional(),
  actorId: z.string().optional(),
  x: z.number().optional(),
  y: z.number().optional(),
});
export type GenerateImageInput = z.infer<typeof GenerateImageInputSchema>;

export const PostMessageInputSchema = z.object({
  actorId: z.string().min(1).default("actor_calvin"),
  content: z.string().min(1),
  /** Optional model to invoke right after posting this human message (text or image). */
  invokeModelId: z.string().optional(),
  /** Active context objects pinned for this turn (persisted snapshot). */
  contextObjectIds: z.array(z.string()).default([]),
  /** Optionally also save an assistant reply as a proposed Document on the canvas. */
  saveAsDocument: z.boolean().default(false),
});
export type PostMessageInput = z.infer<typeof PostMessageInputSchema>;

export const WorkspaceEventSchema = z.object({
  type: z.enum([
    "ping",
    "object.created",
    "object.updated",
    "object.deleted",
    "asset.created",
    "message.created",
  ]),
  projectId: z.string().optional(),
  objectId: z.string().optional(),
  timestamp: z.string(),
});
export type WorkspaceEvent = z.infer<typeof WorkspaceEventSchema>;
