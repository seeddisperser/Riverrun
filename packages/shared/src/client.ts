import {
  type CanvasObject,
  type ConversationMessage,
  type CreateObjectInput,
  type ExtractFromGalleryInput,
  type GenerateImageInput,
  type GenerateTextInput,
  type PostMessageInput,
  type Project,
  type UpdateObjectInput,
  type WorkspaceSnapshot,
} from "./schemas.js";
import { type ModelInfo } from "./models.js";

export interface RiverrunClientOptions {
  baseUrl: string;
  authToken?: string;
  fetchImpl?: typeof fetch;
}

export class RiverrunApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly body?: unknown
  ) {
    super(message);
    this.name = "RiverrunApiError";
  }
}

export class RiverrunClient {
  private readonly baseUrl: string;
  private readonly authToken?: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: RiverrunClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.authToken = options.authToken;
    this.fetchImpl =
      options.fetchImpl ??
      ((input, init) => globalThis.fetch(input, init));
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    if (this.authToken) {
      headers.set("Authorization", `Bearer ${this.authToken}`);
    }
    if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers,
    });

    const isJson = res.headers.get("content-type")?.includes("application/json");
    const payload = isJson ? await res.json() : await res.text();

    if (!res.ok) {
      const msg =
        typeof payload === "object" && payload && "error" in payload
          ? String((payload as { error: unknown }).error)
          : `HTTP ${res.status}`;
      throw new RiverrunApiError(res.status, msg, payload);
    }

    return payload as T;
  }

  health(): Promise<{ ok: boolean; version: string; providers: { openai: boolean; gemini: boolean } }> {
    return this.request("/api/health");
  }

  listProjects(): Promise<Project[]> {
    return this.request("/api/projects");
  }

  getWorkspace(projectId?: string): Promise<WorkspaceSnapshot> {
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
    return this.request(`/api/workspace${query}`);
  }

  searchObjects(projectId: string, q: string): Promise<CanvasObject[]> {
    const params = new URLSearchParams({ projectId, q });
    return this.request(`/api/search?${params.toString()}`);
  }

  getObject(id: string): Promise<CanvasObject> {
    return this.request(`/api/objects/${encodeURIComponent(id)}`);
  }

  createObject(input: CreateObjectInput): Promise<CanvasObject> {
    return this.request("/api/objects", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  updateObject(id: string, input: UpdateObjectInput): Promise<CanvasObject> {
    return this.request(`/api/objects/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  }

  deleteObject(id: string): Promise<{ deleted: true; id: string }> {
    return this.request(`/api/objects/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  }

  extractFromGallery(
    galleryId: string,
    input: ExtractFromGalleryInput
  ): Promise<CanvasObject> {
    return this.request(
      `/api/galleries/${encodeURIComponent(galleryId)}/extract`,
      {
        method: "POST",
        body: JSON.stringify(input),
      }
    );
  }

  listModels(): Promise<ModelInfo[]> {
    return this.request("/api/models");
  }

  generateText(input: GenerateTextInput): Promise<{
    document?: CanvasObject;
    message?: ConversationMessage;
    text: string;
    model: ModelInfo;
  }> {
    return this.request("/api/generate/text", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  generateImage(input: GenerateImageInput): Promise<{
    document: CanvasObject;
    model: ModelInfo;
  }> {
    return this.request("/api/generate/image", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  postMessage(
    conversationId: string,
    input: PostMessageInput
  ): Promise<{
    userMessage: ConversationMessage;
    assistantMessage?: ConversationMessage;
    outputDocument?: CanvasObject;
    model?: ModelInfo;
    invokeError?: string;
  }> {
    return this.request(
      `/api/conversations/${encodeURIComponent(conversationId)}/messages`,
      {
        method: "POST",
        body: JSON.stringify(input),
      }
    );
  }

  async uploadAsset(
    projectId: string,
    file: Blob,
    fileName: string,
    actorId?: string
  ): Promise<{ asset: WorkspaceSnapshot["assets"][number] }> {
    const form = new FormData();
    form.set("projectId", projectId);
    if (actorId) form.set("actorId", actorId);
    form.set("file", file, fileName);

    return this.request("/api/assets", {
      method: "POST",
      body: form,
    });
  }

  eventsUrl(projectId?: string): string {
    const params = new URLSearchParams();
    if (projectId) params.set("projectId", projectId);
    if (this.authToken) params.set("token", this.authToken);
    const qs = params.toString();
    return `${this.baseUrl}/api/events${qs ? `?${qs}` : ""}`;
  }
}
