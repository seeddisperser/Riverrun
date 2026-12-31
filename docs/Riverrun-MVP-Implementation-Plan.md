# Riverrun: MVP Implementation Plan

**Version:** 0.2 · December 30, 2026  
**Status:** Revised implementation plan incorporating architectural and MVP scoping decisions  
**Validation project:** Collaborating with Calvin's wife on a children's book  
**Companions:** Supersedes implementation sequence in *Riverrun: Development Roadmap (v0.1)*; implements the direction from *Riverrun: Object Model & Design Conversation (v0.1)*.

---

## 1. Product thesis & principles

Riverrun is a spatial workspace for thinking, discovery, and creative collaboration between humans and agents. Unlike a specification-first software factory, Riverrun supports exploratory work where the outcome emerges through collecting, associating, discussing, and transforming material.

**Guiding principle:** Make exploration cumulative without making it prescriptive.

- **Spatial thinking:** Material and conversations share one canvas per project, allowing meaning to emerge through arrangement.
- **Discovery before specification:** Start with a question, image, reference, or intuition—no required spec or workflow up front.
- **Cumulative context:** Work persists as structured objects instead of vanishing into chronological chat histories.
- **Human curation & agent initiative:** Agents discover, interpret, and contribute; humans select, redirect, and accept.
- **Provenance & agency:** Authorship, acceptance, and finalization stay distinct and legible.
- **Commitment when appropriate:** Artifacts can be finalized and exported (e.g., a book PDF) without forcing a rigid process on the whole project.

The five original metaphorical rooms (**Altar, Library, Observatory, Factory, Notary**) remain useful activity metaphors, not separate navigation destinations or app modules.

---

## 2. Key decisions locked for MVP

| Area | Decision | Rationale |
| --- | --- | --- |
| **Delivery targets** | **Antigravity plugin** + **Standalone native desktop app** (Tauri) | Validate both form factors on the children's book workflow. Native-first keeps the standalone app focused without building a full multi-tenant web product upfront. |
| **Plugin interaction model** | **Canvas explorer + native Antigravity chat** | In Antigravity, rely on the host's chat rather than shipping a competing custom chat pane. Selecting canvas objects attaches context pills to Antigravity chat. |
| **Standalone app interaction model** | **Full canvas + integrated `Conversation` UI** | Both humans (Calvin & his wife) and direct server-side agent calls live in the same standalone workspace. |
| **Backend architecture** | **Inverted: single HTTP + asset server** | One lightweight server (hosted on **Railway**, runnable locally in dev) owns data, binary assets, thumbnails, auth, and model API calls. Both clients are thin consumers. |
| **Monorepo shape** | **4 folders** (`apps/server`, `apps/desktop`, `apps/plugin`, `packages/shared`) | Avoids premature 7-package boilerplate before canvas ergonomics are validated. |
| **Object scope** | **5 primitives in MVP; `Stream` deferred** | Keep the `type` column extensible, but don't build a toy feed just to validate `Stream` during a children's book project. |
| **Gallery extraction** | **Immutable asset + independent `Document` row** | Deduplicates heavy binaries while preserving `sourceDocumentId` and `sourceGalleryId` provenance and allowing independent edits. |
| **Inline comments** | **Skipped for MVP** | Documents simply link to / open `Conversation` objects that reference them. |
| **Canvas implementation** | **HTML/DOM "Are.na meets spatial board"** (no `tldraw`) | Default starting pick: **React Flow** (renders pure HTML/DOM cards, gives pan/zoom, drag, marquee select, and on-demand edges out of the box), with a custom DOM pan/zoom transform layer as a fallback if React Flow's graph metaphors feel too heavy. |
| **Hosting & storage** | **Railway cloud container** (SQLite + persistent volume) | Always-on HTTPS endpoint reachable by both Calvin and his wife without requiring either laptop to stay awake. |
| **Collaboration model** | **Optimistic concurrency + SSE refresh** | Version checks (`updatedAt` / `etag`) + live invalidation events avoid building CRDTs or real-time cursors for two people. |
| **Agent execution (standalone)** | **Dual-provider API router (OpenAI GPT + Google Gemini)** | Text + image generation inside `apps/server` for both OpenAI and Gemini with per-turn / per-action model switching from the canvas. Defers harness evaluation (e.g., Codex App Server) and subscription OAuth until post-MVP. |

> **Practical note on native-first + Railway:** Because the standalone backend lives on Railway and owns the model API keys, `apps/desktop` (Tauri) wraps a standard Vite + React frontend that talks HTTPS to `apps/server`. That makes desktop development simple *and* means if your wife ever wants to browse/curate from an iPad or browser without installing a desktop build, hosting that exact same static Vite bundle later is trivial.

---

## 3. Object model (MVP slice)

One spatial canvas per project. Five active primitives plus actors:

| Object | MVP Behavior |
| --- | --- |
| **Value** | Persistent project north star (soft cap: ~6 per project). Always injected into agent context as persistent guidance. Card + focused editor. |
| **Document** | Generic content unit: text/note, image, PDF, or finalized artifact (e.g., assembled book). Holds `actor` attribution, acceptance state, `finalized` flag, and optional provenance pointers. |
| **Gallery** | Condensed collection for broad discovery (imported inspiration, research dumps, generated image batches). Opens into a full-screen curation view. Contents are **quarantined** from agent context until the gallery itself is selected or items are extracted onto the canvas. |
| **Conversation** | First-class spatial object positioned near related material. Holds messages, participants, context references, and generated outputs. Replaces the standalone Generator primitive ("a generator is a conversation that produces an artifact"). |
| **Group** | Labeled spatial frame exposing member objects directly on the canvas. Selecting a group supplies its contents as context. For the children's book, gains an optional **ordered sequence** mode for arranging spreads/pages before PDF export. |
| **Stream** *(deferred)* | Reserved in concept and schema extensibility; **not implemented in MVP**. |

### Cross-cutting data rules

- **Actors (not primitives):** Model actors explicitly as `{ id, kind: "human" | "agent", name, avatar? }` from day one—MVP immediately has at least three actors (Calvin, Calvin's wife, and an agent).
- **Three orthogonal states:** Keep **Authorship** (`createdByActorId`), **Acceptance** (`accepted` vs. `proposed` / ghost state for agent contributions), and **Finalization** (`finalized: boolean`) separate.
- **Context layers:**
  1. *Persistent:* All project `Value` objects.
  2. *Explicit:* Objects/groups/galleries deliberately attached to a conversation. Past turn snapshots are stored immutably for provenance; users can pin/unpin active context for the *next* turn so a misclick doesn't poison the thread.
  3. *Proximate:* Nearby canvas objects available for tool inspection.
  4. *Ambient:* Basic keyword search across the workspace.
- **Relationships on demand:** Canvas stays calm (no permanent spaghetti graph). Hovering or selecting a `Conversation` or extracted `Document` reveals context/provenance edges; an optional toggle reveals all edges.
- **Canvas vs. expanded view:** All objects except `Group` have a condensed card representation on the board and a focused full-screen view for reading, editing, curating, or conversing.

---

## 4. Architecture

One central server deployed on Railway; two thin clients tailored to their environments.

```mermaid
flowchart LR
    DESKTOP["Standalone Desktop App<br/>(Tauri + React, you + wife)"] -->|HTTPS + SSE| API["apps/server<br/>(Railway Container)"]
    PLUGIN["apps/plugin<br/>(MCP stdio + aux_pane / global UI)"] -->|HTTPS + SSE| API
    AGY["Antigravity Host Agent<br/>(native chat + tools)"] <-->|MCP tools & context pills| PLUGIN
    API --> DB["SQLite<br/>(persistent volume)"]
    API --> BLOB["Asset Store<br/>(volume blobs + thumbnails)"]
    API --> LLM["Model Router (GPT + Gemini)<br/>(text + image gen, swappable per call)"]
    API --> PDF["PDF Assembler<br/>(ordered spreads → PDF)"]
```

### 4.1 `apps/server` — Shared workspace API & services
- **Single source of truth:** REST (or tRPC/Hono) API for workspaces, objects, canvas positions, groups, galleries, conversations, actors, and search.
- **Asset & thumbnail pipeline:** Multipart upload → immutable content/ID blob on persistent volume → resized JPEG/WebP thumbnails served over authenticated/signed HTTP URLs. Keeps large children's book illustrations fast in both Tauri and Antigravity.
- **Concurrency & live updates:** Every mutable record carries `version` / `updatedAt`. Writes check expected version to prevent silent overwrites. Server pushes lightweight invalidation events over **SSE** so edits from your wife or an agent show up promptly.
- **Auth (MVP):** Simple two-user household authentication (e.g., seeded accounts or invite token + signed session cookie / bearer token). Personal API token for the local Antigravity MCP bridge.
- **Agent execution (dual-provider model router):** One clean provider registry inside `apps/server` supporting both **OpenAI (GPT)** and **Google Gemini** for text and image generation, driven by server-side API keys (`OPENAI_API_KEY`, `GEMINI_API_KEY`) and env-overridable model IDs. Users can switch models mid-conversation or invoke different models directly from canvas selections to compare outputs side-by-side. Every message and generated `Document` records the exact `provider`, `modelId`, and `actorId` in provenance. Agent outputs are saved with `actor.kind = "agent"` and `accepted = false` (or inside a `Gallery`) so nothing overwrites human work silently.
- **PDF export:** Reads an ordered `Group` (the book's spreads/pages) and renders a downloadable PDF using paired illustration + text documents.
- **Environment:** Runs locally with `pnpm dev` and deploys as a single Dockerfile to Railway with a mounted persistent volume for SQLite + assets. Credentials live only in Railway env vars (never in workspace data).

### 4.2 `apps/desktop` — Standalone native app (Tauri)
- Tauri v2 shell wrapping the shared React/Vite UI from `packages/shared`.
- Full experience for both Calvin and his wife:
  - Spatial board (Are.na-style cards, groups, drag/arrange, marquee select, zoom/pan).
  - Full-screen views for `Value`, `Document` (text editor, image viewer), `Gallery` (grid curation + one-click extraction), `Conversation` (human↔human discussion + `@agent` invocation), and `Group` (ordered spread strip + export PDF button).
  - Native file drag-and-drop for importing reference images/PDFs.
  - Secure local storage of the Railway endpoint URL + auth token via OS/Tauri store.
- Connects to Railway API over HTTPS + SSE; caches nothing authoritative locally (so both spouses always see the same live project).

### 4.3 `apps/plugin` — Antigravity plugin (MCP Server + MCP App)
Designed around **Antigravity's actual MCP App constraints** rather than fighting them:

- **Two distinct entrypoints:**
  - **`aux_pane` (side pane — active exploration):** Primary collaboration surface. Has access to `updateModelContext` and `sendMessage` (including `target: "new"` to spawn a conversation and capture its `conversationId`). Selecting objects/groups on the canvas exposes a clean *"Attach to chat"* action that sends labeled pills (human-readable `label`, optional `description`, and `group` metadata) into Antigravity's native chat.
  - **`global` (full-page sidebar — browsing & arranging):** No owning conversation exists in Antigravity's global view, so `message` and `updateModelContext` are **hidden/disabled** by capability check (`app.getHostCapabilities()`). Focused on spacious board arrangement, reading, and gallery curation.
- **No duplicate chat UI:** Relies on Antigravity's native chat for agent reasoning, web research, and image generation. The MCP server exposes workspace tools so the host agent can search, read, create galleries, propose documents, and record a summary/artifact link back into a canvas `Conversation` card if desired.
- **Runtime constraints explicitly handled:**
  - Single self-contained HTML bundle (`vite-plugin-singlefile`, ≤ 10 MiB).
  - Default CSP is `default-src 'none'` — declare the Railway server origin (and localhost in dev) as bare origins in `_meta.ui.csp.resourceDomains` (for image thumbnails) and `connectDomains` (if polling/SSE directly; otherwise route mutations through app-only MCP tools).
  - `CallToolResult` is capped at **1 MiB** on the trajectory step — return compact JSON metadata + thumbnail URLs, never base64 full-res images.
  - `app.callServerTool()` allows at most 24 concurrent calls and aborts on close; Antigravity sends **no `ui/resource-teardown`** event and isolates/clears browser storage (`localStorage`, `IndexedDB`). Persist drag/edit mutations eagerly via debounced calls.
- **Packaging:** Standard plugin layout under `~/.gemini/config/plugins/riverrun/` (`plugin.json`, `mcp_config.json`, bundled server binary/script, `${PLUGIN_ROOT}` / `${PLUGIN_DATA}`). Server reads Railway URL + user token from local plugin config.

### 4.4 `packages/shared` — Domain schemas, API client & UI
- Zod schemas and TypeScript types for objects, actors, context links, provenance, and API payloads.
- Typed HTTP + SSE client shared by `apps/desktop` and `apps/plugin` (where plugin routes through app-only MCP tools or direct allowlisted fetch).
- Shared React components (Tailwind + shadcn/ui): spatial board, object cards (`Value`, `Document`, `Gallery`, `Conversation`, `Group`), expanded document/gallery views, relationship edge overlay. Host-specific chrome (Antigravity `updateModelContext` bar vs. Tauri menu/window chrome) lives in the app wrapper, gated by capability props.
- Style note: Start with clean, calm neutral styling (Are.na aesthetic, light/dark token variables compatible with Antigravity's `useHostStyles` / `--color-*` variables). Refine visual polish after the children's book loop works.

---

## 5. Monorepo layout

```text
riverrun/
├── apps/
│   ├── server/          # HTTP API, SQLite, asset/thumbnail store, SSE, direct model API, PDF export
│   ├── desktop/         # Tauri v2 wrapper + full standalone Vite/React app (incl. Conversation UI)
│   └── plugin/          # Thin MCP stdio server + single-file MCP App (aux_pane + global)
│
├── packages/
│   └── shared/          # Domain types/Zod, API client, shared canvas & object cards/views
│
├── docs/
│   └── Riverrun-MVP-Implementation-Plan.md
├── pnpm-workspace.yaml
└── package.json
```

| Concern | Starting choice |
| --- | --- |
| Language | TypeScript throughout (Rust minimal/default Tauri shell only) |
| Frontend | React, Vite, Tailwind CSS, shadcn/ui |
| Canvas | React Flow (HTML/DOM nodes) — evaluate feel quickly in Phase 0; swap to custom pan/zoom div if needed |
| Server | Hono or Fastify on Node.js + SQLite (`better-sqlite3` or Drizzle) |
| Assets / PDF | Persistent volume + `sharp` (thumbnails) + PDFKit / Playwright-free HTML-to-PDF |
| MCP | `@modelcontextprotocol/sdk` + `@modelcontextprotocol/ext-apps` + `vite-plugin-singlefile` |
| Desktop | Tauri v2 |
| Hosting | Railway (single Dockerfile + persistent volume) |
| Tests | Core schema/invariant unit tests + API integration tests + manual book workflow check |

---

## 6. Phased MVP roadmap

### Phase 0 — Server skeleton & Antigravity feasibility spike
**Goal:** Validate the shared backend + Antigravity's real rendering/asset/context mechanics before polishing UI.

- Initialize the 4-folder pnpm workspace.
- Stand up `apps/server` locally with SQLite schema, auth stub, multipart image upload + thumbnail route, basic CRUD for objects, and SSE ping.
- Build minimal `apps/plugin` with both `aux_pane` and `global` entrypoints pointing at the local server.
- Verify:
  1. Thumbnail images load in Antigravity via `_meta.ui.csp.resourceDomains` (staying well under the 1 MiB tool-result cap).
  2. Dragging a card persists eagerly and survives view close/reopen.
  3. Selecting cards in `aux_pane` attaches labeled pills to Antigravity chat via `updateModelContext`.
  4. `global` view cleanly hides chat-attachment controls.
  5. Host agent calls an MCP tool to create a `Document` or `Gallery` item and it appears on the canvas.

**Exit criterion:** One persistent canvas containing text + image cards can be manipulated by both the user and Antigravity's host agent, with clean context handoff into chat.

### Phase 1 — Shared canvas & standalone desktop vertical slice
**Goal:** Prove both form factors on the same live backend using the first half of the children's book story.

- Build the five MVP primitives (`Value`, `Document`, `Gallery`, `Conversation`, `Group`) in `packages/shared` using Are.na-style DOM cards.
- Add gallery full-screen curation view + extraction with provenance (`sourceDocumentId`, `sourceGalleryId`).
- Add on-demand provenance/context lines when selecting or hovering objects (plus an optional "show relationships" toggle).
- Stand up `apps/desktop` (Tauri v2) connecting to the local `apps/server`.
- Add minimal `Conversation` view in `apps/desktop` wired to **one direct model provider API** (text + image generation + bounded workspace tools).
- Support drag-and-drop import of reference images and basic keyword search.

**Exit criterion:** You can collect book inspiration, set project `Value`s, group references, generate a draft spread text + illustration **both** via Antigravity (native chat + plugin canvas) and via the standalone Tauri app, and see the exact same state in both.

### Phase 2 — Deploy to Railway & collaborate on the real children's book
**Goal:** Turn the vertical slice into a usable collaborative MVP for you and your wife.

- Containerize and deploy `apps/server` to **Railway** with a persistent volume, HTTPS, backups, and env-var model API keys.
- Turn on simple two-user auth (distinct `actor` records for Calvin, wife, and agent).
- Add optimistic concurrency checks (`version`/`etag`) and SSE live-refresh notifications so changes from both apps appear seamlessly.
- Package and install `apps/desktop` builds pointing at the Railway server; point `apps/plugin` at the same Railway server.
- Add **ordered sequence mode** on `Group` (drag to order spreads/pages) + **book PDF export** + `finalized` flag on documents/book.
- **Run the real project:**
  1. Import inspiration & ask an agent to gather related visual/story references into a `Gallery`.
  2. Curate and extract keepers onto the canvas; organize into `Group`s (style, characters, scenes, plot beats).
  3. Set 2–4 project `Value`s (e.g., tone, sense of wonder, reading level).
  4. Discuss ideas together and generate/refine text & illustrations across both Antigravity and the standalone app.
  5. Assemble ordered spreads, mark finalized, export a draft book PDF.

**Exit criterion:** A complete draft children's book PDF exists, created together in Riverrun, accompanied by a short retro capturing real friction points.

### Phase 3 — Post-MVP iteration (informed by the book)
Revisit only after Phase 2 exposes real needs:
- Standalone **Web app** (shipping the already-built Vite frontend from `apps/desktop` over HTTPS for tablet/browser use).
- `Stream` primitive (only once a real project needs live feeds).
- Threaded inline comments, message-to-document extraction, reusable generation recipes.
- Visual polish pass & richer canvas layout ergonomics (or migrating off React Flow if it got in the way).
- Additional model providers, optional embedded agent harness (e.g., Codex App Server), official subscription sign-in flows.
- Deeper agent initiative (background dreaming/research, schedules, permissions, budgets, notifications) and external publishing actions.

---

## 7. Explicitly deferred from MVP

- Nested workspaces / subprojects / multi-canvas projects
- `Stream` primitive and live feed integrations
- Threaded inline comments on documents
- Real-time CRDT cursors / offline-first sync engine
- Multi-tenant SaaS auth, billing, or public sharing
- Multiple agent harness adapters or subscription OAuth
- Autonomous background scheduling, budgets, and dreaming loops
- Full revision history, branching, and comprehensive audit logs
- Automated printing / external publication integrations

---

## 8. Remaining open decisions (resolve during build)

- **Default model IDs for OpenAI & Gemini:** Keep model IDs env-configurable (`OPENAI_TEXT_MODEL`, `OPENAI_IMAGE_MODEL`, `GEMINI_TEXT_MODEL`, `GEMINI_IMAGE_MODEL`) so newer GPT/Gemini releases can be swapped without code changes.
- **Canvas ergonomics check:** After 1–2 days with React Flow DOM nodes in Phase 0, confirm pan/zoom/group-dragging feels calm and Are.na-like; switch to a lightweight custom transform container early if React Flow fights group containment.
- **PDF layout fidelity:** Start with a simple fixed template (e.g., full-bleed illustration page + facing text page, or text overlaid cleanly) before building a visual page-layout editor.
- **How your wife runs the standalone app:** Confirm whether installing a signed/unsigned macOS Tauri binary is frictionless for her, or whether exposing the same Vite bundle as a URL on Railway becomes a quick Phase 2.5 add-on.
- **Plugin-to-server transport for SSE/mutations:** Decide in Phase 0 whether `apps/plugin` calls `apps/server` directly (via `connectDomains`) or routes all calls through `apps/plugin`'s MCP server (`app.callServerTool()`) so the Railway token never enters the iframe. *(Routing through MCP tools is cleaner and keeps tokens server-side.)*
