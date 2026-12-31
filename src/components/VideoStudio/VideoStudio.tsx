"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Download, RotateCw, Sparkles, Upload, X } from "lucide-react";
import { formatBytes, slugifyFileName } from "@/lib/imageEngine";
import {
  removeVideoLogo,
  VideoLogoError,
  VideoLogoResult,
  VideoProgress,
  VideoStage,
} from "@/lib/videoLogoEngine";

const STAGE_LABELS: Record<VideoStage, string> = {
  detect: "Đang tìm logo...",
  model: "Đang tải mô hình làm sạch (chỉ lần đầu)...",
  export: "Đang xóa logo và xuất video...",
};

const ERROR_LABELS = {
  "unsupported-browser": "Trình duyệt này chưa hỗ trợ xử lý video. Hãy dùng Chrome hoặc Edge bản mới.",
  "logo-not-found":
    "Không nhận ra logo Gemini/Veo trong video này. Hãy dùng file gốc tải từ Gemini hoặc Flow, chưa cắt hay đổi kích thước.",
};

export function VideoStudio({ isActive }: { isActive: boolean }) {
  const [file, setFile] = useState<File | null>(null);
  const [originalUrl, setOriginalUrl] = useState<string | null>(null);
  const [result, setResult] = useState<VideoLogoResult | null>(null);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [progress, setProgress] = useState<VideoProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const playersRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);
  useEffect(() => () => { if (originalUrl) URL.revokeObjectURL(originalUrl); }, [originalUrl]);
  useEffect(() => () => { if (resultUrl) URL.revokeObjectURL(resultUrl); }, [resultUrl]);

  // The tab stays mounted while hidden, so stop playback when the user leaves it
  useEffect(() => {
    if (!isActive) playersRef.current?.querySelectorAll("video").forEach((video) => video.pause());
  }, [isActive]);

  const loadFile = useCallback((next: File | null) => {
    controllerRef.current?.abort();
    setProgress(null);
    setResult(null);
    setResultUrl(null);
    if (next && !next.type.startsWith("video/")) {
      setError("Vui lòng chọn tệp video hợp lệ (MP4, MOV, WebM).");
      return;
    }
    setError(null);
    setFile(next);
    setOriginalUrl(next ? URL.createObjectURL(next) : null);
  }, []);

  const handleProcess = async () => {
    if (!file) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    setError(null);
    setResult(null);
    setResultUrl(null);
    setProgress({ stage: "detect", progress: 0 });

    try {
      const next = await removeVideoLogo(file, {
        signal: controller.signal,
        onProgress: (value) => {
          if (!controller.signal.aborted) setProgress(value);
        },
      });
      if (controller.signal.aborted) return;
      setResult(next);
      setResultUrl(URL.createObjectURL(next.blob));
    } catch (err) {
      if (controller.signal.aborted) return;
      console.error(err);
      setError(
        err instanceof VideoLogoError
          ? ERROR_LABELS[err.code]
          : "Không xử lý được video này. Hãy thử lại hoặc dùng Chrome/Edge bản mới."
      );
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        setProgress(null);
      }
    }
  };

  const handleCancel = () => controllerRef.current?.abort();

  const isProcessing = progress !== null;
  const percent = Math.round((progress?.progress ?? 0) * 100);
  const downloadName = `${slugifyFileName(file?.name.replace(/\.[^/.]+$/, "") ?? "", "video")}-clean.mp4`;

  const errorBox = error && (
    <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
      {error}
    </p>
  );

  if (!file || !originalUrl) {
    return (
      <div className="space-y-3">
        <button
          type="button"
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingOver(true);
          }}
          onDragLeave={() => setIsDraggingOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingOver(false);
            if (e.dataTransfer.files.length > 0) loadFile(e.dataTransfer.files[0]);
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`w-full border-2 border-dashed rounded-xl p-10 text-center cursor-pointer transition-all bg-white shadow-xs ${
            isDraggingOver
              ? "border-zinc-900 bg-zinc-50 scale-[0.99]"
              : "border-zinc-300 hover:border-zinc-400 hover:bg-zinc-50/50"
          }`}
        >
          <span className="mx-auto w-12 h-12 rounded-xl bg-zinc-100 flex items-center justify-center text-zinc-800 mb-3 border border-zinc-200">
            <Upload className="h-5 w-5" />
          </span>
          <span className="block text-sm font-semibold text-zinc-900 mb-1">Chọn video hoặc kéo thả vào đây</span>
          <span className="block text-xs text-zinc-500">
            Xóa logo Gemini/Veo và metadata C2PA &middot; Video không rời khỏi máy bạn
          </span>
        </button>
        <input
          type="file"
          ref={fileInputRef}
          accept="video/*"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.[0]) loadFile(e.target.files[0]);
          }}
        />
        {errorBox}
      </div>
    );
  }

  return (
    <div className="bg-white rounded-xl border border-zinc-200 p-3.5 shadow-xs space-y-3">
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-zinc-100 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-semibold text-zinc-900 truncate">{file.name}</span>
          <span className="text-zinc-500 shrink-0">({formatBytes(file.size)})</span>
        </div>
        <button
          type="button"
          onClick={() => loadFile(null)}
          className="shrink-0 text-zinc-500 hover:text-zinc-900 px-2 py-0.5 rounded hover:bg-zinc-100 transition-colors"
        >
          Đổi video
        </button>
      </div>

      <div ref={playersRef} className={`grid gap-3 ${resultUrl ? "sm:grid-cols-2" : ""}`}>
        <figure className="space-y-1.5">
          <video src={originalUrl} controls playsInline className="w-full max-h-[60vh] rounded-lg bg-zinc-950" />
          <figcaption className="text-xs text-zinc-500 text-center">Video gốc</figcaption>
        </figure>
        {resultUrl && (
          <figure className="space-y-1.5">
            <video src={resultUrl} controls playsInline className="w-full max-h-[60vh] rounded-lg bg-zinc-950" />
            <figcaption className="text-xs text-zinc-500 text-center">Đã xóa logo</figcaption>
          </figure>
        )}
      </div>

      {errorBox}

      {isProcessing ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-zinc-600">
            <span className="flex items-center gap-1.5" aria-live="polite">
              <RotateCw className="h-3.5 w-3.5 animate-spin" />
              {STAGE_LABELS[progress.stage]}
            </span>
            <span className="font-mono font-semibold text-zinc-900">{percent}%</span>
          </div>
          <div
            role="progressbar"
            aria-label="Tiến độ xử lý video"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-1.5 bg-zinc-200 rounded-full overflow-hidden"
          >
            <div className="h-full bg-zinc-900 transition-[width]" style={{ width: `${percent}%` }} />
          </div>
          <button
            type="button"
            onClick={handleCancel}
            className="w-full py-2 px-4 bg-white border border-zinc-200 hover:bg-zinc-50 text-zinc-700 rounded-md font-medium text-xs transition-all flex items-center justify-center gap-1.5"
          >
            <X className="h-3.5 w-3.5" />
            <span>Hủy</span>
          </button>
        </div>
      ) : result && resultUrl ? (
        <div className="space-y-2">
          <p className="text-xs text-zinc-600">
            Đã xóa {result.logoKind === "veo-text" ? "chữ Veo" : "logo Gemini"} và metadata gốc &middot;{" "}
            {result.width}x{result.height}px &middot; {formatBytes(result.blob.size)}
            {result.hasAudio && result.audioKept && " · Giữ nguyên âm thanh"}
          </p>
          <p className="text-xs text-zinc-500">
            Hãy xem lại góc phải dưới trước khi dùng: cảnh nền tối có thể còn vệt mờ.
          </p>
          {result.hasAudio && !result.audioKept && (
            <p role="alert" className="text-xs text-amber-700">
              Video xuất ra không có tiếng vì định dạng âm thanh gốc không được hỗ trợ.
            </p>
          )}
          <a
            href={resultUrl}
            download={downloadName}
            className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white rounded-md font-medium text-xs transition-all shadow-xs flex items-center justify-center gap-1.5"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Tải về ({downloadName})</span>
          </a>
        </div>
      ) : (
        <button
          type="button"
          onClick={handleProcess}
          className="w-full py-2 px-4 bg-zinc-900 hover:bg-zinc-800 active:scale-[0.98] text-white rounded-md font-medium text-xs transition-all shadow-xs flex items-center justify-center gap-1.5"
        >
          <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
          <span>Xóa logo video</span>
        </button>
      )}
    </div>
  );
}
