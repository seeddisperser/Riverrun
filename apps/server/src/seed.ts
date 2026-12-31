import { saveAssetBytes } from "./assets.js";
import type { ServerConfig } from "./config.js";
import type { WorkspaceStore } from "./db.js";

function lanternSvg(): Buffer {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#1e2d3b"/>
          <stop offset="100%" stop-color="#3c5a5a"/>
        </linearGradient>
        <radialGradient id="glow" cx="50%" cy="55%" r="35%">
          <stop offset="0%" stop-color="#ffe7a3" stop-opacity="0.95"/>
          <stop offset="55%" stop-color="#f2b84b" stop-opacity="0.3"/>
          <stop offset="100%" stop-color="#f2b84b" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="640" height="480" fill="url(#sky)"/>
      <circle cx="320" cy="270" r="190" fill="url(#glow)"/>
      <path d="M0 390 Q160 320 320 365 T640 350 L640 480 L0 480 Z" fill="#233b2e"/>
      <path d="M0 420 Q200 375 380 410 T640 390 L640 480 L0 480 Z" fill="#182b22"/>
      <rect x="292" y="230" width="56" height="82" rx="10" fill="#ffd97d" stroke="#5b3d1e" stroke-width="6"/>
      <path d="M282 230 L320 198 L358 230 Z" fill="#5b3d1e"/>
      <line x1="320" y1="160" x2="320" y2="198" stroke="#5b3d1e" stroke-width="4"/>
      <text x="320" y="452" font-family="Georgia, serif" font-size="18" fill="#e9e2cc" text-anchor="middle">Lantern Study — Warm dusk glow</text>
    </svg>`,
    "utf8"
  );
}

function mossPaletteSvg(): Buffer {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">
      <rect width="640" height="480" fill="#f5f0e4"/>
      <rect x="44" y="88" width="128" height="220" rx="12" fill="#264037"/>
      <rect x="186" y="88" width="128" height="220" rx="12" fill="#587b5e"/>
      <rect x="328" y="88" width="128" height="220" rx="12" fill="#c7a96f"/>
      <rect x="470" y="88" width="128" height="220" rx="12" fill="#e7be62"/>
      <text x="320" y="370" font-family="Georgia, serif" font-size="22" fill="#2f2a22" text-anchor="middle">Palette Study: Deep Pine · Moss · Ochre · Lantern</text>
      <text x="320" y="405" font-family="system-ui, sans-serif" font-size="14" fill="#6b6355" text-anchor="middle">Reference swatch for watercolor spreads</text>
    </svg>`,
    "utf8"
  );
}

function foxSketchSvg(): Buffer {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">
      <rect width="640" height="480" fill="#f7f3e9"/>
      <circle cx="490" cy="110" r="48" fill="#f2d27a"/>
      <path d="M90 360 Q240 280 410 355 T640 330 L640 480 L0 480 L0 390 Z" fill="#9eb092"/>
      <polygon points="220,250 248,180 286,232" fill="#c76838"/>
      <polygon points="310,232 346,178 372,250" fill="#c76838"/>
      <ellipse cx="296" cy="272" rx="84" ry="62" fill="#d4723e"/>
      <path d="M236 286 Q296 332 356 286 Q320 334 296 334 Q272 334 236 286 Z" fill="#fbf5e8"/>
      <circle cx="296" cy="296" r="8" fill="#2e241f"/>
      <circle cx="268" cy="262" r="5" fill="#2e241f"/>
      <circle cx="324" cy="262" r="5" fill="#2e241f"/>
      <text x="320" y="438" font-family="Georgia, serif" font-size="18" fill="#463b2f" text-anchor="middle">Character Sketch — Pip the Curious Fox</text>
    </svg>`,
    "utf8"
  );
}

export async function seedIfEmpty(
  store: WorkspaceStore,
  config: ServerConfig
): Promise<void> {
  store.upsertActor({ id: "actor_calvin", kind: "human", name: "Calvin" });
  store.upsertActor({ id: "actor_wife", kind: "human", name: "Partner" });
  store.upsertActor({
    id: "actor_openai",
    kind: "agent",
    name: "GPT",
    provider: "openai",
    modelId: config.openaiTextModel,
  });
  store.upsertActor({
    id: "actor_gemini",
    kind: "agent",
    name: "Gemini",
    provider: "gemini",
    modelId: config.geminiTextModel,
  });

  if (store.listProjects().length > 0) return;

  const project = store.createProject({
    id: "proj_lantern_moss",
    name: "The Lantern in the Moss",
    description:
      "A bedtime children's book about curiosity, tiny forest lights, and paying close attention to the natural world.",
  });

  const lantern = await saveAssetBytes({
    blobsDir: config.blobsDir,
    thumbsDir: config.thumbsDir,
    bytes: lanternSvg(),
    mimeType: "image/svg+xml",
    id: "asset_seed_lantern",
  });
  store.insertAsset({
    id: lantern.id,
    projectId: project.id,
    mimeType: lantern.mimeType,
    fileName: "lantern-study.svg",
    byteSize: lantern.byteSize,
    blobPath: lantern.blobPath,
    thumbPath: lantern.thumbPath,
    createdByActorId: "actor_calvin",
  });

  const palette = await saveAssetBytes({
    blobsDir: config.blobsDir,
    thumbsDir: config.thumbsDir,
    bytes: mossPaletteSvg(),
    mimeType: "image/svg+xml",
    id: "asset_seed_palette",
  });
  store.insertAsset({
    id: palette.id,
    projectId: project.id,
    mimeType: palette.mimeType,
    fileName: "moss-palette.svg",
    byteSize: palette.byteSize,
    blobPath: palette.blobPath,
    thumbPath: palette.thumbPath,
    createdByActorId: "actor_wife",
  });

  const fox = await saveAssetBytes({
    blobsDir: config.blobsDir,
    thumbsDir: config.thumbsDir,
    bytes: foxSketchSvg(),
    mimeType: "image/svg+xml",
    id: "asset_seed_fox",
  });
  store.insertAsset({
    id: fox.id,
    projectId: project.id,
    mimeType: fox.mimeType,
    fileName: "pip-fox-sketch.svg",
    byteSize: fox.byteSize,
    blobPath: fox.blobPath,
    thumbPath: fox.thumbPath,
    createdByActorId: "actor_wife",
  });

  // Values (always supplied to agents as persistent context)
  store.createObject({
    id: "val_wonder",
    projectId: project.id,
    type: "value",
    title: "Cultivate quiet wonder",
    body: "Invite children to slow down and notice moss, dew, fireflies, and tiny living systems rather than rushing toward loud spectacle.",
    x: 40,
    y: 40,
    w: 250,
    createdByActorId: "actor_calvin",
  });

  store.createObject({
    id: "val_bedtime",
    projectId: project.id,
    type: "value",
    title: "Gentle bedtime rhythm",
    body: "Short, rhythmic sentences that read aloud smoothly in a dim room. Soft landings; warm dusk palette.",
    x: 40,
    y: 230,
    w: 250,
    createdByActorId: "actor_wife",
  });

  // Group
  const group = store.createObject({
    id: "grp_opening_mood",
    projectId: project.id,
    type: "group",
    title: "Opening Mood & Protagonist",
    body: "Early visual direction for Spreads 1–2",
    x: 350,
    y: 40,
    w: 580,
    h: 360,
    ordered: true,
    createdByActorId: "actor_calvin",
  });

  const docNote = store.createObject({
    id: "doc_opening_line",
    projectId: project.id,
    type: "document",
    documentKind: "text",
    title: "Spread 1 Draft Line",
    body: "Before the pines pulled up their night-blue coats, Pip found a lantern humming softly in the moss.",
    groupId: group.id,
    x: 380,
    y: 96,
    w: 240,
    createdByActorId: "actor_calvin",
  });

  const docFox = store.createObject({
    id: "doc_pip_sketch",
    projectId: project.id,
    type: "document",
    documentKind: "image",
    title: "Pip the Fox — Study",
    body: "Warm terracotta fur against sage hills.",
    assetId: fox.id,
    groupId: group.id,
    x: 650,
    y: 96,
    w: 250,
    createdByActorId: "actor_wife",
  });

  // Gallery with quarantined reference items
  const gallery = store.createObject({
    id: "gal_refs",
    projectId: project.id,
    type: "gallery",
    title: "Watercolor & Lantern References",
    body: "Collected studies — extract keepers onto the canvas before adding to chat context.",
    x: 350,
    y: 450,
    w: 280,
    createdByActorId: "actor_wife",
  });

  const refLantern = store.createObject({
    id: "doc_ref_lantern",
    projectId: project.id,
    type: "document",
    documentKind: "image",
    title: "Lantern Glow Study",
    body: "Testing warm gold halo against slate blue dusk.",
    assetId: lantern.id,
    galleryId: gallery.id,
    x: 0,
    y: 0,
    createdByActorId: "actor_calvin",
    provenance: { sourceGalleryId: gallery.id },
  });

  const refPalette = store.createObject({
    id: "doc_ref_palette",
    projectId: project.id,
    type: "document",
    documentKind: "image",
    title: "Pine & Ochre Palette",
    body: "Four core pigments for consistent spreads.",
    assetId: palette.id,
    galleryId: gallery.id,
    x: 0,
    y: 0,
    createdByActorId: "actor_wife",
    provenance: { sourceGalleryId: gallery.id },
  });

  store.updateObject(gallery.id, { memberIds: [refLantern.id, refPalette.id] });
  store.updateObject(group.id, { memberIds: [docNote.id, docFox.id] });

  // Conversation object (default GPT, easily switchable to Gemini)
  const conv = store.createObject({
    id: "conv_opening",
    projectId: project.id,
    type: "conversation",
    title: "Opening Spread Ideas",
    body: "Compare GPT and Gemini variations on Spread 1 voice & illustration prompt.",
    activeModelId: "openai-text",
    contextObjectIds: [docNote.id, docFox.id],
    x: 680,
    y: 450,
    w: 260,
    createdByActorId: "actor_calvin",
    provenance: { contextObjectIds: [docNote.id, docFox.id] },
  });

  store.insertMessage({
    conversationId: conv.id,
    actorId: "actor_calvin",
    role: "user",
    content: "Let's test two gentler versions of the opening line and an illustration prompt for Pip discovering the lantern.",
    contextSnapshotIds: [docNote.id, docFox.id],
  });
}
