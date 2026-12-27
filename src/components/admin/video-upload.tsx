"use client";

import { Trash2, Video } from "lucide-react";
import { useId, useState } from "react";
import { uploadFile } from "@/components/admin/image-upload";
import { MAX_VIDEO_BYTES, MAX_VIDEO_MB, VIDEO_EXTENSIONS } from "@/lib/video";

export type UploadedVideo = { url: string; storageKey: string | null; posterUrl: string | null };

const POSTER_MAX_SIZE = 1280;
const DECODE_TIMEOUT_MS = 20_000;

/**
 * Draw one frame of the video to use as its still image. This doubles as a playability check:
 * a file this browser cannot decode would not play for shoppers either.
 */
function capturePoster(file: File): Promise<File> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    const objectUrl = URL.createObjectURL(file);
    const finish = (result: File | Error) => {
      clearTimeout(timer);
      video.removeAttribute("src");
      URL.revokeObjectURL(objectUrl);
      if (result instanceof File) resolve(result);
      else reject(result);
    };
    const unplayable = () => finish(new Error("This video cannot be played in the browser. Save it as an MP4 (H.264) file and try again."));
    const timer = setTimeout(unplayable, DECODE_TIMEOUT_MS);
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.onerror = unplayable;
    video.onloadeddata = () => {
      if (!video.videoWidth) return unplayable();
      // Skip the very first frame, which is often black.
      video.currentTime = Number.isFinite(video.duration) ? Math.min(1, video.duration / 2) : 0.1;
    };
    video.onseeked = () => {
      const scale = Math.min(1, POSTER_MAX_SIZE / Math.max(video.videoWidth, video.videoHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => (blob ? finish(new File([blob], "poster.jpg", { type: "image/jpeg" })) : unplayable()), "image/jpeg", 0.9);
    };
    video.src = objectUrl;
  });
}

async function requestJson<T>(method: "POST" | "PATCH", body: unknown): Promise<T> {
  const response = await fetch("/api/admin/uploads/video", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(json.error ?? "Upload failed.");
  return json;
}

/** PUT with progress events, which fetch() does not report for uploads. */
function sendFile(url: string, headers: Record<string, string>, file: File, onProgress: (percent: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (event) => event.lengthComputable && onProgress(Math.round((event.loaded / event.total) * 100));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error("Upload failed. Please try again.")));
    xhr.onerror = () => reject(new Error("Upload failed. Check your internet connection and try again."));
    xhr.send(file);
  });
}

async function uploadVideo(file: File, onProgress: (percent: number) => void): Promise<UploadedVideo> {
  if (!(file.type in VIDEO_EXTENSIONS)) throw new Error("Upload an MP4 or WebM video.");
  if (file.size > MAX_VIDEO_BYTES) throw new Error(`Videos must be ${MAX_VIDEO_MB} MB or smaller.`);
  const poster = await capturePoster(file);
  const target = await requestJson<{ key: string; uploadUrl: string; headers: Record<string, string> }>("POST", { contentType: file.type, size: file.size });
  await sendFile(target.uploadUrl, target.headers, file, onProgress);
  const stored = await requestJson<{ key: string; url: string }>("PATCH", { key: target.key });
  return { url: stored.url, storageKey: stored.key, posterUrl: (await uploadFile(poster, "products")).url };
}

/** Optional single product video (controlled). */
export function VideoField({ video, onChange }: { video: UploadedVideo | null; onChange: (video: UploadedVideo | null) => void }) {
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const busy = progress !== null;

  return (
    <div>
      <div className="flex flex-wrap items-start gap-4">
        <div className="grid aspect-square w-40 shrink-0 place-items-center overflow-hidden rounded-lg border border-dashed border-line bg-ivory/50">
          {video ? (
            <video key={video.url} src={video.url} poster={video.posterUrl ?? undefined} controls preload="none" playsInline className="h-full w-full bg-ink object-contain" aria-label="Product video preview" />
          ) : (
            <Video className="h-7 w-7 text-muted" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-2 text-sm">
          <div className="flex flex-wrap gap-2">
            <label
              htmlFor={inputId}
              aria-disabled={busy}
              className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border border-line px-3 hover:bg-ivory aria-disabled:cursor-wait aria-disabled:opacity-60"
            >
              {busy ? `Uploading… ${progress}%` : video ? "Replace video" : "Upload video"}
            </label>
            {video && !busy ? (
              <button type="button" onClick={() => onChange(null)} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line px-3 text-danger hover:bg-ivory">
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Remove
              </button>
            ) : null}
          </div>
          <input
            id={inputId}
            type="file"
            accept={Object.keys(VIDEO_EXTENSIONS).join(",")}
            className="sr-only"
            disabled={busy}
            onChange={async (event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              setProgress(0);
              setError(null);
              try {
                onChange(await uploadVideo(file, setProgress));
              } catch (e) {
                setError(e instanceof Error ? e.message : "Upload failed.");
              } finally {
                setProgress(null);
              }
            }}
          />
          <p className="text-xs text-muted">MP4 or WebM up to {MAX_VIDEO_MB} MB. Short square clips (10–30 seconds) work best. Save the product after uploading.</p>
          {error ? (
            <p className="text-xs text-danger" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
