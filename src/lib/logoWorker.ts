import { LogoStatus, matchGeminiLogo } from "./logoDetection";

export interface LogoWorkerRequest {
  bitmap: ImageBitmap;
  force: boolean;
}

/** The bitmap is only present when the logo was removed. */
export type LogoWorkerResponse = { status: LogoStatus; bitmap?: ImageBitmap } | { error: string };

self.onmessage = async (event: MessageEvent<LogoWorkerRequest>) => {
  const post = (message: LogoWorkerResponse, transfer: Transferable[] = []) =>
    self.postMessage(message, { transfer });
  try {
    const { canvas, status } = await matchGeminiLogo(event.data.bitmap, event.data.force);
    if (status !== "removed") return post({ status });
    const bitmap = (canvas as OffscreenCanvas).transferToImageBitmap();
    post({ status, bitmap }, [bitmap]);
  } catch (error) {
    post({ error: error instanceof Error ? error.message : String(error) });
  }
};
