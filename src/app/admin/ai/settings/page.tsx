import { Check, Minus } from "lucide-react";
import Link from "next/link";
import { AiPreferencesForm, AiSettingsForm } from "@/components/admin/ai/settings-forms";
import { Panel, Table, Td, Th } from "@/components/admin/ui";
import { can, ROLE_LABELS, STAFF_ROLES, type Permission } from "@/lib/permissions";
import { providerKeyConfigured } from "@/server/ai/config";
import { toolsForUser } from "@/server/ai/registry";
import { AI_TOOLS } from "@/server/ai/tools";
import { requireStaffPage } from "@/server/auth/session";
import { getSettings } from "@/server/cache";
import { prisma } from "@/server/db";

export const metadata = { title: "AI settings" };

const CAPABILITIES: { label: string; permission: Permission }[] = [
  { label: "Use AKR AI", permission: "ai:use" },
  { label: "Order questions", permission: "order:read" },
  { label: "Stock questions", permission: "inventory:read" },
  { label: "Sales figures", permission: "dashboard:view-sales" },
  { label: "Sales & finance reports", permission: "reports:view" },
  { label: "Profit and cost", permission: "product:view-cost" },
  { label: "Request/approve order changes", permission: "order:update" },
  { label: "Request/approve stock adjustments", permission: "inventory:adjust" },
  { label: "AI settings & everyone's activity", permission: "ai:manage" },
];

export default async function AiSettingsPage() {
  const user = await requireStaffPage("ai:use", "/admin/ai/settings");
  const [settings, preference] = await Promise.all([getSettings(), prisma.aiUserPreference.findUnique({ where: { userId: user.id } })]);
  const manage = can(user.role, "ai:manage") && can(user.role, "settings:write");

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr,24rem]">
      <div className="space-y-6">
        {manage ? (
          <Panel title="AI provider configuration" description="Applies to everyone. API keys stay in the server environment (.env) and are never shown or stored here.">
            <AiSettingsForm settings={settings.ai} keys={{ google: providerKeyConfigured("google"), openai: providerKeyConfigured("openai") }} />
          </Panel>
        ) : (
          <Panel title="AI provider configuration">
            <p className="text-sm text-muted">
              AKR AI uses {settings.ai.provider === "openai" ? "OpenAI" : "Google Gemini"} ({settings.ai.model}). Only administrators can change this.
            </p>
          </Panel>
        )}

        <Panel title="Permission settings" description="AKR AI follows each person's admin role: it can never do more than they can in the admin panel.">
          <Table>
            <thead>
              <tr>
                <Th>Capability</Th>
                {STAFF_ROLES.map((role) => (
                  <Th key={role} align="center">
                    {ROLE_LABELS[role]}
                  </Th>
                ))}
              </tr>
            </thead>
            <tbody>
              {CAPABILITIES.map((c) => (
                <tr key={c.permission}>
                  <Td>{c.label}</Td>
                  {STAFF_ROLES.map((role) => (
                    <Td key={role} align="center">
                      {can(role, c.permission) ? <Check className="mx-auto h-4 w-4 text-success" aria-label="Yes" /> : <Minus className="mx-auto h-4 w-4 text-muted" aria-label="No" />}
                    </Td>
                  ))}
                </tr>
              ))}
              <tr>
                <Td className="font-medium">AI tools available</Td>
                {STAFF_ROLES.map((role) => (
                  <Td key={role} align="center" className="font-semibold tabular-nums">
                    {toolsForUser(AI_TOOLS, { role }).length} / {AI_TOOLS.length}
                  </Td>
                ))}
              </tr>
            </tbody>
          </Table>
          <p className="mt-3 text-xs text-muted">
            To change what someone can do, change their role in{" "}
            <Link href="/admin/staff" className="text-gold-deep hover:underline">
              Staff &amp; roles
            </Link>
            . Changes are always proposed for approval; AKR AI cannot run SQL, change permissions or settings, or move money.
          </p>
        </Panel>
      </div>

      <Panel title="My preferences" description="Only affects your own chats.">
        <AiPreferencesForm
          initial={{ language: preference?.language ?? "AUTO", model: preference?.model ?? null, showSuggestions: preference?.showSuggestions ?? true }}
          allowedModels={settings.ai.allowedModels}
          defaultModel={settings.ai.model}
        />
      </Panel>
    </div>
  );
}
