import React, { useEffect, useState } from "react";
import type { Asset } from "../src/index.js";

/**
 * Renders an image thumbnail with an optional async data-URI fallback
 * for isolated MCP App iframes where localhost HTTP images may be blocked.
 */
export function AssetImage({
  asset,
  alt,
  className,
  variant = "thumb",
  loadAssetData,
  fallbackLabel,
}: {
  asset: Asset;
  alt: string;
  className?: string;
  variant?: "thumb" | "raw";
  loadAssetData?: (assetId: string, variant: "thumb" | "raw") => Promise<string | null>;
  fallbackLabel?: string;
}) {
  const initialSrc = variant === "raw" ? asset.url : asset.thumbnailUrl;
  const [src, setSrc] = useState<string>(initialSrc);
  const [triedFallback, setTriedFallback] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setSrc(initialSrc);
    setTriedFallback(false);
    setFailed(false);
  }, [initialSrc]);

  const handleError = async () => {
    if (!triedFallback && loadAssetData) {
      setTriedFallback(true);
      const dataUri = await loadAssetData(asset.id, variant);
      if (dataUri) {
        setSrc(dataUri);
        return;
      }
    }
    setFailed(true);
  };

  if (failed) {
    return (
      <div className="sj-card-image-empty">
        <span>{fallbackLabel ?? alt}</span>
      </div>
    );
  }

  return (
    <img
      className={className}
      src={src}
      alt={alt}
      draggable={false}
      onError={() => void handleError()}
    />
  );
}
