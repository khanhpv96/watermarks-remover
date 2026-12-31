/**
 * Runs the Gemini logo engine and grades how sure the match is.
 * Works both in a Web Worker and on the main thread.
 */

/** "uncertain" means the match was too weak to trust, so the user should decide. */
export type LogoStatus = "removed" | "uncertain" | "none";

export interface LogoMatch {
  /** Only meant to be used when the status is "removed". */
  canvas: OffscreenCanvas | HTMLCanvasElement;
  status: LogoStatus;
}

/**
 * The engine always makes a best-effort removal, even on images without a logo.
 * Clean images scored at most 0.84 on spatial + gradient correlation across 88 samples, so 0.9 keeps them untouched.
 */
const MIN_CERTAIN_SCORE = 0.9;

interface EngineMeta {
  applied?: boolean;
  detection?: { originalSpatialScore?: number | null; originalGradientScore?: number | null };
}

export async function matchGeminiLogo(image: HTMLImageElement | ImageBitmap, force: boolean): Promise<LogoMatch> {
  const { WatermarkEngine } = await import("./gemini-watermark-remover/core/watermarkEngine.js");
  const engine = await WatermarkEngine.create();
  const canvas = (await engine.removeWatermarkFromImage(image as never)) as unknown as LogoMatch["canvas"] & {
    __watermarkMeta?: EngineMeta | null;
  };

  const meta = canvas.__watermarkMeta;
  if (!meta?.applied) return { canvas, status: "none" };
  const score = (meta.detection?.originalSpatialScore ?? 0) + (meta.detection?.originalGradientScore ?? 0);
  return { canvas, status: force || score >= MIN_CERTAIN_SCORE ? "removed" : "uncertain" };
}
