import { readLocalMedia } from "@/server/storage";

/** Parse a single "bytes=start-end" range. Null means the header should be ignored. */
function parseRange(header: string | null, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? "");
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return { start, end, valid: start <= end && start < size };
}

/**
 * Serves files from local storage (STORAGE_PROVIDER=local). With S3-compatible storage,
 * files are served directly from S3_PUBLIC_URL and this route returns 404.
 * Byte ranges are supported because browsers need them to play and seek videos.
 */
export async function GET(request: Request, context: RouteContext<"/media/[...key]">) {
  const { key } = await context.params;
  const file = await readLocalMedia(key.join("/"));
  if (!file) return new Response("Not found", { status: 404 });
  const headers = {
    "content-type": file.contentType,
    "cache-control": "public, max-age=31536000, immutable",
    "x-content-type-options": "nosniff",
    "accept-ranges": "bytes",
  };
  const size = file.body.byteLength;
  const range = parseRange(request.headers.get("range"), size);
  if (!range) return new Response(new Uint8Array(file.body), { headers });
  if (!range.valid) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
  return new Response(new Uint8Array(file.body.subarray(range.start, range.end + 1)), {
    status: 206,
    headers: { ...headers, "content-range": `bytes ${range.start}-${range.end}/${size}` },
  });
}
