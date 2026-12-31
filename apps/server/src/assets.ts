import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import sharp from "sharp";

export interface StoredAssetFiles {
  id: string;
  blobPath: string;
  thumbPath: string;
  mimeType: string;
  byteSize: number;
  width: number | null;
  height: number | null;
}

const MIME_EXT: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "image/svg+xml": ".svg",
  "application/pdf": ".pdf",
};

export async function saveAssetBytes(options: {
  blobsDir: string;
  thumbsDir: string;
  bytes: Buffer;
  mimeType: string;
  id?: string;
}): Promise<StoredAssetFiles> {
  const { blobsDir, thumbsDir, bytes, mimeType } = options;
  fs.mkdirSync(blobsDir, { recursive: true });
  fs.mkdirSync(thumbsDir, { recursive: true });

  const id = options.id ?? `asset_${crypto.randomUUID().slice(0, 10)}`;
  const ext = MIME_EXT[mimeType] ?? ".bin";
  const blobPath = path.join(blobsDir, `${id}${ext}`);
  fs.writeFileSync(blobPath, bytes);

  let width: number | null = null;
  let height: number | null = null;
  let thumbPath = blobPath;

  if (mimeType === "image/svg+xml") {
    thumbPath = path.join(thumbsDir, `${id}.svg`);
    fs.writeFileSync(thumbPath, bytes);
  } else if (mimeType.startsWith("image/")) {
    try {
      const meta = await sharp(bytes).metadata();
      width = meta.width ?? null;
      height = meta.height ?? null;
      thumbPath = path.join(thumbsDir, `${id}.webp`);
      await sharp(bytes)
        .resize({ width: 480, height: 480, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 82 })
        .toFile(thumbPath);
    } catch {
      thumbPath = blobPath;
    }
  }

  return {
    id,
    blobPath,
    thumbPath,
    mimeType,
    byteSize: bytes.byteLength,
    width,
    height,
  };
}
