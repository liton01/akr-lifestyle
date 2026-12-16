import Link from "next/link";
import { DeleteConversationButton } from "@/components/admin/ai/conversation-actions";
import { EmptyRow, FilterBar, FilterField, filterInput, Table, Td, Th } from "@/components/admin/ui";
import { Pagination } from "@/components/ui/pagination";
import { firstParam, parsePositiveInt } from "@/lib/utils";
import { listConversations } from "@/server/ai/conversations";
import { requireStaffPage } from "@/server/auth/session";
import { getSettings } from "@/server/cache";
import { prisma } from "@/server/db";

export const metadata = { title: "Conversation history" };
const PAGE_SIZE = 20;

export default async function AiHistoryPage({ searchParams }: PageProps<"/admin/ai/history">) {
  const user = await requireStaffPage("ai:use", "/admin/ai/history");
  const params = await searchParams;
  const q = firstParam(params.q)?.trim().slice(0, 80) || undefined;
  const page = parsePositiveInt(params.page, 1, 1000);
  const [{ rows, total }, settings] = await Promise.all([listConversations(prisma, user.id, { q, page, pageSize: PAGE_SIZE }), getSettings()]);
  const tz = settings.general.timeZone || "Asia/Dhaka";

  return (
    <div>
      <FilterBar action="/admin/ai/history" resetHref="/admin/ai/history">
        <FilterField label="Search titles" htmlFor="q">
          <input id="q" name="q" defaultValue={q} className={`${filterInput} w-64`} placeholder="e.g. pending orders" />
        </FilterField>
      </FilterBar>
      <Table>
        <thead>
          <tr>
            <Th>Conversation</Th>
            <Th>Messages</Th>
            <Th>Model</Th>
            <Th>Last activity</Th>
            <Th align="right">Actions</Th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <EmptyRow colSpan={5}>{q ? "No conversations match." : "No conversations yet. Start one from the Chat tab."}</EmptyRow>
          ) : (
            rows.map((c) => (
              <tr key={c.id}>
                <Td>
                  <Link href={`/admin/ai/chat/${c.id}`} className="font-medium text-ink hover:text-gold-deep">
                    {c.title}
                  </Link>
                </Td>
                <Td className="tabular-nums">{c._count.messages}</Td>
                <Td className="text-xs text-muted">{c.model ?? "—"}</Td>
                <Td className="whitespace-nowrap text-xs">{c.lastMessageAt.toLocaleString("en-GB", { timeZone: tz, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}</Td>
                <Td align="right">
                  <span className="inline-flex gap-2">
                    <Link href={`/admin/ai/chat/${c.id}`} className="inline-flex h-8 items-center rounded-md border border-line px-2.5 text-xs hover:border-ink">
                      Open
                    </Link>
                    <DeleteConversationButton id={c.id} title={c.title} />
                  </span>
                </Td>
              </tr>
            ))
          )}
        </tbody>
      </Table>
      <Pagination page={page} pageSize={PAGE_SIZE} total={total} basePath="/admin/ai/history" searchParams={{ q }} />
    </div>
  );
}
