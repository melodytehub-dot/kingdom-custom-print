"use client";

import { useState } from "react";
import Garment from "./Garment";
import type { ProductKind } from "@/lib/types";

/**
 * Shows the flattened design preview when available, then the real product
 * photo for the chosen color, and keeps an inline garment visible as a last
 * resort when both images are missing or damaged.
 */
export default function DesignPreviewImage({
  src,
  alt,
  kind,
  color,
  back = false,
  fallbackSrc = null,
}: {
  src?: string | null;
  alt: string;
  kind: ProductKind;
  color: string;
  back?: boolean;
  fallbackSrc?: string | null;
}) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const [fallbackFailed, setFallbackFailed] = useState(false);

  if (!src || failedSource === src) {
    if (fallbackSrc && !fallbackFailed) {
      return (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={fallbackSrc} alt={alt} onError={() => setFallbackFailed(true)} />
      );
    }
    return <Garment kind={kind} color={color} back={back} title={src ? "Design preview unavailable" : undefined} />;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} onError={() => setFailedSource(src)} />;
}
