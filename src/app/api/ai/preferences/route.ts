import { z } from "zod";
import { getAiSettings } from "@/server/ai/config";
import { readJson, requireAiUser } from "@/server/ai/guard";
import { prisma } from "@/server/db";

/** GET/PUT /api/ai/preferences: the signed-in user's own AKR AI preferences. */

export async function GET(request: Request) {
  const guard = await requireAiUser(request);
  if (!guard.ok) return guard.response;
  const [preference, settings] = await Promise.all([prisma.aiUserPreference.findUnique({ where: { userId: guard.user.id } }), getAiSettings()]);
  return Response.json(
    {
      language: preference?.language ?? "AUTO",
      model: preference?.model ?? null,
      showSuggestions: preference?.showSuggestions ?? true,
      allowedModels: settings.allowedModels,
      defaultModel: settings.model,
    },
    { headers: { "cache-control": "no-store" } },
  );
}

const schema = z.object({
  language: z.enum(["AUTO", "ENGLISH", "BANGLA"]),
  model: z.string().trim().max(100).nullable(),
  showSuggestions: z.boolean(),
});

export async function PUT(request: Request) {
  const guard = await requireAiUser(request, { mutate: true });
  if (!guard.ok) return guard.response;
  const body = await readJson(request, schema);
  if (!body.ok) return body.response;
  const settings = await getAiSettings();
  const model = body.data.model && settings.allowedModels.includes(body.data.model) ? body.data.model : null;
  const saved = await prisma.aiUserPreference.upsert({
    where: { userId: guard.user.id },
    create: { userId: guard.user.id, language: body.data.language, model, showSuggestions: body.data.showSuggestions },
    update: { language: body.data.language, model, showSuggestions: body.data.showSuggestions },
  });
  return Response.json({ language: saved.language, model: saved.model, showSuggestions: saved.showSuggestions });
}
