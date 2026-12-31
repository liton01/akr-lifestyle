import type { SupportChatStatus } from "@prisma/client";
import { ChevronLeft, Headset, MessagesSquare, Sparkles } from "lucide-react";
import Link from "next/link";
import { ActionButton } from "@/components/admin/action-button";
import { ChatReplyForm, ChatThread } from "@/components/admin/live-chat";
import { AdminPageHeader } from "@/components/admin/ui";
import { Badge, EmptyState } from "@/components/ui/feedback";
import { Pagination } from "@/components/ui/pagination";
import { ADMIN_PAGE_SIZE } from "@/lib/constants";
import { DEFAULT_ASSISTANT_NAME } from "@/lib/live-chat";
import { can } from "@/lib/permissions";
import { cn, firstParam, parsePositiveInt } from "@/lib/utils";
import { resolveChatAction } from "@/server/actions/admin/live-chat";
import { requireStaffPage } from "@/server/auth/session";
import { getSettings } from "@/server/cache";
import { prisma } from "@/server/db";
import { getInboxChat, INBOX_FILTERS, listInboxChats, type InboxFilter } from "@/server/services/live-chat";

export const metadata = { title: "Live chat" };

const FILTER_LABELS: Record<InboxFilter, string> = { open: "Open", waiting: "Waiting", resolved: "Resolved" };

function StatusBadge({ status }: { status: SupportChatStatus }) {
  if (status === "WAITING") return <Badge tone="warning">Waiting</Badge>;
  if (status === "RESOLVED") return <Badge>Resolved</Badge>;
  return <Badge tone="success">Answered</Badge>;
}

export default async function LiveChatPage({ searchParams }: PageProps<"/admin/inbox">) {
  const user = await requireStaffPage("messages:read", "/admin/inbox");
  const params = await searchParams;
  const requested = firstParam(params.show) ?? "open";
  const filter = requested in INBOX_FILTERS ? (requested as InboxFilter) : "open";
  const page = parsePositiveInt(params.page, 1, 1000);
  const chatId = firstParam(params.chat);
  const [settings, { rows, total }, chat] = await Promise.all([
    getSettings(),
    listInboxChats(prisma, { filter, page, pageSize: ADMIN_PAGE_SIZE }),
    chatId ? getInboxChat(prisma, chatId) : null,
  ]);
  const dateTime = (date: Date) => date.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: settings.general.timeZone });
  const href = (next: { show?: InboxFilter; chat?: string }) => {
    const query = new URLSearchParams({ show: next.show ?? filter, ...(next.chat ? { chat: next.chat } : {}), ...(next.chat && page > 1 ? { page: String(page) } : {}) });
    return `/admin/inbox?${query}`;
  };

  return (
    <>
      <AdminPageHeader title="Live chat" description="Questions ShopBuddy couldn't answer, and customers who asked for a person. Your reply appears in the customer's chat box." />
      <div className="grid items-start gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <section aria-label="Chats" className={cn(chat && "hidden lg:block")}>
          <nav aria-label="Show chats" className="mb-3 flex gap-1 rounded-lg border border-line bg-white p-1">
            {(Object.keys(INBOX_FILTERS) as InboxFilter[]).map((key) => (
              <Link
                key={key}
                href={href({ show: key })}
                aria-current={key === filter ? "page" : undefined}
                className={cn("flex-1 rounded-md px-3 py-1.5 text-center text-sm transition-colors", key === filter ? "bg-gold/20 font-medium text-ink" : "text-muted hover:text-ink")}
              >
                {FILTER_LABELS[key]}
              </Link>
            ))}
          </nav>
          {rows.length ? (
            <ul className="overflow-hidden rounded-xl border border-line bg-white shadow-sm">
              {rows.map((row) => (
                <li key={row.id} className="border-b border-line/70 last:border-b-0">
                  <Link
                    href={href({ chat: row.id })}
                    aria-current={row.id === chat?.id ? "true" : undefined}
                    className={cn("block border-l-2 px-4 py-3 transition-colors", row.id === chat?.id ? "border-gold bg-gold/10" : "border-transparent hover:bg-ivory/60")}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className={cn("truncate text-sm", row.status === "WAITING" ? "font-semibold" : "font-medium")}>{row.person.name}</span>
                      <StatusBadge status={row.status} />
                    </span>
                    <span className="mt-0.5 block truncate text-sm text-charcoal">{row.question}</span>
                    <span className="mt-0.5 block text-xs text-muted">{row.waitingSince ? `Waiting since ${dateTime(row.waitingSince)}` : dateTime(row.lastMessageAt)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title={filter === "resolved" ? "No resolved chats" : "Nobody is waiting"} description={filter === "resolved" ? undefined : "New questions appear here by themselves."} />
          )}
          <Pagination page={page} pageSize={ADMIN_PAGE_SIZE} total={total} basePath="/admin/inbox" searchParams={{ show: filter }} />
        </section>

        {chat ? (
          <section aria-label={`Chat with ${chat.person.name}`} className="flex h-[calc(100dvh-13rem)] min-h-[28rem] flex-col overflow-hidden rounded-xl border border-line bg-white shadow-sm">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <Link href={href({})} aria-label="Back to all chats" className="grid h-9 w-9 shrink-0 place-items-center rounded-md hover:bg-ivory lg:hidden">
                  <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                </Link>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-semibold">
                    {chat.person.userId && can(user.role, "customer:read") ? (
                      <Link href={`/admin/customers/${chat.person.userId}`} className="hover:underline">
                        {chat.person.name}
                      </Link>
                    ) : (
                      chat.person.name
                    )}
                    {chat.person.userId ? null : <Badge tone="info">Visitor</Badge>}
                    <StatusBadge status={chat.status} />
                  </p>
                  <p className="flex flex-wrap gap-x-3 text-sm text-muted">
                    {chat.person.phone ? (
                      <>
                        <a href={`tel:${chat.person.phone}`} className="font-medium text-charcoal hover:underline">
                          {chat.person.phone}
                        </a>
                        <a href={`https://wa.me/88${chat.person.phone}`} target="_blank" rel="noopener noreferrer" className="hover:underline">
                          WhatsApp
                        </a>
                      </>
                    ) : null}
                    {chat.person.email ? (
                      <a href={`mailto:${chat.person.email}`} className="min-w-0 truncate hover:underline">
                        {chat.person.email}
                      </a>
                    ) : null}
                    {chat.customerName ? <span>Likes to be called {chat.customerName}</span> : null}
                  </p>
                </div>
              </div>
              {chat.status !== "RESOLVED" ? (
                <ActionButton action={resolveChatAction} fields={{ id: chat.id }}>
                  Mark resolved
                </ActionButton>
              ) : null}
            </header>

            <ChatThread lastMessageId={chat.messages.at(-1)?.id ?? null}>
              {chat.messages.map((message) => {
                const customer = message.sender === "CUSTOMER";
                const author = customer
                  ? chat.person.name
                  : message.sender === "STAFF"
                    ? (message.staffName ?? "Staff")
                    : `${chat.assistantName ?? DEFAULT_ASSISTANT_NAME} (AI)`;
                return (
                  <div key={message.id} className={cn("flex flex-col gap-1", customer ? "items-start" : "items-end")}>
                    <p className="flex items-center gap-1.5 text-xs text-muted">
                      {message.sender === "ASSISTANT" ? <Sparkles className="h-3 w-3 text-gold-deep" aria-hidden="true" /> : null}
                      <span className="font-medium text-charcoal">{author}</span> {dateTime(message.at)}
                    </p>
                    <div
                      className={cn(
                        "max-w-[85%] whitespace-pre-wrap break-words rounded-2xl border px-4 py-2.5 text-sm leading-6",
                        customer && "rounded-tl-md border-line bg-white",
                        message.sender === "ASSISTANT" && "rounded-tr-md border-dashed border-line bg-transparent text-charcoal",
                        message.sender === "STAFF" && "rounded-tr-md border-gold/40 bg-gold/15",
                      )}
                    >
                      {message.content || <span className="text-muted">Showed product or order cards.</span>}
                    </div>
                    {message.handoff ? (
                      <p className="flex max-w-[85%] items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-ink">
                        <Headset className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
                        <span className="min-w-0 break-words">
                          <span className="font-semibold">Passed to you:</span> {message.handoff}
                        </span>
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </ChatThread>

            <ChatReplyForm key={chat.id} chatId={chat.id} customerName={chat.person.name} />
          </section>
        ) : (
          <div className="hidden lg:block">
            <EmptyState icon={<MessagesSquare className="h-8 w-8" aria-hidden="true" />} title={chatId ? "This chat isn't here any more" : "Choose a chat"} description="Pick a customer on the left to read the conversation and reply." />
          </div>
        )}
      </div>
    </>
  );
}
