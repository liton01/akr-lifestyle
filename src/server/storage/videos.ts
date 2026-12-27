import { ValidationError } from "@/lib/errors";
import { MAX_VIDEO_BYTES, MAX_VIDEO_MB, VIDEO_EXTENSIONS, type VideoContentType } from "@/lib/video";
import { getStorage } from "@/server/storage";
import { storageKey } from "@/server/storage/images";

/** Keys produced by createVideoUpload. Nothing else can be written or confirmed through the video route. */
const VIDEO_KEY = /^products\/\d{4}\/\d{2}\/[a-z0-9]+\.(mp4|webm)$/;

export function isVideoKey(key: string) {
  return VIDEO_KEY.test(key);
}

export function videoContentType(key: string): VideoContentType {
  return key.endsWith(".webm") ? "video/webm" : "video/mp4";
}

/** Identify a video by its leading bytes: ISO media ("ftyp" box) for MP4, the EBML marker for WebM. */
export function sniffVideo(head: Buffer): VideoContentType | null {
  if (head.byteLength >= 12 && head.toString("latin1", 4, 8) === "ftyp") return "video/mp4";
  if (head.byteLength >= 4 && head.readUInt32BE(0) === 0x1a45dfa3) return "video/webm";
  return null;
}

/**
 * Reserve a key and return where the browser should PUT the file. With S3-compatible storage
 * that is a short-lived signed URL, so videos never pass through (or hit the body limit of)
 * the web server. Local storage uses this app's own route.
 */
export async function createVideoUpload(contentType: string, size: number) {
  const extension = VIDEO_EXTENSIONS[contentType as VideoContentType];
  if (!extension) throw new ValidationError("Upload an MP4 or WebM video.");
  if (!Number.isInteger(size) || size <= 0) throw new ValidationError("The file is empty.");
  if (size > MAX_VIDEO_BYTES) throw new ValidationError(`Videos must be ${MAX_VIDEO_MB} MB or smaller.`);
  const key = storageKey("products", extension);
  const direct = await getStorage().signUpload?.(key, contentType, size);
  return { key, uploadUrl: direct?.url ?? `/api/admin/uploads/video?key=${encodeURIComponent(key)}`, headers: direct?.headers ?? { "content-type": contentType } };
}

/** Check that the uploaded object really is a video of the expected type; anything else is deleted. */
export async function confirmVideoUpload(key: string) {
  const storage = getStorage();
  const object = await storage.head(key, 16);
  if (!object) throw new ValidationError("The video did not finish uploading. Please try again.");
  if (object.size > MAX_VIDEO_BYTES || sniffVideo(object.start) !== videoContentType(key)) {
    await storage.remove(key);
    throw new ValidationError(object.size > MAX_VIDEO_BYTES ? `Videos must be ${MAX_VIDEO_MB} MB or smaller.` : "The file is not a valid MP4 or WebM video.");
  }
  return { key, url: storage.publicUrl(key) };
}
