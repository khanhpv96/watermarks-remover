/**
 * Removes the visible Gemini sparkle logo from a full-size image, entirely in the browser.
 * The detector relies on the original dimensions, so call this before any crop or resize.
 */

export interface LogoRemovalResult {
  image: CanvasImageSource;
  removed: boolean;
}

export async function removeGeminiLogo(img: HTMLImageElement): Promise<LogoRemovalResult> {
  // Loaded on demand: the engine and its alpha maps are about 1 MB of source.
  const { WatermarkEngine } = await import("./gemini-watermark-remover/core/watermarkEngine.js");
  const engine = await WatermarkEngine.create();
  const canvas = (await engine.removeWatermarkFromImage(img as never)) as unknown as HTMLCanvasElement & {
    __watermarkMeta?: { applied?: boolean } | null;
  };
  const removed = canvas.__watermarkMeta?.applied === true;
  return { image: removed ? canvas : img, removed };
}
