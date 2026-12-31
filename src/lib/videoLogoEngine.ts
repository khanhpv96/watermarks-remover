/**
 * Removes the visible Gemini sparkle / "Veo" text logo from a video, entirely in the browser.
 * Frames are re-encoded into a new MP4 container, so C2PA and other source metadata is not carried over.
 */

export type VideoStage = "detect" | "model" | "export";

export interface VideoProgress {
  stage: VideoStage;
  /** Overall progress from 0 to 1. */
  progress: number;
}

export interface VideoLogoResult {
  blob: Blob;
  width: number;
  height: number;
  logoKind: "sparkle" | "veo-text";
  hasAudio: boolean;
  audioKept: boolean;
}

export type VideoLogoErrorCode = "unsupported-browser" | "logo-not-found";

export class VideoLogoError extends Error {
  constructor(public readonly code: VideoLogoErrorCode) {
    super(code);
    this.name = "VideoLogoError";
  }
}

const VIDEO_BITRATE = 12_000_000;
const DEFAULT_DENOISE_SIGMA = 75;
const DETECT_SHARE = 0.12;
/**
 * The engine accepts sparkle matches from 0.18, which some clips without a logo also reach.
 * Sample clips scored at most 0.20 without a logo and at least 0.59 with one.
 */
const MIN_SPARKLE_CONFIDENCE = 0.4;

// ONNX Runtime is served from public/ because the Next.js bundler cannot process its import.meta usage.
const ORT_WASM_URL = "/onnxruntime/ort.wasm.min.mjs";
const ORT_WEBGPU_URL = "/onnxruntime/ort.webgpu.min.mjs";
const WASM_PATHS = {
  mjs: "/onnxruntime/ort-wasm-simd-threaded.mjs",
  wasm: "/onnxruntime/ort-wasm-simd-threaded.wasm",
};
const WEBGPU_PATHS = {
  mjs: "/onnxruntime/ort-wasm-simd-threaded.asyncify.mjs",
  wasm: "/onnxruntime/ort-wasm-simd-threaded.asyncify.wasm",
};

interface RuntimeProfile {
  id: string;
  modelUrl: string;
  inputShape: number[];
  outputShape: number[];
  padding: number;
}

type DenoiseRuntime = { executionProvider: string };

const runtimeCache = new Map<string, Promise<DenoiseRuntime>>();
/** A failed ONNX Runtime module stays broken, so each reset loads a fresh copy under a new URL. */
let runtimeGeneration = 0;

function resetRuntimes() {
  runtimeCache.clear();
  runtimeGeneration++;
}

function withGeneration(url: string): string {
  return `${url}?v=${runtimeGeneration}`;
}

function importOrt(url: string) {
  return import(/* webpackIgnore: true */ withGeneration(url));
}

export function isVideoProcessingSupported(): boolean {
  return typeof VideoEncoder !== "undefined" && typeof VideoDecoder !== "undefined";
}

/** MessageChannel keeps running in background tabs, where timers and animation frames are throttled. */
function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

async function createRuntime(profile: RuntimeProfile): Promise<DenoiseRuntime> {
  const { createAllenkFdncnnOnnxRuntime } = await import(
    "./gemini-watermark-remover/core/allenkFdncnnOnnxRuntime.js"
  );
  const response = await fetch(profile.modelUrl.replace(/^\.\//, "/"));
  if (!response.ok) throw new Error(`Model download failed: ${response.status}`);
  const modelBytes = new Uint8Array(await response.arrayBuffer());
  const shapes = { inputShape: profile.inputShape, outputShape: profile.outputShape };

  if ("gpu" in navigator) {
    try {
      const ort = await importOrt(ORT_WEBGPU_URL);
      return await createAllenkFdncnnOnnxRuntime({
        ...shapes,
        ort,
        modelBytes,
        executionProvider: "webgpu",
        wasmPaths: { ...WEBGPU_PATHS, mjs: withGeneration(WEBGPU_PATHS.mjs) },
      } as never);
    } catch (error) {
      console.warn("WebGPU unavailable, falling back to WASM:", error);
    }
  }

  const ort = await importOrt(ORT_WASM_URL);
  return createAllenkFdncnnOnnxRuntime({
    ...shapes,
    ort,
    modelBytes,
    executionProvider: "wasm",
    wasmPaths: { ...WASM_PATHS, mjs: withGeneration(WASM_PATHS.mjs) },
  } as never);
}

function getRuntime(profile: RuntimeProfile): Promise<DenoiseRuntime> {
  let runtime = runtimeCache.get(profile.id);
  if (!runtime) {
    runtime = createRuntime(profile);
    runtimeCache.set(profile.id, runtime);
    runtime.catch(resetRuntimes);
  }
  return runtime;
}

/** Stops waiting when aborted. The download itself continues, so the next attempt can use it. */
function waitUnlessAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    if (signal.aborted) return onAbort();
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

export async function removeVideoLogo(
  file: File,
  { signal, onProgress }: { signal: AbortSignal; onProgress: (progress: VideoProgress) => void }
): Promise<VideoLogoResult> {
  if (!isVideoProcessingSupported()) throw new VideoLogoError("unsupported-browser");

  const [exporter, presets, profiles] = await Promise.all([
    import("./gemini-watermark-remover/video/videoExport.js"),
    import("./gemini-watermark-remover/video/videoPresetPolicy.js"),
    import("./gemini-watermark-remover/video/videoDenoiseRuntimePolicy.js"),
  ]);

  onProgress({ stage: "detect", progress: 0 });
  // The upstream module is untyped JavaScript, so its results are read through `any`.
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const detected: any = await exporter.detectGeminiVideoWatermark(file, {
    signal,
    yieldToMainThread,
    onProgress: ({ progress = 0 }: { progress?: number }) =>
      onProgress({ stage: "detect", progress: progress * DETECT_SHARE }),
  } as any);
  const { detection, metadata } = detected;
  const isVeoText = detection?.watermarkKind === "veo-text";
  const isReliable =
    detection?.isConfident && (isVeoText || detection.summary.best.meanConfidence >= MIN_SPARKLE_CONFIDENCE);
  if (!isReliable) throw new VideoLogoError("logo-not-found");

  const preset: any = presets.getAutomaticVideoPresetConfig(detection, metadata);
  const profile = profiles.resolveAllenkFdncnnRuntimeProfile(detection.position) as RuntimeProfile;
  const cleanup = isVeoText ? detection.template?.cleanup : undefined;

  let runtime: DenoiseRuntime | null = null;
  if (preset.denoiseBackend === exporter.VIDEO_DENOISE_BACKENDS.ALLENK_FDNCNN_BROWSER_SPIKE) {
    onProgress({ stage: "model", progress: DETECT_SHARE });
    runtime = await waitUnlessAborted(getRuntime(profile), signal);
  }

  const result: any = await exporter.removeGeminiVideoWatermark(file, {
    signal,
    yieldToMainThread,
    detection: detected,
    alphaGain: preset.alphaGain,
    adaptiveAlpha: preset.adaptiveAlpha,
    highQualityCleanup: preset.highQualityCleanup,
    denoiseBackend: preset.denoiseBackend,
    edgeDenoiseStrength: preset.edgeDenoiseStrength,
    residualCleanupStrength: preset.residualCleanupStrength,
    videoBitrate: VIDEO_BITRATE,
    allenkFdncnnRuntime: runtime,
    allenkFdncnnSigma: cleanup?.runtimeFdncnnSigma ?? DEFAULT_DENOISE_SIGMA,
    allenkFdncnnPadding: cleanup?.allenkFdncnnPadding ?? profile.padding,
    // Single-threaded WASM is slow, so near-identical neighbouring frames share one denoise pass.
    allenkFdncnnTemporalReuse:
      runtime?.executionProvider === "wasm" ? { maxFrames: 2, threshold: 6.5 } : null,
    onProgress: ({ phase, progress = 0 }: { phase: string; progress?: number }) => {
      if (phase === "export") {
        onProgress({ stage: "export", progress: DETECT_SHARE + progress * (1 - DETECT_SHARE) });
      }
    },
  } as any).catch((error: unknown) => {
    // The GPU device may have been lost, so do not reuse this runtime on the next attempt.
    if (runtime && !signal.aborted) resetRuntimes();
    throw error;
  });
  /* eslint-enable @typescript-eslint/no-explicit-any */

  return {
    blob: result.blob,
    width: metadata.width,
    height: metadata.height,
    logoKind: isVeoText ? "veo-text" : "sparkle",
    hasAudio: result.audioSkipReason !== "no-audio-track",
    audioKept: result.audioCopied === true,
  };
}
