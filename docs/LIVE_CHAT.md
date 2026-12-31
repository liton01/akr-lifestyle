# Live chat: ShopBuddy and staff in one chat box

Every customer has one ongoing conversation with the store. ShopBuddy (the AI) answers signed-in
customers first; a question it can't answer goes to **Admin → Live chat**, and the staff reply appears
in the customer's chat box.

**Live Chat needs no account.** A first chat opens with a welcome screen and a form for name and phone
number. Visitors are recognised by a cookie for 60 days, on that browser only. If they sign in later,
the chat moves into their account. ShopBuddy still needs an account, because it looks up orders.

## How a question reaches staff

| When | What happens |
|---|---|
| ShopBuddy doesn't have the answer, only staff can help, or the customer asks for a person | ShopBuddy calls its `sendToTeam` tool. The customer can keep chatting with it while the question waits. |
| The AI itself fails (no internet, free quota used up) | The customer's message goes to the team automatically instead of showing an error. |
| The customer picks **Live Chat** in the contact menu, or **Our team** above the message box | Their messages go straight to the team. |
| `GOOGLE_GENERATIVE_AI_API_KEY` is not set | Only Live Chat is offered. |

After a staff reply the customer's next message goes to the team. **Mark resolved** hands signed-in
customers back to ShopBuddy; a visitor's next message opens the chat again.

- **Who can answer:** administrators and store managers (`messages:read`).
- **Email:** staff get an email when a customer starts waiting, at most one per chat every 15 minutes. It
  goes to `STORE_NOTIFICATION_EMAIL`, or to the contact email in Settings when that is not set.
- **Names:** each signed-in customer can rename ShopBuddy and choose what it calls them (the pencil in the chat).
- **New chat** hides earlier messages from the customer and the AI. Staff still see them.

## How it works

| Part | File |
|---|---|
| Tables `SupportChat` (one per customer) and `SupportMessage` | `prisma/schema.prisma` |
| Rules: who sees what, status changes, replies | `src/server/services/live-chat.ts` |
| ShopBuddy's instructions, reply stream and hand-over | `src/server/assistant/agent.ts` |
| Customer API and chat box | `src/app/api/assistant/route.ts`, `src/components/store/assistant/` |
| Welcome screen and name/phone form | `src/components/store/assistant/chat-start.tsx` |
| Whose chat a request may see (account or cookie) | `src/server/chat-session.ts` |
| Staff inbox | `src/app/admin/inbox/page.tsx`, `src/components/admin/live-chat.tsx` |

There is no permanent connection, because the free hosting has none: the browser asks for news every
4–5 seconds while a chat or the inbox is open, less often otherwise, and stops when the tab is hidden or
unused for 10–15 minutes (`src/components/ui/use-polling.ts`). That lets the free database go to sleep.
