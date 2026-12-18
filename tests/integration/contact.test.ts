import { PrismaClient } from "@prisma/client";
import { ZodError } from "zod";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { ForbiddenError, NotFoundError } from "@/lib/errors";
import { DEFAULT_SETTINGS } from "@/lib/settings-defaults";
import { setNotificationProviders, type EmailMessage, type EmailProvider } from "@/server/notifications/providers";
import { listContactReplies, replyToContactMessage } from "@/server/services/contact";
import { createActor, resetDatabase } from "./helpers";

const db = new PrismaClient();
afterAll(() => db.$disconnect());

/** Email provider double: records what would be sent, or fails like an SMTP server that refuses the message. */
function fakeEmail(mode: "deliver" | "skip" | "fail") {
  const sent: EmailMessage[] = [];
  const provider: EmailProvider = {
    name: `fake-${mode}`,
    delivers: mode !== "skip",
    async send(message) {
      if (mode === "fail") throw new Error("550 mailbox unavailable");
      sent.push(message);
      return mode === "deliver" ? { status: "SENT" } : { status: "SKIPPED", detail: "not configured" };
    },
  };
  setNotificationProviders({ email: provider });
  return sent;
}

function createMessage(overrides: Partial<{ subject: string; message: string; status: "NEW" | "READ" | "ARCHIVED" }> = {}) {
  return db.contactMessage.create({
    data: { name: "Robi", email: "robi@example.com", subject: overrides.subject ?? "Test mail", message: overrides.message ?? "Is the camera bag back in stock?", status: overrides.status ?? "NEW" },
  });
}

describe("replying to contact messages", () => {
  beforeEach(() => resetDatabase(db));

  it("emails the customer, records the reply and marks a new message read", async () => {
    const sent = fakeEmail("deliver");
    const admin = await createActor(db, "ADMIN");
    const message = await createMessage();

    const result = await replyToContactMessage(db, admin, { id: message.id, reply: "  Yes, it is back. <b>Order today</b>!  " });

    expect(result).toMatchObject({ status: "SENT", to: "robi@example.com" });
    expect(sent).toHaveLength(1);
    const [email] = sent;
    if (!email) throw new Error("No email was sent.");
    expect(email).toMatchObject({ to: "robi@example.com", subject: "Re: Test mail", replyTo: DEFAULT_SETTINGS.general.contactEmail });
    expect(email.text).toContain("Hi Robi,");
    expect(email.text).toContain("Yes, it is back. <b>Order today</b>!");
    expect(email.text).toContain("Is the camera bag back in stock?");
    // Staff text is escaped in the HTML version.
    expect(email.html).toContain("&lt;b&gt;Order today&lt;/b&gt;");
    expect(email.html).not.toContain("<b>Order today</b>");

    expect((await db.contactMessage.findUniqueOrThrow({ where: { id: message.id } })).status).toBe("READ");
    const replies = (await listContactReplies(db, [message.id])).get(message.id);
    expect(replies?.map((r) => [r.reply, r.by])).toEqual([["Yes, it is back. <b>Order today</b>!", admin.name]]);
    const log = await db.notificationLog.findFirstOrThrow({ where: { template: "CONTACT_REPLY" } });
    expect(log).toMatchObject({ status: "SENT", provider: "fake-deliver" });
  });

  it("keeps an archived message archived and does not double the Re: prefix", async () => {
    const sent = fakeEmail("deliver");
    const admin = await createActor(db, "STORE_MANAGER");
    const message = await createMessage({ subject: "Re: delivery time", status: "ARCHIVED" });
    await replyToContactMessage(db, admin, { id: message.id, reply: "Two days inside Dhaka." });
    expect(sent.map((m) => m.subject)).toEqual(["Re: delivery time"]);
    expect((await db.contactMessage.findUniqueOrThrow({ where: { id: message.id } })).status).toBe("ARCHIVED");
  });

  it("records nothing when email is not set up or the server refuses the message", async () => {
    const admin = await createActor(db, "ADMIN");
    const message = await createMessage();

    fakeEmail("skip");
    expect((await replyToContactMessage(db, admin, { id: message.id, reply: "Hello there" })).status).toBe("SKIPPED");
    fakeEmail("fail");
    const failed = await replyToContactMessage(db, admin, { id: message.id, reply: "Hello there" });
    expect(failed.status).toBe("FAILED");

    expect((await listContactReplies(db, [message.id])).size).toBe(0);
    expect((await db.contactMessage.findUniqueOrThrow({ where: { id: message.id } })).status).toBe("NEW");
    const logs = await db.notificationLog.findMany({ where: { template: "CONTACT_REPLY" }, orderBy: { createdAt: "asc" } });
    expect(logs.map((l) => l.status)).toEqual(["SKIPPED", "FAILED"]);
  });

  it("rejects staff without message access, empty replies and unknown messages", async () => {
    const sent = fakeEmail("deliver");
    const message = await createMessage();
    const inventory = await createActor(db, "INVENTORY_MANAGER");
    const admin = await createActor(db, "ADMIN");

    await expect(replyToContactMessage(db, inventory, { id: message.id, reply: "Hello there" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(replyToContactMessage(db, admin, { id: message.id, reply: "   " })).rejects.toBeInstanceOf(ZodError);
    await expect(replyToContactMessage(db, admin, { id: "missing-id", reply: "Hello there" })).rejects.toBeInstanceOf(NotFoundError);
    expect(sent).toHaveLength(0);
  });
});
