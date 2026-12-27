import { isAppError } from "@/lib/errors";
import { can } from "@/lib/permissions";
import { MAX_VIDEO_BYTES, MAX_VIDEO_MB } from "@/lib/video";
import { getCurrentUser } from "@/server/auth/session";
import { prisma } from "@/server/db";
import { enforceRateLimit, LIMITS } from "@/server/rate-limit";
import { isSameOrigin } from "@/server/request";
import { getStorage } from "@/server/storage";
import { confirmVideoUpload, createVideoUpload, isVideoKey, videoContentType } from "@/server/storage/videos";

/**
 * Product video upload, in three steps:
 *   POST  { contentType, size } → where to send the file (a signed storage URL, or PUT below)
 *   PUT   ?key=                 → receives the file; only used with STORAGE_PROVIDER=local
 *   PATCH { key }               → verifies the stored file and returns its public URL
 */
async function authorise(request: Request) {
  if (!isSameOrigin(request)) return { error: Response.json({ error: "Invalid origin." }, { status: 403 }) };
  const user = await getCurrentUser();
  if (!user) return { error: Response.json({ error: "Please sign in." }, { status: 401 }) };
  if (!can(user.role, "product:write")) return { error: Response.json({ error: "You do not have permission to upload here." }, { status: 403 }) };
  return { user };
}

function failure(error: unknown) {
  if (isAppError(error)) return Response.json({ error: error.message }, { status: error.status });
  console.error("[video upload] failed", error);
  return Response.json({ error: "Upload failed. Please try again." }, { status: 500 });
}

export async function POST(request: Request) {
  const auth = await authorise(request);
  if (auth.error) return auth.error;
  try {
    await enforceRateLimit(prisma, `upload:${auth.user.id}`, LIMITS.upload[0], LIMITS.upload[1]);
    const body = (await request.json().catch(() => ({}))) as { contentType?: unknown; size?: unknown };
    return Response.json(await createVideoUpload(String(body.contentType ?? ""), Number(body.size)));
  } catch (error) {
    return failure(error);
  }
}

export async function PUT(request: Request) {
  const auth = await authorise(request);
  if (auth.error) return auth.error;
  const storage = getStorage();
  if (storage.signUpload) return Response.json({ error: "Not found." }, { status: 404 });
  const key = new URL(request.url).searchParams.get("key") ?? "";
  if (!isVideoKey(key)) return Response.json({ error: "Invalid upload." }, { status: 400 });
  if (Number(request.headers.get("content-length") ?? "0") > MAX_VIDEO_BYTES) {
    return Response.json({ error: `Videos must be ${MAX_VIDEO_MB} MB or smaller.` }, { status: 413 });
  }
  try {
    // Keys are single-use: an existing file is never overwritten.
    if (await storage.head(key, 1)) return Response.json({ error: "Invalid upload." }, { status: 409 });
    await storage.put(key, Buffer.from(await request.arrayBuffer()), videoContentType(key));
    return new Response(null, { status: 204 });
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(request: Request) {
  const auth = await authorise(request);
  if (auth.error) return auth.error;
  try {
    const body = (await request.json().catch(() => ({}))) as { key?: unknown };
    const key = String(body.key ?? "");
    if (!isVideoKey(key)) return Response.json({ error: "Invalid upload." }, { status: 400 });
    return Response.json(await confirmVideoUpload(key));
  } catch (error) {
    return failure(error);
  }
}
