/**
 * Removes the visible Gemini sparkle logo from a full-size image, entirely in the browser.
 * The detector relies on the original dimensions, so call this before any crop or resize.
 */

import { matchGeminiLogo } from "./logoDetection";
import type { LogoStatus } from "./logoDetection";
import type { LogoWorkerRequest, LogoWorkerResponse } from "./logoWorker";

export interface LogoRemovalResult {
  /** The original image, unless the status is "removed". */
  image: HTMLImageElement | HTMLCanvasElement | OffscreenCanvas | ImageBitmap;
  status: LogoStatus;
}

export async function removeGeminiLogo(
  img: HTMLImageElement,
  { force = false, signal }: { force?: boolean; signal?: AbortSignal } = {}
): Promise<LogoRemovalResult> {
  if (typeof OffscreenCanvas === "undefined") {
    const { canvas, status } = await matchGeminiLogo(img, force);
    return { image: status === "removed" ? canvas : img, status };
  }

  // Large images take seconds to analyse, so the work runs off the main thread
  // The explicit size is required for SVG files that only declare a viewBox
  const bitmap = await createImageBitmap(img, {
    resizeWidth: img.naturalWidth,
    resizeHeight: img.naturalHeight,
  });
  signal?.throwIfAborted();
  const worker = new Worker(new URL("./logoWorker.ts", import.meta.url));
  try {
    const response = await new Promise<LogoWorkerResponse>((resolve, reject) => {
      worker.onmessage = (event: MessageEvent<LogoWorkerResponse>) => resolve(event.data);
      worker.onerror = (event) => reject(new Error(event.message || "Logo worker failed to load"));
      signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      const request: LogoWorkerRequest = { bitmap, force };
      worker.postMessage(request, [bitmap]);
    });
    if ("error" in response) throw new Error(response.error);
    return { image: response.bitmap ?? img, status: response.status };
  } finally {
    worker.terminate();
  }
}
