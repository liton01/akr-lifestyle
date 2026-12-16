"use server";

import type { ActionResult } from "@/lib/action-result";
import { ValidationError } from "@/lib/errors";
import { runAction } from "@/server/action";
import { requireActionPermission } from "@/server/auth/session";
import { invalidateSettings } from "@/server/cache";
import { prisma } from "@/server/db";
import { updateSettingsGroup } from "@/server/services/settings";

/**
 * Save AKR AI settings (Admin → AI → Settings). Needs ai:manage; the settings service also checks
 * settings:write, validates with the "ai" zod schema and writes an audit entry. API keys are never
 * accepted here; they live only in the server environment.
 */
export async function saveAiSettingsAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("ai:manage");
    const text = (name: string) => String(formData.get(name) ?? "").trim();
    const int = (name: string) => {
      const value = Number.parseInt(text(name), 10);
      if (!Number.isFinite(value)) throw new ValidationError("Please enter whole numbers.", { [name]: ["Enter a whole number."] });
      return value;
    };
    const model = text("model");
    const allowed = [...new Set([model, ...text("allowedModels").split(/[\n,]/).map((m) => m.trim()).filter(Boolean)])];
    await updateSettingsGroup(prisma, actor, "ai", {
      enabled: formData.get("enabled") === "on",
      provider: text("provider"),
      model,
      allowedModels: allowed,
      instructions: text("instructions"),
      maxToolSteps: int("maxToolSteps"),
      historyMessages: int("historyMessages"),
      approvalExpiryMinutes: int("approvalExpiryMinutes"),
      maskCustomerContacts: formData.get("maskCustomerContacts") === "on",
    });
    invalidateSettings();
    return { ok: true, message: "AI settings saved." };
  });
}
