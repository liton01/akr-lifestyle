"use client";

import { CheckCircle2, XCircle } from "lucide-react";
import { useState } from "react";
import { FormMessage, SubmitButton } from "@/components/ui/client";
import { useActionForm } from "@/components/ui/use-action-form";
import type { ActionResult } from "@/lib/action-result";
import type { StoreSettings } from "@/lib/settings-schema";
import { saveAiSettingsAction } from "@/server/actions/admin/ai";

const field = "h-10 w-full rounded-lg border border-line bg-white px-3 text-sm focus:border-gold-dark focus:outline-none focus:ring-2 focus:ring-gold/30";
const label = "mb-1 block text-sm font-medium text-ink";
const hint = "mt-1 text-xs text-muted";

function KeyStatus({ configured, name }: { configured: boolean; name: string }) {
  return (
    <span className={`inline-flex items-center gap-1 text-xs ${configured ? "text-success" : "text-danger"}`}>
      {configured ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> : <XCircle className="h-3.5 w-3.5" aria-hidden="true" />}
      {name} {configured ? "is set" : "is not set"}
    </span>
  );
}

/** AI provider configuration (administrators). Keys are never shown or edited here. */
export function AiSettingsForm({ settings, keys }: { settings: StoreSettings["ai"]; keys: { google: boolean; openai: boolean } }) {
  const { state, pending, formProps } = useActionForm<ActionResult>(saveAiSettingsAction);
  const [provider, setProvider] = useState(settings.provider);
  const errors = state && !state.ok ? (state.fieldErrors ?? {}) : {};
  return (
    <form {...formProps} className="space-y-5">
      <FormMessage state={state} />
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" name="enabled" defaultChecked={settings.enabled} className="h-4 w-4 accent-gold-dark" />
        AKR AI is switched on
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="provider" className={label}>
            AI provider
          </label>
          <select id="provider" name="provider" value={provider} onChange={(e) => setProvider(e.target.value as typeof provider)} className={field}>
            <option value="google">Google Gemini</option>
            <option value="openai">OpenAI</option>
          </select>
          <p className={hint}>
            {provider === "openai" ? <KeyStatus configured={keys.openai} name="OPENAI_API_KEY" /> : <KeyStatus configured={keys.google} name="GOOGLE_GENERATIVE_AI_API_KEY" />}
          </p>
        </div>
        <div>
          <label htmlFor="model" className={label}>
            Default model
          </label>
          <input id="model" name="model" defaultValue={settings.model} required maxLength={100} className={field} placeholder={provider === "openai" ? "e.g. gpt-4.1-mini" : "e.g. gemini-3.5-flash-lite"} />
          {errors.model ? <p className="mt-1 text-xs text-danger">{errors.model[0]}</p> : <p className={hint}>Must be a model id your {provider === "openai" ? "OpenAI" : "Gemini"} account can use.</p>}
        </div>
      </div>
      <div>
        <label htmlFor="allowedModels" className={label}>
          Models staff may choose
        </label>
        <textarea id="allowedModels" name="allowedModels" rows={2} defaultValue={settings.allowedModels.join("\n")} className={`${field} h-auto py-2`} />
        <p className={hint}>One per line. The default model is always included.</p>
      </div>
      <div>
        <label htmlFor="instructions" className={label}>
          Assistant instructions
        </label>
        <textarea id="instructions" name="instructions" rows={4} maxLength={4000} defaultValue={settings.instructions} className={`${field} h-auto py-2`} placeholder="e.g. Keep answers brief. Our courier partner is Pathao." />
        <p className={hint}>Added to AKR AI&apos;s built-in rules. They can&apos;t override permissions or the approval step.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="maxToolSteps" className={label}>
            Tool calls per answer
          </label>
          <input id="maxToolSteps" name="maxToolSteps" type="number" min={1} max={12} defaultValue={settings.maxToolSteps} className={field} />
        </div>
        <div>
          <label htmlFor="historyMessages" className={label}>
            Messages of context
          </label>
          <input id="historyMessages" name="historyMessages" type="number" min={4} max={60} defaultValue={settings.historyMessages} className={field} />
        </div>
        <div>
          <label htmlFor="approvalExpiryMinutes" className={label}>
            Approval expires after (min)
          </label>
          <input id="approvalExpiryMinutes" name="approvalExpiryMinutes" type="number" min={5} max={1440} defaultValue={settings.approvalExpiryMinutes} className={field} />
        </div>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="maskCustomerContacts" defaultChecked={settings.maskCustomerContacts} className="mt-0.5 h-4 w-4 accent-gold-dark" />
        <span>
          <span className="font-medium">Mask customer phone numbers and emails</span>
          <span className="block text-xs text-muted">Keeps full contact details from being sent to the AI provider.</span>
        </span>
      </label>
      <SubmitButton pending={pending}>Save AI settings</SubmitButton>
    </form>
  );
}

/** The signed-in user's own preferences. */
export function AiPreferencesForm({ initial, allowedModels, defaultModel }: { initial: { language: string; model: string | null; showSuggestions: boolean }; allowedModels: string[]; defaultModel: string }) {
  const [values, setValues] = useState(initial);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const response = await fetch("/api/ai/preferences", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(values) });
      setMessage(response.ok ? { ok: true, text: "Preferences saved." } : { ok: false, text: ((await response.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't save." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="pref-language" className={label}>
            Reply language
          </label>
          <select id="pref-language" value={values.language} onChange={(e) => setValues({ ...values, language: e.target.value })} className={field}>
            <option value="AUTO">Same as my question</option>
            <option value="ENGLISH">Always English</option>
            <option value="BANGLA">Always Bangla (বাংলা)</option>
          </select>
        </div>
        <div>
          <label htmlFor="pref-model" className={label}>
            Model
          </label>
          <select id="pref-model" value={values.model ?? ""} onChange={(e) => setValues({ ...values, model: e.target.value || null })} className={field}>
            <option value="">Default ({defaultModel})</option>
            {allowedModels
              .filter((m) => m !== defaultModel)
              .map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
          </select>
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={values.showSuggestions} onChange={(e) => setValues({ ...values, showSuggestions: e.target.checked })} className="h-4 w-4 accent-gold-dark" />
        Show suggested questions in new chats
      </label>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={saving} className="inline-flex h-10 items-center rounded-lg bg-onyx px-4 text-sm font-semibold text-pearl hover:bg-ink-soft disabled:opacity-60">
          Save preferences
        </button>
        {message ? <span className={`text-sm ${message.ok ? "text-success" : "text-danger"}`}>{message.text}</span> : null}
      </div>
    </form>
  );
}
