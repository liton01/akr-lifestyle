import type { ContactMessageStatus } from "@prisma/client";
import { ActionButton } from "@/components/admin/action-button";
import { ContactReply } from "@/components/admin/contact-reply";
import { AdminPageHeader, FilterBar, FilterField, filterInput } from "@/components/admin/ui";
import { Badge, EmptyState } from "@/components/ui/feedback";
import { Pagination } from "@/components/ui/pagination";
import { ADMIN_PAGE_SIZE } from "@/lib/constants";
import { firstParam, parsePositiveInt } from "@/lib/utils";
import { messageStatusAction } from "@/server/actions/admin/store";
import { requireStaffPage } from "@/server/auth/session";
import { getSettings } from "@/server/cache";
import { prisma } from "@/server/db";
import { notificationStatus } from "@/server/notifications/providers";
import { listContactMessages, listContactReplies } from "@/server/services/contact";

/** Whether replies can actually be emailed (a misconfigured provider counts as not ready). */
function emailDeliveryReady() {
  try {
    return notificationStatus().email.delivers;
  } catch {
    return false;
  }
}

export const metadata = { title: "Messages" };

export default async function MessagesPage({ searchParams }: PageProps<"/admin/messages">) {
  await requireStaffPage("messages:read", "/admin/messages");
  const params = await searchParams;
  const status = firstParam(params.status) as ContactMessageStatus | undefined;
  const page = parsePositiveInt(params.page, 1, 1000);
  const [settings, { rows, total }] = await Promise.all([
    getSettings(),
    listContactMessages(prisma, { status: status && ["NEW", "READ", "ARCHIVED"].includes(status) ? status : undefined, page, pageSize: ADMIN_PAGE_SIZE }),
  ]);
  const replies = await listContactReplies(prisma, rows.map((m) => m.id));
  const emailReady = emailDeliveryReady();
  const dateTime = (date: Date) => date.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: settings.general.timeZone });
  return (
    <>
      <AdminPageHeader title="Contact messages" description="Messages sent through the Contact page." />
      <FilterBar action="/admin/messages" resetHref="/admin/messages">
        <FilterField label="Status" htmlFor="status">
          <select id="status" name="status" defaultValue={status ?? ""} className={filterInput}>
            <option value="">Inbox (new & read)</option>
            <option value="NEW">New</option>
            <option value="READ">Read</option>
            <option value="ARCHIVED">Archived</option>
          </select>
        </FilterField>
      </FilterBar>
      {rows.length ? (
        <ul className="space-y-3">
          {rows.map((m) => {
            const sent = replies.get(m.id) ?? [];
            return (
              <li key={m.id} className="rounded-xl border border-line bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">
                      {m.subject} {m.status === "NEW" ? <Badge tone="warning">New</Badge> : null} {sent.length ? <Badge tone="success">Replied</Badge> : null}
                    </p>
                    <p className="text-sm text-muted">
                      {m.name} ·{" "}
                      <a href={`mailto:${m.email}`} className="hover:underline">
                        {m.email}
                      </a>
                      {m.phone ? ` · ${m.phone}` : ""} · {dateTime(m.createdAt)}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    {m.status === "NEW" ? (
                      <ActionButton action={messageStatusAction} fields={{ id: m.id, status: "READ" }}>
                        Mark read
                      </ActionButton>
                    ) : null}
                    {m.status !== "ARCHIVED" ? (
                      <ActionButton action={messageStatusAction} fields={{ id: m.id, status: "ARCHIVED" }} variant="ghost">
                        Archive
                      </ActionButton>
                    ) : null}
                  </div>
                </div>
                <p className="mt-3 whitespace-pre-wrap text-sm text-charcoal">{m.message}</p>
                {sent.length ? (
                  <ul aria-label="Replies sent" className="mt-4 space-y-3">
                    {sent.map((r) => (
                      <li key={r.id} className="rounded-lg border-l-2 border-gold bg-ivory/60 px-4 py-3">
                        <p className="text-xs font-medium text-gold-deep">
                          Reply by {r.by} · {dateTime(r.at)}
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-sm text-charcoal">{r.reply}</p>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div className="mt-4 border-t border-line pt-4">
                  <ContactReply messageId={m.id} customerName={m.name} customerEmail={m.email} emailReady={emailReady} />
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState title="No messages" />
      )}
      <Pagination page={page} pageSize={ADMIN_PAGE_SIZE} total={total} basePath="/admin/messages" searchParams={params} />
    </>
  );
}
