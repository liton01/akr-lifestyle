# AKR AI: staff AI assistant

AKR AI is an AI management assistant for AKR Lifestyle staff. It lives in the admin panel (a
floating sidebar on every admin page) and in a dedicated AI dashboard (`/admin/ai`). It answers
questions about orders, stock, sales and finance from the live PostgreSQL database, in English or
Bangla. It can **prepare** order and stock changes, which only run after a person approves them.

The design and analysis behind it are in [AI_ASSISTANT_PLAN.md](AI_ASSISTANT_PLAN.md). The
customer-facing **ShopBuddy** (`/api/assistant`) is a separate assistant and is unchanged.

---

## 1. Completed features

| Area | What works | How it was verified |
|---|---|---|
| Conversations | Multiple conversations per user; history saved in PostgreSQL; rename; delete (owner only); context window loaded from the database; older tool results trimmed to save tokens | Integration tests (ownership, deletion, context) |
| Chat | Streaming replies, Markdown with tables, structured result cards, copy reply, stop, auto-scroll, error messages, suggested questions (filtered by role), English and Bangla | Live model tests (English, Bangla); see section 7 for UI status |
| Order reads (Step 6) | Pending, today, yesterday, by status (incl. cancelled/delivered), unprocessed (pending + confirmed), awaiting payment (online unpaid + COD not yet collected), search by customer name/phone/email, order details by full or partial number, count by status | Integration tests per tool, real data |
| Order writes (Step 6) | Confirm, process, cancel (with reason), update status (state-machine transitions only), all through approval | Integration tests incl. bypass/duplicate/expiry/stale-state |
| Inventory (Step 7) | Stock balance (available / committed to unshipped orders / on hand), low stock, out of stock, highest stock, movement history, valuation (cost only for cost-permitted roles), fast movers, slow movers, restock recommendations | Integration tests |
| Stock adjustment (Step 7) | Add / remove / set with a reason, through approval and the existing `adjustStock` service | Integration tests |
| Sales and finance (Step 9) | Today / yesterday / weekly / monthly / any period, this month vs same days last month, best sellers, top customers, sales by category, collected vs outstanding payments, profit and loss | Integration tests compare results with the dashboard's own `salesSummary` |
| Reports | Business summary, inventory report, sales report | Integration tests |
| Approval Center (Steps 10/11) | Pending actions with full details and warnings, two-step Approve, Reject, history with requester, decider and result | Service-level integration tests |
| AI Activity | Every tool call with user, action, tool, entity reference, status, duration; filters | Data verified by tests |
| AI Settings | Provider (Gemini / OpenAI), model, allowed models, custom instructions, limits, contact masking (administrators); permission matrix; personal preferences (language, model, suggestions) | Typecheck, build |
| Business Insights | Sales trend chart, month-over-month, best sellers, categories, inventory health, restock, fast/slow movers, payments | Build; data from the tested services |
| Purchases / suppliers (Step 8) | **Not built.** There are no purchase or supplier tables, and you chose to skip this. The assistant and dashboard say so plainly | n/a |

---

## 2. Implemented architecture

```
Admin page ── AiLauncher (floating, lazy-loaded) ─┐
/admin/ai/* ── AiChatWorkspace ───────────────────┤  useChat (AI SDK UI, streaming)
                                                  ▼
POST /api/ai/chat ── guard: same-origin · session · staff · ai:use · rate limit · zod
        │
        ▼
agent.ts ── save user message ─ context.ts (history from DB) ─ prompts.ts (role, language, rules)
        │   provider: config.ts (Gemini or OpenAI from AI settings, key from env)
        ▼
registry.ts ── only the user's permitted tools are offered
        │   per call: log RUNNING → re-check permission → zod → service → cap output → log result
        ▼
tools/*.ts ── existing services (orders, inventory, reports) + analytics.ts ── Prisma ── PostgreSQL
        │
        └─ request… tools ─► approvals.ts ─► AiActionApproval (PENDING)
                                   ▲
POST /api/ai/approvals/[id] ───────┘  claim once → re-check permission → verify state
                                      → existing service (transaction + audit) → result + ai.action.* audit
```

| Layer | Files |
|---|---|
| Provider and config | `src/server/ai/config.ts` (provider, model choice, safe error messages) |
| Prompt manager | `src/server/ai/prompts.ts` |
| Conversations, messages, context | `src/server/ai/conversations.ts` |
| Agent and response handler | `src/server/ai/agent.ts` |
| Tool registry | `src/server/ai/registry.ts` |
| Tools | `src/server/ai/tools/{orders,inventory,sales,reports,actions,index}.ts` (35 tools) |
| Approvals | `src/server/ai/approvals.ts` |
| Activity and usage | `src/server/ai/activity.ts` |
| Route guard | `src/server/ai/guard.ts` |
| New read analytics | `src/server/services/analytics.ts` |
| Shared result types | `src/lib/ai/types.ts` |
| UI | `src/components/admin/ai/*`, `src/app/admin/ai/*` |

**Adding a tool:** define it with `defineTool({ name, group, label, description, permissions, input, run })`
in the matching `tools/*.ts` file and add it to that file's list. The registry handles permissions,
validation, logging and wiring it to the AI. For a write tool, call `requestAction(...)` with a handler
in `approvals.ts`, never the service directly.

---

## 3. New and modified files

**New:**
- `prisma/migrations/20261212070603_ai_assistant/` (`migration.sql`, `down.sql`)
- `src/server/ai/` (agent, approvals, activity, config, conversations, format, guard, prompts, registry, tools/*)
- `src/server/services/analytics.ts`
- `src/server/actions/admin/ai.ts`
- `src/lib/ai/types.ts`
- `src/app/api/ai/` (chat, conversations, conversations/[id], approvals, approvals/[id], preferences)
- `src/app/admin/ai/` (layout, overview, chat, chat/[id], history, insights, approvals, activity, settings)
- `src/components/admin/ai/` (launcher, chat, chat-workspace, chat-context, tool-views, approval-card, markdown, suggestions, ai-tabs, conversation-actions, settings-forms)
- `tests/unit/ai.test.ts`, `tests/integration/ai-assistant.test.ts`, `tests/integration/ai-live.test.ts`, `tests/support/server-only.ts`
- `docs/AI_ASSISTANT_PLAN.md`, `docs/AI_ASSISTANT.md`

**Modified (additions only):**

| File | Change |
|---|---|
| `prisma/schema.prisma` | 4 AI enums, 5 AI models, relation fields on `User` |
| `src/lib/permissions.ts` | `ai:use` (all staff), `ai:manage` (Administrator) |
| `src/lib/settings-schema.ts`, `src/lib/settings-defaults.ts` | `ai` settings group |
| `src/server/env.ts` | `OPENAI_API_KEY` (optional) |
| `src/server/rate-limit.ts` | `aiChat` 40/10 min, `aiDecision` 30/10 min |
| `src/app/admin/layout.tsx` | Mount the floating assistant for permitted staff |
| `src/components/admin/nav.ts`, `sidebar.tsx` | "AKR AI" menu group and icons |
| `vitest.config.mts` | Test alias for the `server-only` guard |
| `package.json` | `@ai-sdk/openai` 4.0.118 (matches the installed `ai` 7.0.173) |
| `.env.example` | `OPENAI_API_KEY` |

Local only, not committed: `.env` gained `TEST_DATABASE_URL`, which points at the existing
`akrlifestyle_test` database.

---

## 4. Database migration summary

Migration `20261212070603_ai_assistant`, applied to the dev database and the test database:

- **Creates:**
  - 4 enum types: `AiMessageRole`, `AiToolExecutionStatus`, `AiApprovalStatus`, `AiLanguage`
  - 5 tables: `AiConversation`, `AiMessage`, `AiToolExecution`, `AiActionApproval`, `AiUserPreference`
  - 11 indexes and 10 foreign keys, all declared on the new tables
- **Does not touch any existing table or row.** This was verified with `prisma migrate diff` before applying.
- **Reuses:**
  - `Setting` (key `ai`) for AI configuration
  - `AuditLog` for AI audit events
- **Rollback:** `down.sql` in the migration folder drops only the AI objects. See the comment at its top.

---

## 5. API documentation

Every route requires a signed-in **staff** user with `ai:use`, taken from the session cookie. Every
state-changing route also requires a same-origin request. Errors are `{ "error": string }`, with
HTTP 400, 401, 403, 404, 409, 413, 429 or 503.

| Method and path | Body / query | Response |
|---|---|---|
| `POST /api/ai/chat` | `{ conversationId?: string \| null, message: { text: string (≤4000) } }` | AI SDK UI message stream. The first chunk's metadata has `conversationId`, `title` and `model`. Rate limit 40 per 10 minutes per user. 503 if AI is off or has no key |
| `GET /api/ai/conversations` | `?q=&page=` | `{ total, page, conversations: [{ id, title, model, lastMessageAt, messageCount }] }` (own only) |
| `GET /api/ai/conversations/[id]` | | `{ id, title, model, messages: UIMessage[] }` (owner only, otherwise 404) |
| `PATCH /api/ai/conversations/[id]` | `{ title }` | `{ id, title }` |
| `DELETE /api/ai/conversations/[id]` | | `{ ok: true }`. Messages are deleted; tool logs and approvals are kept; writes the `ai.conversation.delete` audit event |
| `GET /api/ai/approvals` | `?status=PENDING\|DONE&page=` | `{ total, page, approvals: [ApprovalView + requestedBy, decidedBy, decidedAt, createdAt, errorMessage] }` |
| `GET /api/ai/approvals/[id]` | | `ApprovalView + errorMessage, result` |
| `POST /api/ai/approvals/[id]` | `{ decision: "approve" \| "reject" \| "cancel", note? }` | `{ approvalId, status: EXECUTED \| FAILED \| REJECTED \| CANCELLED, message, result? }`. 409 if already handled or expired. Rate limit 30 per 10 minutes |
| `GET /api/ai/preferences` | | `{ language, model, showSuggestions, allowedModels, defaultModel }` |
| `PUT /api/ai/preferences` | `{ language: AUTO\|ENGLISH\|BANGLA, model: string\|null, showSuggestions }` | Saved preferences (the model must be on the allowed list) |

AI settings are saved through the server action `saveAiSettingsAction`, which requires `ai:manage`
and `settings:write`.

**Tools** (the model calls these; they are never exposed as HTTP routes):
- **Orders:** `getPendingOrders`, `getTodayOrders`, `getYesterdayOrders`, `getOrdersByStatus`, `getUnprocessedOrders`, `getOrdersAwaitingPayment`, `searchOrdersByCustomer`, `getOrderDetails`, `countOrdersByStatus`
- **Inventory:** `getStockBalance`, `getLowStockProducts`, `getOutOfStockProducts`, `getHighestStockProducts`, `getStockHistory`, `getInventoryValuation`, `getFastMovingProducts`, `getSlowMovingProducts`, `getRestockRecommendations`
- **Sales:** `getTodaySales`, `getMonthlySales`, `getSalesSummary`, `compareSalesPeriods`, `getTopSellingProducts`, `getTopCustomers`, `getSalesByCategory`, `getPaymentSummary`, `getProfitAndLoss`
- **Reports:** `getBusinessSummary`, `getInventoryReport`, `getSalesReport`
- **Actions (approval only):** `requestOrderConfirmation`, `requestOrderProcessing`, `requestOrderCancellation`, `requestOrderStatusUpdate`, `requestStockAdjustment`

### Financial definitions (Step 9)

| Figure | Definition | Source |
|---|---|---|
| Order value | Total of all orders placed in the period, including ones later cancelled | new |
| Gross sales | Orders placed in the period, excluding cancelled | existing `salesSummary` |
| Completed sales | Orders delivered in the period | existing |
| Refunds | Completed refunds in the period | existing |
| Net sales | Completed sales − refunds | existing |
| Collected payments | Successful payments (online + COD) verified in the period | `analytics.paymentCollection` |
| Outstanding | Total − paid on open orders whose payment is pending or failed | `analytics.paymentCollection` |
| Product revenue / cost | Delivered orders, units kept after returns; cost = `OrderItem.costPriceSnapshot` | `analytics.profitSummary` |
| Gross profit | Product revenue − product cost. **Not shown if any sold line has no cost** | `analytics.profitSummary` |
| Operating expenses, net profit | **Not available:** expenses aren't recorded | n/a |

---

## 6. Security implementation summary

| Requirement | Implementation |
|---|---|
| Authentication | Existing better-auth session (`getCurrentUser`). Identity is never taken from the client or the model |
| Authorisation | Staff role + `ai:use` on every route. Each tool declares the admin permission it needs. The model is offered only the permitted tools, and each call is re-checked on the server (the read services don't check permissions themselves) |
| Ownership | Conversations are always queried with `{ id, userId }`; other users get 404 |
| Input validation | zod on every route body and every tool input; message, body and date-range caps |
| Rate limiting | Postgres-backed per user: chat 40/10 min, approval decisions 30/10 min |
| Approval workflow | The AI can only create `PENDING` requests. An approval requires the action's own permission (re-checked from the session) and an explicit two-step click. It claims the request atomically (`PENDING → APPROVED` only if unexpired), re-reads the entity and refuses if it changed, runs the existing transactional service, and stores the result |
| Idempotency / duplicates / replay | Identical pending requests are reused. A request executes at most once (tested with concurrent approvals and replays); expired or decided requests are refused |
| Approval expiry | Configurable (default 30 minutes), enforced on the server |
| Audit log | `ai.action.execute`, `ai.action.fail`, `ai.action.reject`, `ai.action.cancel`, `ai.conversation.delete`, plus the services' own entries (e.g. `order.status`, `inventory.adjust`). Metadata records approval id, conversation id, tool name, action type, entity id, previous and new state, decider and result. Every tool call is also in `AiToolExecution` |
| Prompt injection | Customer-written text is cleaned and capped and marked as untrusted data in the prompt. Even if the model is tricked, it has no tool that can change data without a human approval |
| No arbitrary access | No SQL, schema, permission, settings or money-moving tools; fixed service calls only |
| Privacy | Customer phone and email are masked before reaching the AI provider (default on). Cost data only goes to `product:view-cost` roles |
| Secrets | API keys only in the server environment (`env.ts`), never in the database, responses or logs. Provider errors are mapped to safe messages |
| Business rules | Existing state machine and services. Already-confirmed or cancelled orders can't be confirmed again. Unpaid online orders can't be confirmed, processed or shipped (this protects the existing auto-expiry of their reserved stock) |

---

## 7. Test results (12 December 2026)

| Suite | Result |
|---|---|
| `npx tsc --noEmit` | Pass |
| `npx eslint .` | Pass (0 problems) |
| `npx vitest run` (all unit and integration) | **108 passed**, 3 skipped (the opt-in live tests), 12 files |
| AI unit tests (`tests/unit/ai.test.ts`) | 11 passed: periods and time zone, reorder maths, sanitising, provider errors, settings validation, permissions, prompt rules |
| AI integration tests (`tests/integration/ai-assistant.test.ts`) | 18 passed: role/tool matrix, denied and invalid calls logged, every order read, confirmation workflow, duplicate/replay/concurrent approval, unauthorised approver, customer, expiry, stale state, reject, cancel restoring stock, stock adjustment, inventory figures, finance figures against `salesSummary`, missing cost, conversation ownership |
| Live model (`AI_LIVE_TEST=1`, Gemini `gemini-3.5-flash-lite`) | 3 passed: English order question, Bangla stock question answered in Bangla, "Confirm order" only creates a pending request |
| Existing suites (regression) | All 79 earlier tests still pass |
| Production build (`next build`) | Pass. All `/api/ai/*` and `/admin/ai/*` routes compiled |
| Browser: access control | Anonymous: every AI API returns 401, cross-site/no-origin writes 403, `/admin/ai` redirects to login. Customer: AI APIs 403, `/admin/ai` redirects to the store |

**Not yet verified:**

- **The staff UI in a browser:** sidebar, dashboard pages, approval clicks. The running dev server must be restarted to load the new Prisma client, and a staff sign-in is needed.
- **OpenAI:** the provider is implemented but no OpenAI key was available.
- **Playwright:** no end-to-end tests exist for the AI UI yet.

---

## 8. Production deployment

1. Install: `npm ci`.
2. Environment (server only):
   - For Gemini: `GOOGLE_GENERATIVE_AI_API_KEY`.
   - For OpenAI: `OPENAI_API_KEY`.
   - Nothing else is new.
3. Database: `npx prisma migrate deploy`. The new migration is additive only. Take the usual backup first (`docs/DEPLOYMENT.md`). Never run `migrate reset` or `db push` in production.
4. Build and restart: `npm run build`, then restart the app. **Restart is required:** the Prisma client changed.
5. Configure: open Admin → AKR AI → Settings and choose the provider and model.
6. Reverse proxy:
   - Allow streamed responses on `/api/ai/chat` for up to 120 seconds (e.g. Nginx `proxy_read_timeout 130s;`).
   - Keep buffering off. The AI SDK sends `x-accel-buffering: no`.
   - The route declares `maxDuration = 120` for serverless platforms.
7. Logs: server errors are prefixed with `[AKR AI]`. Provider responses and keys are never logged.

On Windows development machines, stop `next dev` before running `prisma generate`, because the
running server locks the engine file. Then start it again.

---

## 9. Known limitations

- **No purchase, supplier, supplier payment, warehouse or expense data** exists in the schema. The related tools aren't built, net profit can't be calculated, and stock has a single location.
- **"Committed" stock** is derived from unshipped orders. The store has no separate reserved-stock field, because stock is deducted when an order is placed.
- **Gross profit** is hidden for any period in which a sold line has no cost price recorded.
- **Approval execution:** the approval status update and the business service run in separate transactions. If the process crashed between the two, a request could stay `APPROVED`. The service itself is idempotent, and the audit log and order history show what happened.
- **Interrupted streams:** a reply interrupted by closing the tab is saved only up to that point, and streams can't be resumed.
- **Cost controls:** usage is limited by rate limits, the tool-step limit and `maxOutputTokens`. There is no monthly token budget yet; tokens per message are recorded for monitoring.
- **Bangla font:** Bangla text uses the browser's fallback font, because the site fonts have no Bengali glyphs.

---

## 10. Recommended future improvements

1. **Purchasing & suppliers module** (schema + admin screens), then the purchase tools and reports from Step 8.
2. **Expense tracking**, so net profit can be reported.
3. **More approval-based actions:** shipping details, return approval/receipt, refund *recording*. Refunds would be high risk and need careful limits.
4. **Maintenance cron:** expire approvals and trim old AI logs and tool outputs, using the existing `/api/cron/maintenance` route.
5. **Token budgets** per user and month, and a cost view in AI Settings.
6. **Playwright end-to-end tests** for the sidebar, chat and Approval Center.
7. **Noto Sans Bengali** through `next/font`, for consistent Bangla rendering.
8. **AI-generated conversation titles** and conversation export.
