import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { RiverrunClient } from "@riverrun/shared";

const APP_URI = "ui://riverrun/canvas.html";
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const serverUrl = (
  process.env.RIVERRUN_SERVER_URL ?? "http://localhost:4310"
).replace(/\/+$/, "");
const authToken = process.env.RIVERRUN_AUTH_TOKEN?.trim() || undefined;
const appHtmlPath =
  process.env.RIVERRUN_APP_HTML ??
  path.resolve(__dirname, "../app/index.html");

function originOf(urlStr: string): string {
  try {
    return new URL(urlStr).origin;
  } catch {
    return "http://localhost:4310";
  }
}

const client = new RiverrunClient({
  baseUrl: serverUrl,
  authToken,
});

const server = new Server(
  { name: "riverrun", version: "0.1.0" },
  { capabilities: { tools: {}, resources: {} } }
);

const UI_ENTRYPOINTS_META = {
  ui: { resourceUri: APP_URI },
  "com.google.antigravity/ui": {
    entrypoints: [
      { type: "aux_pane", title: "Riverrun", hideFloatingComposer: true },
      { type: "global", title: "Riverrun" },
    ],
  },
};

const APP_ONLY_META = {
  ui: { visibility: ["app"] },
};

server.setRequestHandler(ListResourcesRequestSchema, async () => ({
  resources: [
    {
      uri: APP_URI,
      name: "Riverrun Canvas",
      description: "Spatial exploration board for Riverrun workspaces",
      mimeType: "text/html;profile=mcp-app",
      _meta: {
        ui: {
          prefersBorder: false,
          csp: {
            resourceDomains: [originOf(serverUrl)],
          },
        },
      },
    },
  ],
}));

server.setRequestHandler(ReadResourceRequestSchema, async (req) => {
  if (req.params.uri !== APP_URI) {
    throw new Error(`Unknown resource: ${req.params.uri}`);
  }
  const html = fs.existsSync(appHtmlPath)
    ? fs.readFileSync(appHtmlPath, "utf8")
    : `<!doctype html><html><body><p>Riverrun app bundle not found at ${appHtmlPath}. Run npm run build:plugin.</p></body></html>`;

  return {
    contents: [
      {
        uri: APP_URI,
        mimeType: "text/html;profile=mcp-app",
        text: html,
        _meta: {
          ui: {
            prefersBorder: false,
            csp: {
              resourceDomains: [originOf(serverUrl)],
            },
          },
        },
      },
    ],
  };
});

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "open_riverrun",
      title: "Riverrun",
      description:
        "Open the Riverrun spatial exploration canvas in the side pane or full-page view.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: {
            type: "string",
            description: "Optional project ID to load.",
          },
        },
      },
      _meta: UI_ENTRYPOINTS_META,
    },
    {
      name: "riverrun_search",
      description: "Search objects across the active Riverrun canvas.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string" },
          projectId: { type: "string" },
        },
        required: ["query"],
      },
    },
    {
      name: "riverrun_read_object",
      description: "Read a single Riverrun object (value, document, gallery, conversation, or group).",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string" },
        },
        required: ["id"],
      },
    },
    {
      name: "riverrun_create_object",
      description:
        "Create a new object on the Riverrun canvas. Agent-created objects default to acceptanceState='proposed' so human curation stays intact.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          type: {
            type: "string",
            enum: ["value", "document", "gallery", "conversation", "group"],
          },
          title: { type: "string" },
          body: { type: "string" },
          galleryId: { type: "string" },
          groupId: { type: "string" },
          x: { type: "number" },
          y: { type: "number" },
        },
        required: ["type", "title"],
      },
    },
    {
      name: "riverrun_extract_from_gallery",
      description: "Extract an item from a gallery onto the canvas while preserving provenance.",
      inputSchema: {
        type: "object",
        properties: {
          galleryId: { type: "string" },
          sourceDocumentId: { type: "string" },
          x: { type: "number" },
          y: { type: "number" },
        },
        required: ["galleryId", "sourceDocumentId"],
      },
    },
    {
      name: "riverrun_list_models",
      description: "List available GPT and Gemini text/image models configured on the Riverrun server.",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "riverrun_generate_text",
      description:
        "Generate a proposed text Document using either GPT or Gemini via the Riverrun server.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          modelId: {
            type: "string",
            description: "e.g. openai-text or gemini-text",
          },
          prompt: { type: "string" },
          contextObjectIds: {
            type: "array",
            items: { type: "string" },
          },
          title: { type: "string" },
        },
        required: ["modelId", "prompt"],
      },
    },
    {
      name: "riverrun_generate_image",
      description:
        "Generate an image study Document using either GPT Image or Gemini Image via the Riverrun server.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          modelId: {
            type: "string",
            description: "e.g. openai-image or gemini-image",
          },
          prompt: { type: "string" },
          contextObjectIds: {
            type: "array",
            items: { type: "string" },
          },
          targetGalleryId: { type: "string" },
          title: { type: "string" },
        },
        required: ["modelId", "prompt"],
      },
    },
    // App-only tools (hidden from model; keep auth token strictly inside MCP process)
    {
      name: "riverrun_app_get_workspace",
      description: "Fetch workspace snapshot and model catalog for the Riverrun UI.",
      inputSchema: {
        type: "object",
        properties: { projectId: { type: "string" } },
      },
      _meta: APP_ONLY_META,
    },
    {
      name: "riverrun_app_move_object",
      description: "Persist canvas position eagerly.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string" },
          x: { type: "number" },
          y: { type: "number" },
          expectedVersion: { type: "number" },
        },
        required: ["id", "x", "y"],
      },
      _meta: APP_ONLY_META,
    },
    {
      name: "riverrun_app_update_object",
      description: "Update an object's fields, group ordering, context pins, acceptanceState, or finalized flag.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string" },
          title: { type: "string" },
          body: { type: "string" },
          acceptanceState: { type: "string", enum: ["accepted", "proposed"] },
          finalized: { type: "boolean" },
          ordered: { type: "boolean" },
          memberIds: { type: "array", items: { type: "string" } },
          contextObjectIds: { type: "array", items: { type: "string" } },
          activeModelId: { type: ["string", "null"] },
          expectedVersion: { type: "number" },
        },
        required: ["id"],
      },
      _meta: APP_ONLY_META,
    },
    {
      name: "riverrun_app_delete_object",
      description: "Delete an object from the canvas UI.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "string" } },
        required: ["id"],
      },
      _meta: APP_ONLY_META,
    },
    {
      name: "riverrun_app_get_asset_data",
      description:
        "Fetch an asset thumbnail or raw image as a base64 data URI fallback for isolated MCP App iframes where localhost HTTP images may be blocked.",
      inputSchema: {
        type: "object",
        properties: {
          assetId: { type: "string" },
          variant: { type: "string", enum: ["thumb", "raw"] },
        },
        required: ["assetId"],
      },
      _meta: APP_ONLY_META,
    },
    {
      name: "riverrun_app_upload_asset",
      description:
        "Upload an image or PDF (base64 encoded) and create a corresponding Document object on the canvas or inside a Gallery.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          fileName: { type: "string" },
          mimeType: { type: "string" },
          base64Data: { type: "string" },
          galleryId: { type: "string" },
          x: { type: "number" },
          y: { type: "number" },
        },
        required: ["projectId", "fileName", "mimeType", "base64Data"],
      },
      _meta: APP_ONLY_META,
    },
    {
      name: "riverrun_app_send_message",
      description: "Post a message to a Conversation object and optionally invoke GPT or Gemini.",
      inputSchema: {
        type: "object",
        properties: {
          conversationId: { type: "string" },
          content: { type: "string" },
          invokeModelId: { type: "string" },
          contextObjectIds: { type: "array", items: { type: "string" } },
          saveAsDocument: { type: "boolean" },
        },
        required: ["conversationId", "content"],
      },
      _meta: APP_ONLY_META,
    },
    {
      name: "riverrun_app_create_object",
      description: "Create an object from the canvas UI.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          type: {
            type: "string",
            enum: ["value", "document", "gallery", "conversation", "group"],
          },
          title: { type: "string" },
          body: { type: "string" },
          x: { type: "number" },
          y: { type: "number" },
          activeModelId: { type: "string" },
        },
        required: ["projectId", "type", "title"],
      },
      _meta: APP_ONLY_META,
    },
    {
      name: "riverrun_app_extract_from_gallery",
      description: "Extract a gallery item onto the canvas from the UI.",
      inputSchema: {
        type: "object",
        properties: {
          galleryId: { type: "string" },
          sourceDocumentId: { type: "string" },
          x: { type: "number" },
          y: { type: "number" },
        },
        required: ["galleryId", "sourceDocumentId"],
      },
      _meta: APP_ONLY_META,
    },
    {
      name: "riverrun_app_generate_text",
      description: "Run GPT or Gemini text generation from the canvas UI.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          modelId: { type: "string" },
          prompt: { type: "string" },
          contextObjectIds: { type: "array", items: { type: "string" } },
          title: { type: "string" },
        },
        required: ["projectId", "modelId", "prompt"],
      },
      _meta: APP_ONLY_META,
    },
    {
      name: "riverrun_app_generate_image",
      description: "Run GPT or Gemini image generation from the canvas UI.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          modelId: { type: "string" },
          prompt: { type: "string" },
          contextObjectIds: { type: "array", items: { type: "string" } },
          targetGalleryId: { type: "string" },
          title: { type: "string" },
        },
        required: ["projectId", "modelId", "prompt"],
      },
      _meta: APP_ONLY_META,
    },
  ],
}));

async function defaultProjectId(explicit?: unknown): Promise<string> {
  if (typeof explicit === "string" && explicit.trim()) return explicit.trim();
  const projects = await client.listProjects();
  if (!projects[0]) throw new Error("No Riverrun projects found on server.");
  return projects[0].id;
}

function compactSummary(snapshot: Awaited<ReturnType<RiverrunClient["getWorkspace"]>>) {
  const counts = { value: 0, document: 0, gallery: 0, conversation: 0, group: 0 };
  for (const o of snapshot.objects) {
    counts[o.type] = (counts[o.type] ?? 0) + 1;
  }
  return `Opened Riverrun project "${snapshot.project.name}" (${counts.value} values, ${counts.document} documents, ${counts.gallery} galleries, ${counts.conversation} conversations, ${counts.group} groups).`;
}

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const name = req.params.name;
  const args = (req.params.arguments ?? {}) as Record<string, unknown>;

  try {
    switch (name) {
      case "open_riverrun": {
        const snapshot = await client.getWorkspace(
          typeof args.projectId === "string" ? args.projectId : undefined
        );
        const models = await client.listModels();
        return {
          content: [{ type: "text", text: compactSummary(snapshot) }],
          structuredContent: {
            project: snapshot.project,
            objectCount: snapshot.objects.length,
            snapshot,
            models,
          },
        };
      }

      case "riverrun_app_get_workspace": {
        const snapshot = await client.getWorkspace(
          typeof args.projectId === "string" ? args.projectId : undefined
        );
        const models = await client.listModels();
        return {
          content: [{ type: "text", text: "Loaded workspace" }],
          structuredContent: { snapshot, models },
        };
      }

      case "riverrun_search": {
        const projectId = await defaultProjectId(args.projectId);
        const results = await client.searchObjects(
          projectId,
          String(args.query ?? "")
        );
        return {
          content: [
            {
              type: "text",
              text:
                results.length > 0
                  ? results
                      .map((r) => `- [${r.type}] ${r.title} (${r.id})`)
                      .join("\n")
                  : "No matching objects found.",
            },
          ],
          structuredContent: { results },
        };
      }

      case "riverrun_read_object": {
        const obj = await client.getObject(String(args.id));
        return {
          content: [
            {
              type: "text",
              text: `[${obj.type}] ${obj.title}\n${obj.body || "(empty body)"}\nCreated by: ${obj.createdByActorId} · ${obj.acceptanceState}${obj.finalized ? " · finalized" : ""}`,
            },
          ],
          structuredContent: { object: obj },
        };
      }

      case "riverrun_create_object": {
        const projectId = await defaultProjectId(args.projectId);
        const created = await client.createObject({
          projectId,
          type: args.type as "value" | "document" | "gallery" | "conversation" | "group",
          title: String(args.title),
          body: typeof args.body === "string" ? args.body : "",
          galleryId: typeof args.galleryId === "string" ? args.galleryId : null,
          groupId: typeof args.groupId === "string" ? args.groupId : null,
          x: typeof args.x === "number" ? args.x : 660,
          y: typeof args.y === "number" ? args.y : 160,
          createdByActorId: "actor_gemini",
          acceptanceState: "proposed",
        });
        return {
          content: [
            {
              type: "text",
              text: `Created proposed ${created.type} "${created.title}" (${created.id}).`,
            },
          ],
          structuredContent: { object: created },
        };
      }

      case "riverrun_app_create_object": {
        const created = await client.createObject({
          projectId: String(args.projectId),
          type: args.type as "value" | "document" | "gallery" | "conversation" | "group",
          title: String(args.title),
          body: typeof args.body === "string" ? args.body : "",
          x: typeof args.x === "number" ? args.x : 180,
          y: typeof args.y === "number" ? args.y : 180,
          activeModelId:
            typeof args.activeModelId === "string" ? args.activeModelId : null,
          createdByActorId: "actor_calvin",
          acceptanceState: "accepted",
        });
        return {
          content: [{ type: "text", text: `Created ${created.id}` }],
          structuredContent: { object: created },
        };
      }

      case "riverrun_app_move_object": {
        const updated = await client.updateObject(String(args.id), {
          x: Number(args.x),
          y: Number(args.y),
          expectedVersion:
            typeof args.expectedVersion === "number"
              ? args.expectedVersion
              : undefined,
        });
        return {
          content: [{ type: "text", text: `Moved ${updated.id}` }],
          structuredContent: { object: updated },
        };
      }

      case "riverrun_app_update_object": {
        const updated = await client.updateObject(String(args.id), {
          title: typeof args.title === "string" ? args.title : undefined,
          body: typeof args.body === "string" ? args.body : undefined,
          acceptanceState:
            args.acceptanceState === "accepted" ||
            args.acceptanceState === "proposed"
              ? args.acceptanceState
              : undefined,
          finalized:
            typeof args.finalized === "boolean" ? args.finalized : undefined,
          ordered: typeof args.ordered === "boolean" ? args.ordered : undefined,
          memberIds: Array.isArray(args.memberIds)
            ? args.memberIds.map(String)
            : undefined,
          contextObjectIds: Array.isArray(args.contextObjectIds)
            ? args.contextObjectIds.map(String)
            : undefined,
          activeModelId:
            args.activeModelId === null || typeof args.activeModelId === "string"
              ? args.activeModelId
              : undefined,
          expectedVersion:
            typeof args.expectedVersion === "number"
              ? args.expectedVersion
              : undefined,
        });
        return {
          content: [{ type: "text", text: `Updated ${updated.id}` }],
          structuredContent: { object: updated },
        };
      }

      case "riverrun_app_delete_object": {
        const deleted = await client.deleteObject(String(args.id));
        return {
          content: [{ type: "text", text: `Deleted ${deleted.id}` }],
          structuredContent: deleted,
        };
      }

      case "riverrun_app_get_asset_data": {
        const assetId = String(args.assetId);
        const variant = args.variant === "raw" ? "raw" : "thumb";
        const headers: Record<string, string> = {};
        if (authToken) headers.Authorization = `Bearer ${authToken}`;
        const tokenQuery = authToken ? `?token=${encodeURIComponent(authToken)}` : "";
        const res = await fetch(
          `${serverUrl}/api/assets/${encodeURIComponent(assetId)}/${variant}${tokenQuery}`,
          { headers }
        );
        if (!res.ok) {
          throw new Error(`Asset fetch failed (${res.status})`);
        }
        const mime = res.headers.get("content-type") ?? "image/png";
        const buf = Buffer.from(await res.arrayBuffer());
        const dataUri = `data:${mime};base64,${buf.toString("base64")}`;
        return {
          content: [{ type: "text", text: `Loaded asset ${assetId}` }],
          structuredContent: { assetId, mimeType: mime, dataUri },
        };
      }

      case "riverrun_app_upload_asset": {
        const projectId = String(args.projectId);
        const fileName = String(args.fileName);
        const mimeType = String(args.mimeType || "application/octet-stream");
        const b64 = String(args.base64Data);
        const bytes = Buffer.from(b64, "base64");
        const blob = new Blob([bytes], { type: mimeType });
        const { asset } = await client.uploadAsset(
          projectId,
          blob,
          fileName,
          "actor_calvin"
        );
        const documentKind = mimeType.startsWith("image/")
          ? "image"
          : mimeType === "application/pdf"
            ? "pdf"
            : "artifact";
        const doc = await client.createObject({
          projectId,
          type: "document",
          documentKind,
          title: fileName,
          assetId: asset.id,
          galleryId: typeof args.galleryId === "string" ? args.galleryId : null,
          x: typeof args.x === "number" ? args.x : 180,
          y: typeof args.y === "number" ? args.y : 180,
          createdByActorId: "actor_calvin",
          acceptanceState: "accepted",
        });
        return {
          content: [{ type: "text", text: `Uploaded ${fileName}` }],
          structuredContent: { asset, document: doc },
        };
      }

      case "riverrun_app_send_message": {
        const result = await client.postMessage(String(args.conversationId), {
          actorId: "actor_calvin",
          content: String(args.content),
          invokeModelId:
            typeof args.invokeModelId === "string" && args.invokeModelId
              ? args.invokeModelId
              : undefined,
          contextObjectIds: Array.isArray(args.contextObjectIds)
            ? args.contextObjectIds.map(String)
            : [],
          saveAsDocument: Boolean(args.saveAsDocument),
        });
        return {
          content: [
            {
              type: "text",
              text: result.invokeError
                ? `Posted note (model call error: ${result.invokeError})`
                : `Posted message to ${String(args.conversationId)}`,
            },
          ],
          structuredContent: result,
        };
      }

      case "riverrun_extract_from_gallery":
      case "riverrun_app_extract_from_gallery": {
        const extracted = await client.extractFromGallery(
          String(args.galleryId),
          {
            sourceDocumentId: String(args.sourceDocumentId),
            x: typeof args.x === "number" ? args.x : undefined,
            y: typeof args.y === "number" ? args.y : undefined,
          }
        );
        return {
          content: [
            {
              type: "text",
              text: `Extracted "${extracted.title}" onto canvas (${extracted.id}).`,
            },
          ],
          structuredContent: { object: extracted },
        };
      }

      case "riverrun_list_models": {
        const models = await client.listModels();
        return {
          content: [
            {
              type: "text",
              text: models
                .map(
                  (m) =>
                    `- ${m.id} (${m.label} · ${m.modelId}) — ${m.configured ? "configured" : "API key missing"}`
                )
                .join("\n"),
            },
          ],
          structuredContent: { models },
        };
      }

      case "riverrun_generate_text":
      case "riverrun_app_generate_text": {
        const projectId = await defaultProjectId(args.projectId);
        const result = await client.generateText({
          projectId,
          modelId: String(args.modelId),
          prompt: String(args.prompt),
          contextObjectIds: Array.isArray(args.contextObjectIds)
            ? args.contextObjectIds.map(String)
            : [],
          title: typeof args.title === "string" ? args.title : undefined,
          saveAsDocument: true,
        });
        return {
          content: [
            {
              type: "text",
              text: `Generated draft using ${result.model.label} (${result.model.modelId}): ${result.document?.id ?? ""}`,
            },
          ],
          structuredContent: result,
        };
      }

      case "riverrun_generate_image":
      case "riverrun_app_generate_image": {
        const projectId = await defaultProjectId(args.projectId);
        const result = await client.generateImage({
          projectId,
          modelId: String(args.modelId),
          prompt: String(args.prompt),
          contextObjectIds: Array.isArray(args.contextObjectIds)
            ? args.contextObjectIds.map(String)
            : [],
          targetGalleryId:
            typeof args.targetGalleryId === "string"
              ? args.targetGalleryId
              : undefined,
          title: typeof args.title === "string" ? args.title : undefined,
        });
        return {
          content: [
            {
              type: "text",
              text: `Generated image using ${result.model.label} (${result.model.modelId}): ${result.document.id}`,
            },
          ],
          structuredContent: result,
        };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (err) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: err instanceof Error ? err.message : String(err),
        },
      ],
    };
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Riverrun MCP server error:", err);
  process.exit(1);
});
