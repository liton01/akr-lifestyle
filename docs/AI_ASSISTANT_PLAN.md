# AKR AI: staff assistant analysis and design (Steps 1 and 2)

Status: **approved and implemented** (see [AI_ASSISTANT.md](AI_ASSISTANT.md) for what was built and tested). This file is the original analysis and design.
Every model, field, function and permission name below was copied from the source, with file and
line references where useful.

Contents

1. [Existing architecture overview](#1-existing-architecture-overview)
2. [Database model mapping](#2-database-model-mapping)
3. [Existing API and service mapping](#3-existing-api-and-service-mapping)
4. [Recommended AI architecture](#4-recommended-ai-architecture)
5. [Required new AI components](#5-required-new-ai-components)
6. [Required database changes (Step 2 design)](#6-required-database-changes-step-2-design)
7. [Security considerations](#7-security-considerations)
8. [Development roadmap](#8-development-roadmap)
9. [Decisions needed before implementation](#9-decisions-needed-before-implementation)

---

## 1. Existing architecture overview

| Area | What exists |
|---|---|
| Framework | Next.js 16.4 App Router (`src/proxy.ts` replaces middleware), React 19.3, TypeScript strict, Tailwind 4 |
| Data | PostgreSQL + Prisma 6.19. 3 migrations. Money is `DECIMAL(12,2)`, all maths in integer poisha (`src/lib/money.ts`) |
| Auth | better-auth 1.7 (email + password, 30-day sessions, cookie prefix `akr`, inactive users cannot get a session). `src/server/auth/auth.ts`, `session.ts` |
| Authorisation | Role → permission matrix in `src/lib/permissions.ts`, enforced in three layers: page guard `requireStaffPage`, action guard `requireActionPermission`, service guard `assertPermission` |
| Business logic | `src/server/services/*.ts` (pure functions taking `db` + `actor`), called by server actions in `src/server/actions/**` wrapped in `runAction` |
| Admin panel | `src/app/admin/**`, 29 pages. Server components with GET filter forms and `?page=` pagination, a nav filtered by permission (`src/components/admin/nav.ts`) |
| Reporting | `src/server/services/reports.ts` plus hand-rolled SVG charts (`src/components/admin/column-chart.tsx`); no chart library |
| AI today | **ShopBuddy**, the customer assistant: AI SDK `ai@7.0.173` + `@ai-sdk/react` + `@ai-sdk/google` (Gemini). `POST /api/assistant`, read-only tools scoped to the signed-in customer |
| Infra | Postgres-backed rate limiter (`ApiRateLimit`), audit log (`writeAudit`), email/SMS providers, SSLCommerz, local/S3 image storage, cron maintenance route |
| Tests | Vitest unit (5 files) + integration on a real test DB (5 files), Playwright end-to-end (2 specs) |

### Folder structure (relevant parts)

```
prisma/schema.prisma, migrations/, seed.ts, seed-demo-catalog.ts
src/proxy.ts                         optimistic session-cookie check for /admin, /account, /print
src/app/(store)/                     storefront (+ ShopBuddy widget in layout.tsx)
src/app/admin/                       admin panel: layout.tsx, page.tsx (dashboard), orders, products,
                                     inventory, customers, returns, reports, discounts, coupons,
                                     banners, categories, brands, attributes, delivery, settings,
                                     staff, audit, notifications, messages
src/app/api/                         assistant, admin/uploads, auth, cron, health, payments, search
src/server/services/                 business logic (orders, inventory, reports, customers, …)
src/server/actions/                  server actions (admin/catalog, admin/orders, admin/store, …)
src/server/assistant/tools.ts        ShopBuddy tools
src/server/{audit,rate-limit,request,env,db,cache}.ts
src/lib/permissions.ts               roles and permissions
src/components/{ui,admin,store}/     shared UI, admin UI, storefront UI
```

### Module status for the requested areas

| # | Area | Status in the code |
|---|---|---|
| 4 | Order management | Complete: placement (idempotent, transactional), state machine, cancel, shipping, COD collection, notes, history, print |
| 5 | Product management | Complete: products, variants, images, categories (tree), brands, attributes, archive/delete rules |
| 6 | Inventory and stock | Complete: per-variant stock, movement ledger, manual adjust, low-stock alerts. **No purchase or receiving type** |
| 7 | Purchase management | **Does not exist.** No model, service, page or enum value |
| 8 | Supplier management | **Does not exist** |
| 9 | Sales and payments | Complete: COD + SSLCommerz, payment attempts, refunds (recorded manually), returns |
| 10 | Customers | Complete: list, detail with lifetime value, activate/deactivate, admin note, addresses |
| 11 | Admin panel | Complete (see the page list above) |
| 12 | Auth and authorisation | Complete. `admin:access` is defined but never used |
| 13 | API and services | See section 3 |
| 14 | Reusable UI | Strong set (section 3.4) |
| 15 | Reporting and dashboard | Sales summary, daily trend, status breakdown, top products, payment split, catalogue counts, low stock, CSV exports. **No profit/margin report**, although `OrderItem.costPriceSnapshot` is stored on every line |

---

## 2. Database model mapping

Roles: `CUSTOMER, ADMIN, STORE_MANAGER, INVENTORY_MANAGER`. All IDs are `String @id @default(cuid())`
except `User.id` (generated by better-auth, no default). There is no `@@map`, so table names equal model names.

### 2.1 Models relevant to the AI assistant

| Model | Key fields (exact names) | AI use |
|---|---|---|
| `Order` | `orderNumber` (unique), `userId?`, `status: OrderStatus`, `paymentStatus`, `paymentMethod`, `customerName`, `customerPhone`, `customerEmail?`, `shippingAddress` (Json), `shippingDistrict`, `subtotal`, `itemDiscountTotal`, `couponDiscount`, `deliveryFee`, `total`, `paidAmount`, `refundedAmount`, `courierName?`, `trackingNumber?`, `paymentDueBy?`, `confirmedAt?`, `shippedAt?`, `deliveredAt?`, `cancelledAt?`, `cancelReason?`, `adminNote?`, `createdAt` | Order tools, sales tools |
| `OrderItem` | `orderId`, `productId?`, `variantId?`, `productName`, `sku`, `variantName?`, `finalUnitPrice`, `quantity`, `lineTotal`, `couponDiscount`, **`costPriceSnapshot?`**, `returnedQuantity` | Top products, **margin** |
| `OrderStatusHistory` | `orderId`, `fromStatus?`, `toStatus`, `note?`, `actorType` (CUSTOMER/STAFF/SYSTEM), `actorId?`, `createdAt` | Order timeline |
| `Payment` | `orderId`, `method`, `status: PaymentAttemptStatus`, `amount`, `transactionId`, `verifiedAt?` | Payment questions |
| `Refund` | `orderId`, `returnRequestId?`, `amount`, `method: RefundMethod`, `status: RefundStatus`, `reason`, `completedAt?` | Refund totals |
| `ReturnRequest` / `ReturnItem` | `returnNumber`, `orderId`, `status: ReturnStatus`, `reason`, `restockedAt?`, `resolvedAt?` / `orderItemId`, `quantity`, `restock` | Returns questions |
| `Product` | `name`, `slug`, `sku`, `categoryId`, `brandId?`, `price`, `compareAtPrice?`, **`costPrice?`** (needs `product:view-cost`), `salePrice?`, `lowStockThreshold` (default 5), `status: ProductStatus`, `soldCount` | Catalogue, stock value |
| `ProductVariant` | `productId`, `sku`, `name`, `price?`, `costPrice?`, `isActive` | Stock per SKU |
| `Inventory` | `variantId` (unique), `quantity` (CHECK ≥ 0), `lowStockThreshold?` | Stock balance |
| `InventoryMovement` | `variantId?`, `sku`, `productName`, `type: InventoryMovementType`, `quantityChange`, `quantityBefore`, `quantityAfter`, `reason?`, `orderId?`, `returnRequestId?`, `actorId?`, `createdAt` | Stock history |
| `Category` / `Brand` | `name`, `slug`, `parentId?` / `name`, `slug`, `isActive` | Grouping |
| `User` + `CustomerProfile` + `Address` | `name`, `email`, `role`, `isActive`, `lastLoginAt?` / `phone?`, `adminNote?` / `fullName`, `phone`, `district` | Customer questions (PII, see section 7) |
| `Discount` / `Coupon` / `CouponUsage` | `type`, `value`, `scope`, `startsAt?`, `endsAt?`, `isActive` / `code`, `usageLimit?`, `usedCount` / `discountAmount` | Promotion questions |
| `DeliveryZone` | `name`, `districts[]`, `fee`, `freeDeliveryThreshold?`, `estimatedDays?` | Delivery questions |
| `Setting` | `key` (id), `value` (Json), `updatedById?`, `updatedAt` | **Reused for AI configuration** |
| `AuditLog` | `actorId?`, `actorEmail?`, `action`, `entityType`, `entityId?`, `metadata?`, `ipAddress?`, `createdAt` | **Reused for AI audit events** |
| `ContactMessage`, `NotificationLog` | status, subject / channel, status | Optional later tools |

### 2.2 Enums used by AI tools

| Enum | Values |
|---|---|
| `OrderStatus` | PENDING, CONFIRMED, PROCESSING, PACKED, SHIPPED, DELIVERED, CANCELLED, RETURNED |
| `PaymentStatus` | PENDING, PAID, FAILED, PARTIALLY_REFUNDED, REFUNDED |
| `PaymentMethod` | COD, SSLCOMMERZ |
| `InventoryMovementType` | INITIAL_STOCK, ORDER_PLACED, ORDER_CANCELLED, RETURN_RESTOCK, MANUAL_ADJUSTMENT |
| `ReturnStatus` | REQUESTED, APPROVED, REJECTED, RECEIVED, CLOSED |
| `RefundMethod` | CASH, BKASH, NAGAD, ROCKET, BANK_TRANSFER, GATEWAY, OTHER |

### 2.3 Gaps

- **Suppliers and purchasing:** a case-insensitive search for supplier, vendor, purchase, procure, receive and stock-in across the schema and all migration SQL finds nothing. The only "received" is `ReturnStatus.RECEIVED`, which is about customer returns. Goods from suppliers can only be entered as `MANUAL_ADJUSTMENT` with free text. There is no purchase cost history, supplier balance or supplier payment.
- **Margin:** `OrderItem.costPriceSnapshot` is written at order time but no report reads it.
- **No** expense, warehouse/location, review or wishlist models.

---

## 3. Existing API and service mapping

### 3.1 Services the AI tools can reuse directly (all read-only)

| Service (file) | Function | Notes |
|---|---|---|
| `orders.ts` | `listAdminOrders(db, filters)` :484 | Filters: `q` (order number, name, phone), `status`, `paymentStatus`, `paymentMethod`, `from`/`to`, `sort`. Returns `{rows,total}` |
| | `getAdminOrder(db, id)` :529, `getOrderByNumber(db, orderNumber)` :545 | Full order with items, history, payments, refunds, returns |
| `inventory.ts` | `listInventory(db, { q, stock: all/in/low/out, categoryId, sort, page, pageSize })` :224 | Stock per variant with state |
| | `inventorySummary(db)` :284 | skuCount, totalUnits, in/low/out counts, retailValue, costValue (poisha) |
| | `listMovements(db, { variantId, type, page, pageSize })` :313 | Stock ledger |
| | `stockState(qty, threshold)` :218 | in / low / out |
| `reports.ts` | `salesSummary(db, from, to)` :34 | gross, completed, refunds, net, cancelled, AOV |
| | `dailyTrend(db, from, to, tz)` :59, `statusBreakdown` :80, `topProducts(db, from, to, take)` :90, `paymentMethodSplit` :104, `catalogCounts(db, now)` :114, `lowStockList(db, take)` :140 | |
| `customers.ts` | `listCustomers` :15, `getCustomerDetail(db, id)` :52 | Lifetime value, order count |
| `products.ts` | `listAdminProducts(db, …)` :468 | |
| `period.ts`, `dates.ts` | `resolvePeriod` :8, `startOfTodayInZone` :31, `startOfMonthInZone` :36 | Store time-zone periods |
| `settings.ts` / `cache.ts` | `loadStoreSettings`, `getSettings` | Time zone, store name |

**Important:** these read functions do **not** check permissions themselves (pages guard them). Every AI
tool must therefore check the permission itself, using the same permission the matching admin page uses.

### 3.2 Write services (for future approval-gated actions)

`updateOrderStatus` (`order:update`), `updateOrderShipping`, `updateAdminNote`, `markCodPaid`,
`cancelOrder`, `recordRefund` (`order:refund`), `reviewReturn` / `receiveReturn` / `closeReturn`,
`adjustStock` (`inventory:adjust`), `setProductStatus` (`product:write`). All of them already call
`assertPermission`, `writeAudit` and run in transactions. An approved AI action calls these exact
functions, so no business logic is duplicated.

### 3.3 Route handlers

| Route | Auth | Purpose |
|---|---|---|
| `POST /api/assistant` | same-origin + signed-in customer, rate limit `assistant:{userId}` 30/600 s | ShopBuddy (Gemini) |
| `POST /api/admin/uploads` | same-origin + session + per-folder permission, 60/600 s | Image upload |
| `GET,POST /api/auth/[...all]` | better-auth | Auth |
| `GET,POST /api/cron/maintenance` | Bearer `CRON_SECRET` | Expire unpaid orders, purge |
| `GET /api/health` | none | DB ping |
| `/api/payments/sslcommerz/*` | provider signature + validation API | Payment callbacks |
| `GET /api/search/suggest` | none, 120/60 s | Search box |
| `GET /admin/reports/export/{orders,inventory}` | session + `reports:view` / `reports:inventory` | CSV |

Server actions follow one pattern: `"use server"` → `runAction` → `requireActionPermission` → zod →
service → `refresh()`.

### 3.4 Reusable UI

- `src/components/ui`: `Button`, `ButtonLink`, `Badge`, `Alert`, `EmptyState`, `Spinner`, `Field`/`Input`/`Select`/`Textarea`/`Checkbox`, `ConfirmSubmit` (native `<dialog>`), `FlashMessage`, `Pagination`, `Money`, `RichText`, `useActionForm`
- `src/components/admin/ui.tsx`: `AdminPageHeader`, `Panel`, `Table`/`Th`/`Td`/`EmptyRow`, `FilterBar`, `StatCard`, `DefinitionList`
- Charts: `ColumnChart`, `SalesByDayChart`, `OrdersByDayChart`, `PeriodFilter`
- ShopBuddy: markdown formatter, typing indicator, launcher and panel patterns (`src/components/store/assistant/*`)

### 3.5 Permission matrix (exact)

A = ADMIN, SM = STORE_MANAGER, IM = INVENTORY_MANAGER

| Permission | Roles | | Permission | Roles |
|---|---|---|---|---|
| `dashboard:view` | A SM IM | | `order:read` | A SM IM |
| `dashboard:view-sales` | A SM | | `order:update` | A SM |
| `product:read` | A SM IM | | `order:refund` | A SM |
| `product:write` | A SM | | `customer:read` | A SM |
| `product:delete` | A | | `customer:manage` | A |
| `product:view-cost` | A | | `staff:manage` | A |
| `catalog:write` | A SM | | `settings:write` | A |
| `inventory:read` | A SM IM | | `reports:view` | A SM |
| `inventory:adjust` | A IM | | `reports:inventory` | A SM IM |
| `promotion:write` | A SM | | `audit:view` | A |
| `delivery:write` | A SM | | `messages:read` | A SM |
| `admin:access` | A SM IM (unused) | | | |

---

## 4. Recommended AI architecture

```
Admin UI (floating sidebar on every admin page  +  /admin/ai dashboard)
   │  useChat (AI SDK UI, streaming)          same-origin fetch, session cookie
   ▼
/api/ai/chat  ──►  auth (staff + ai:use) ─► rate limit ─► zod ─► ownership check
   │
   ▼
AI Agent service ── Prompt Manager (role, permissions, language, store time zone)
   │             ── Context Manager (history window, trimming)
   │             ── Provider service (model from AI settings; OpenAI)
   ▼
Tool Registry ── filters tools to the user's permissions (the model never sees the rest)
   │            each call: zod input ─► permission re-check ─► existing service ─► Prisma
   │            ─► structured, size-limited output ─► AiToolExecution log
   ▼
Response handler ── streams to UI; on finish saves messages, token usage and title
Approval service ── write actions become AiActionApproval (PENDING) and run only after a human approves
```

Design principles:

- **One registry, many tools.** A tool is a small definition (name, description, permission, zod input,
  `run`). Adding a tool never touches the agent or the route.
- **Reuse services, never SQL.** Tools call the functions in section 3. The model never writes SQL or
  gets general database access.
- **Read now, write later.** Every Step 5 tool is read-only. Write actions are registered as approval
  actions that call the existing write services after approval.
- **Provider-agnostic.** The provider service returns a model from the AI settings (OpenAI by default).
  Switching models is a settings change, not a code change.
- **Separate from ShopBuddy.** The staff assistant has its own route, tools, rate-limit key and
  permissions. Display pieces (markdown renderer, typing indicator) are shared, not duplicated.

---

## 5. Required new AI components

### 5.1 Backend (`src/server/ai/`)

| Component | File | Responsibility |
|---|---|---|
| Provider service | `provider.ts` | Build the model from settings + server-only key; map provider errors |
| Configuration | `config.ts` | Load and validate the `ai` settings group; `isAiConfigured()` |
| Prompt manager | `prompts.ts` | System prompt: role, allowed tools, language (Bangla/English/auto), store name, time zone, today's date, money rules |
| Context manager | `context.ts` | Load the conversation history from the DB (not trusted from the client), cap messages and tokens |
| Conversation service | `conversations.ts` | Create, list, get, rename, delete, always `where: { id, userId }` |
| Message service | `messages.ts` | Save user and assistant messages with parts, model and token usage |
| Tool registry | `tools/registry.ts` | `defineTool()`, permission filter, validation, logging, error mapping, output size cap |
| Tools | `tools/orders.ts`, `inventory.ts`, `sales.ts`, `reports.ts` | Step 5 tools (section 5.3) |
| Agent service | `agent.ts` | `streamText` with tools, step limit, finish handling |
| Response handler | `response.ts` | Stream response, persistence on finish, user-safe errors |
| Approval service | `approvals.ts` | Propose, approve, reject, expire, execute (re-validate and re-check permission at execution) |

API routes (`src/app/api/ai/`): `chat` (POST, streaming), `conversations` (GET), `conversations/[id]`
(GET, PATCH rename, DELETE), `approvals/[id]` (POST approve/reject), `preferences` (GET/PUT).

### 5.2 Frontend

- `src/components/admin/ai/`: floating launcher + right-hand chat sidebar (mounted in `src/app/admin/layout.tsx`, loaded lazily), message renderer (markdown, tables, report cards), copy button, confirmation dialog for approvals.
- `src/app/admin/ai/`: Overview, Chat (`/admin/ai/chat/[id]`), History, Suggested questions, Business insights, Activity history, Approval center, Settings.
- A new "AI" group in `ADMIN_NAV` (`src/components/admin/nav.ts`).

### 5.3 Step 5 tools mapped to existing services

| Tool | Existing service | Permission |
|---|---|---|
| `getPendingOrders` | `listAdminOrders({ status: "PENDING" })` | `order:read` |
| `getTodayOrders` | `listAdminOrders({ from: startOfTodayInZone })` | `order:read` |
| `getOrderDetails` | `getOrderByNumber` / `getAdminOrder` | `order:read` |
| `getOrdersByStatus` | `listAdminOrders({ status })` | `order:read` |
| `searchOrdersByCustomer` | `listAdminOrders({ q })` (name / phone / order no.) | `order:read` |
| `getStockBalance` | `listInventory({ q })` | `inventory:read` |
| `getLowStockProducts` | `listInventory({ stock: "low" })` | `inventory:read` |
| `getOutOfStockProducts` | `listInventory({ stock: "out" })` | `inventory:read` |
| `getStockHistory` | `listMovements({ variantId, type })` | `inventory:read` |
| `getTodaySales` | `salesSummary(startOfToday, now)` | `dashboard:view-sales` |
| `getMonthlySales` | `salesSummary` + `dailyTrend` for the month | `dashboard:view-sales` |
| `getSalesSummary` | `salesSummary(resolvePeriod(...))` | `reports:view` |
| `getTopSellingProducts` | `topProducts(from, to, take)` | `reports:view` |
| `getBusinessSummary` | `catalogCounts` + `statusBreakdown` + `lowStockList` (+ `salesSummary` if allowed) | `dashboard:view` |
| `getInventoryReport` | `inventorySummary` + `listInventory` low/out (cost only with `product:view-cost`) | `reports:inventory` |
| `getSalesReport` | `salesSummary` + `dailyTrend` + `paymentMethodSplit` + `topProducts` | `reports:view` |
| `getPurchaseHistory`, `getPendingPurchases`, `getSupplierDetails`, `getSupplierPayments`, `getPurchaseReport` | **No data exists** (section 2.3) | Decision 4 |

New read logic needed (added to the existing `reports.ts`, not a new module): an optional
**margin summary** from `OrderItem.costPriceSnapshot`, visible only with `product:view-cost`.

### 5.4 New permissions (code change in `src/lib/permissions.ts`, no database change)

| Permission | Roles | Allows |
|---|---|---|
| `ai:use` | A, SM, IM | Use the assistant. The tools offered still depend on the user's other permissions |
| `ai:approve` | A, SM | Approve or reject AI-proposed actions. The approver must also hold the action's own permission |
| `ai:manage` | A | AI settings, everyone's AI activity |

---

## 6. Required database changes (Step 2 design)

### 6.1 Reuse first

| Requested | Decision | Why |
|---|---|---|
| AIConversation | **New** `AiConversation` | No existing equivalent |
| AIMessage | **New** `AiMessage` | |
| AIToolExecution | **New** `AiToolExecution` | High volume, structured; doesn't belong in `AuditLog` |
| AIActionApproval | **New** `AiActionApproval` | |
| AIUserPreference | **New** `AiUserPreference` | 1:1 with `User`, like `CustomerProfile` |
| AIConfiguration | **Reuse `Setting`** with key `"ai"` | `Setting` is the store's key/value settings table, with zod validation, cache invalidation and `updatedById` already in place |
| AIAuditLog | **Reuse `AuditLog`** via `writeAudit` | Same fields needed (actor, action, entity, metadata). Actions such as `ai.conversation.delete`, `ai.approval.approve`, `ai.action.execute`, `ai.settings.update` then show up in the existing Audit page |

Naming follows the existing `ApiRateLimit` convention (`Ai…`, not `AI…`). IDs use `@default(cuid())`.
Doc comments use `///`. Enum values are upper case.

### 6.2 Proposed Prisma schema (additions only)

```prisma
// ─────────────────────────────────────────────────────────────────────────────
// AI assistant (staff)
// ─────────────────────────────────────────────────────────────────────────────

enum AiMessageRole {
  USER
  ASSISTANT
}

enum AiToolExecutionStatus {
  RUNNING
  SUCCEEDED
  FAILED
  /// Refused before running (missing permission or invalid input).
  DENIED
}

enum AiApprovalStatus {
  PENDING
  APPROVED
  REJECTED
  EXPIRED
  CANCELLED
  EXECUTED
  FAILED
}

enum AiLanguage {
  AUTO
  ENGLISH
  BANGLA
}

/// A staff member's chat thread with the AI assistant. Deleting it removes its messages;
/// tool executions and approvals are kept (conversationId set to null) for the audit trail.
model AiConversation {
  id            String   @id @default(cuid())
  userId        String
  user          User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  title         String   @default("New conversation")
  /// Model used for the latest reply, e.g. "gpt-4.1-mini".
  model         String?
  lastMessageAt DateTime @default(now())
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt

  messages       AiMessage[]
  toolExecutions AiToolExecution[]
  approvals      AiActionApproval[]

  @@index([userId, lastMessageAt])
}

/// One chat message. `parts` holds the structured message parts (text, tool calls and results)
/// so the conversation can be shown again exactly; `content` is its plain text.
model AiMessage {
  id             String         @id @default(cuid())
  conversationId String
  conversation   AiConversation @relation(fields: [conversationId], references: [id], onDelete: Cascade)
  role           AiMessageRole
  content        String
  parts          Json
  model          String?
  inputTokens    Int?
  outputTokens   Int?
  finishReason   String?
  errorMessage   String?
  createdAt      DateTime       @default(now())
  updatedAt      DateTime       @updatedAt

  toolExecutions AiToolExecution[]

  @@index([conversationId, createdAt])
}

/// Every tool the assistant ran: who asked, the validated input, a size-limited result,
/// the outcome and timing. Kept when the conversation is deleted.
model AiToolExecution {
  id             String                @id @default(cuid())
  conversationId String?
  conversation   AiConversation?       @relation(fields: [conversationId], references: [id], onDelete: SetNull)
  messageId      String?
  message        AiMessage?            @relation(fields: [messageId], references: [id], onDelete: SetNull)
  userId         String?
  user           User?                 @relation(fields: [userId], references: [id], onDelete: SetNull)
  /// The provider's id for this call, used to match results to calls.
  toolCallId     String
  toolName       String
  /// Permission the tool required (from src/lib/permissions.ts).
  permission     String?
  input          Json
  /// Result, truncated to a size limit.
  output         Json?
  status         AiToolExecutionStatus @default(RUNNING)
  errorCode      String?
  errorMessage   String?
  durationMs     Int?
  completedAt    DateTime?
  createdAt      DateTime              @default(now())
  updatedAt      DateTime              @updatedAt

  approval AiActionApproval?

  @@index([conversationId, createdAt])
  @@index([userId, createdAt])
  @@index([toolName, createdAt])
  @@index([status, createdAt])
}

/// A change the assistant proposed (e.g. "mark order AKR… as Shipped"). Nothing runs until a
/// staff member who holds `requiredPermission` approves it; the payload is re-validated then.
model AiActionApproval {
  id                 String           @id @default(cuid())
  conversationId     String?
  conversation       AiConversation?  @relation(fields: [conversationId], references: [id], onDelete: SetNull)
  toolExecutionId    String?          @unique
  toolExecution      AiToolExecution? @relation(fields: [toolExecutionId], references: [id], onDelete: SetNull)
  requestedById      String?
  requestedBy        User?            @relation("AiApprovalRequestedBy", fields: [requestedById], references: [id], onDelete: SetNull)
  /// Registered action key, e.g. "order.updateStatus".
  actionType         String
  /// Plain-language description shown in the confirmation dialog.
  summary            String
  payload            Json
  requiredPermission String
  entityType         String?
  entityId           String?
  status             AiApprovalStatus @default(PENDING)
  decidedById        String?
  decidedBy          User?            @relation("AiApprovalDecidedBy", fields: [decidedById], references: [id], onDelete: SetNull)
  decidedAt          DateTime?
  decisionNote       String?
  executedAt         DateTime?
  result             Json?
  errorMessage       String?
  expiresAt          DateTime
  createdAt          DateTime         @default(now())
  updatedAt          DateTime         @updatedAt

  @@index([status, expiresAt])
  @@index([requestedById, createdAt])
  @@index([conversationId])
  @@index([entityType, entityId])
}

/// Per-user assistant preferences (one row per user, created on first change).
model AiUserPreference {
  userId          String     @id
  user            User       @relation(fields: [userId], references: [id], onDelete: Cascade)
  language        AiLanguage @default(AUTO)
  /// Preferred model; must be one of the models allowed in the AI settings.
  model           String?
  showSuggestions Boolean    @default(true)
  createdAt       DateTime   @default(now())
  updatedAt       DateTime   @updatedAt
}
```

Lines added to the existing `User` model. These are **Prisma relation fields only**, and the `User`
table in PostgreSQL does not change:

```prisma
  aiConversations      AiConversation[]
  aiToolExecutions     AiToolExecution[]
  aiApprovalsRequested AiActionApproval[] @relation("AiApprovalRequestedBy")
  aiApprovalsDecided   AiActionApproval[] @relation("AiApprovalDecidedBy")
  aiPreference         AiUserPreference?
```

AI configuration stored in `Setting` (key `"ai"`), validated by a zod schema added to
`src/lib/settings-schema.ts`. The API key is **never** stored here; it stays in `.env`.

```jsonc
{
  "enabled": true,
  "provider": "openai",
  "defaultModel": "gpt-4.1-mini",
  "allowedModels": ["gpt-4.1-mini", "gpt-4.1"],
  "maxToolSteps": 6,
  "historyMessages": 30,
  "messagesPerTenMinutes": 40,
  "approvalExpiryMinutes": 30,
  "maskCustomerContacts": true
}
```

### 6.3 Model explanations

| Model | Purpose | Lifecycle |
|---|---|---|
| `AiConversation` | One thread per chat; a user can have many. Listed by `lastMessageAt` | Owner can rename and delete. Delete cascades to messages only |
| `AiMessage` | User and assistant turns. `parts` lets the UI redraw tables and report cards from history; token fields support cost tracking | Written once (user message on send, assistant message on finish) |
| `AiToolExecution` | Execution history for every tool call: input, output, status, error, duration, permission | `RUNNING` → `SUCCEEDED` / `FAILED` / `DENIED`. Kept after the conversation is deleted |
| `AiActionApproval` | Human-in-the-loop for any change the AI proposes | `PENDING` → `APPROVED` → `EXECUTED` / `FAILED`, or `REJECTED` / `EXPIRED` / `CANCELLED` |
| `AiUserPreference` | Language (auto / English / Bangla), preferred model, suggestions on/off | Upserted when changed |

### 6.4 Entity relationship diagram

```mermaid
erDiagram
  User ||--o{ AiConversation : owns
  User ||--o| AiUserPreference : has
  User ||--o{ AiToolExecution : "ran (SetNull)"
  User ||--o{ AiActionApproval : "requested (SetNull)"
  User ||--o{ AiActionApproval : "decided (SetNull)"
  AiConversation ||--o{ AiMessage : "contains (Cascade)"
  AiConversation ||--o{ AiToolExecution : "logs (SetNull)"
  AiConversation ||--o{ AiActionApproval : "proposes (SetNull)"
  AiMessage ||--o{ AiToolExecution : "triggered (SetNull)"
  AiToolExecution ||--o| AiActionApproval : "write action"
  User ||--o{ AuditLog : "existing, reused"
  User ||--o{ Setting : "existing, key ai"

  AiConversation {
    string id PK
    string userId FK
    string title
    datetime lastMessageAt
  }
  AiMessage {
    string id PK
    string conversationId FK
    enum role
    json parts
  }
  AiToolExecution {
    string id PK
    string conversationId FK
    string userId FK
    string toolName
    enum status
  }
  AiActionApproval {
    string id PK
    string toolExecutionId FK
    string requestedById FK
    string decidedById FK
    enum status
    datetime expiresAt
  }
  AiUserPreference {
    string userId PK
    enum language
  }
```

### 6.5 Relationship with the existing `User` model

- Staff identity is the existing better-auth `User` (`role` ∈ ADMIN / STORE_MANAGER / INVENTORY_MANAGER). No new user or role tables.
- Conversations and preferences belong to one user (`Cascade`, the same as `Session`, `Address` and `CustomerProfile`). Users are normally deactivated, not deleted.
- Logs and approvals reference users with `SetNull`, the same as `AuditLog.actorId` and `InventoryMovement.actorId`, so history survives.
- Approvals have two user links (requester and decider), so they need named relations.

### 6.6 Migration impact analysis

| Item | Impact |
|---|---|
| New objects | 4 enum types, 5 tables, 11 indexes (1 unique), 10 foreign keys, all declared on the new tables |
| Verified | `prisma validate` passes on a scratch copy with these additions. `prisma migrate diff` against the current schema produces only `CREATE TYPE`, `CREATE TABLE`, `CREATE INDEX` and `ALTER TABLE "Ai…" ADD CONSTRAINT` statements. No statement touches an existing table |
| Existing tables | **No `ALTER`, no data change.** `User` gains Prisma relation fields only |
| Data risk | None to business records: the migration only creates objects |
| Locks | Adding foreign keys to `"User"` takes a brief lock on `User`. It is instant at this size, but run it outside peak hours in production |
| Process | `prisma migrate dev --create-only --name ai_assistant` → review the SQL → apply to dev → `prisma migrate deploy` in production (already in `docs/DEPLOYMENT.md`) |
| Rollback | Drop the 5 tables and 4 types (a down script is supplied with the migration); no business data is touched |
| Tests | The integration `resetDatabase` truncates all public tables, so the new tables are included automatically; test DB setup runs `migrate deploy` |
| Growth | Messages and tool logs grow with use. Add a retention job to the existing cron route (for example, trim tool outputs older than 180 days) in a later phase |

---

## 7. Security considerations

1. **Authentication:** every `/api/ai/*` route requires a session (`getCurrentUser`), a staff role, `ai:use`, and the same-origin check (`isSameOrigin`), the same as the uploads route.
2. **Authorisation per tool:** the registry offers the model only the tools the user's permissions allow, and **re-checks the permission inside each tool** (the read services do not check themselves). An Inventory Manager never gets sales or customer tools; cost price appears only with `product:view-cost`.
3. **Ownership:** conversations are always queried with `where: { id, userId: user.id }`. Someone else's conversation returns 404, never 403, to avoid leaking that it exists.
4. **History from the database:** the server loads the conversation history from PostgreSQL. It never trusts history sent by the browser, so the client cannot forge earlier tool results.
5. **Input validation:** zod on every route body, query and tool input; length caps on messages; limits on page size and date ranges (reusing `resolvePeriod`'s 366-day cap).
6. **Rate limiting:** `hitRateLimit(prisma, "ai:{userId}", …)` plus a per-request tool-step limit, to control cost and abuse.
7. **No arbitrary queries:** tools call fixed service functions only. There is no SQL tool and no generic "query a table" tool.
8. **Write safety:** the AI can only *propose* changes (`AiActionApproval`). Execution happens after explicit approval and re-validates the payload. It re-checks that the approver holds the action's permission, and calls the existing write services, which audit and use transactions. Approvals expire.
9. **Prompt injection:** customer-entered text (order notes, names, contact messages) reaches the model through tool results. It is marked as data in the prompt, and because no tool can act without approval, injected instructions cannot change data.
10. **Privacy (data sent to OpenAI):** tool results are minimised and capped. Customer phone and email are masked by default (`maskCustomerContacts`), as `NotificationLog` already does. Review OpenAI's API data-retention terms for your account.
11. **Secrets:** `OPENAI_API_KEY` is read only through `src/server/env.ts` (server-only). It is never stored in `Setting`, sent to the browser or logged. Provider errors are mapped to safe messages.
12. **Audit:** tool calls are logged in `AiToolExecution`. Conversation deletions, approvals, executions and settings changes go to the existing `AuditLog` and show on `/admin/audit`.
13. **Headers:** the CSP `connect-src 'self'` is unchanged; the browser only calls the store's own API and OpenAI is called server-side.

---

## 8. Development roadmap

| Phase | Step | Deliverable | Checks |
|---|---|---|---|
| 0 | Approval | Decisions in section 9 | |
| 1 | Step 2 | Prisma models, reviewed migration, applied to the dev DB; AI settings group; new permissions | `prisma validate`, migration SQL review, existing tests still pass |
| 2 | Step 3 | `src/server/ai/*`, `/api/ai/chat` + conversation endpoints, real OpenAI streaming, persistence | Unit tests (prompts, registry), integration tests (ownership, auth, rate limit), live smoke test with your key |
| 3 | Step 5 | Tool registry + 16 tools (orders, inventory, sales, reports) | One integration test per tool against the test DB (permission allowed/denied, output shape) |
| 4 | Step 4 | Admin floating sidebar + `/admin/ai` dashboard (overview, chat, history, suggestions, insights, activity, approvals, settings) | Browser check: desktop, mobile, dark sidebar, Bangla input; e2e smoke |
| 5 | Later | First approval-gated write actions (e.g. order status, stock adjustment) | Approval tests |
| 6 | Separate project | Purchasing & suppliers module, then the purchase tools | (Decision 4) |

**Order note:** I recommend building Step 5 (tools) before Step 4 (UI). The chat screens need real
tools to show tables and reports. With that order, nothing in the UI uses mock data.

### Integration conflicts to manage

- **AI stack:** the project already uses the Vercel AI SDK (`ai@7`). Adding the separate `openai` SDK would create a second, parallel stack (decision 2).
- **Two assistants:** ShopBuddy (customers, `/api/assistant`) and AKR AI (staff, `/api/ai/*`) stay separate in routes, tools, rate-limit keys and permissions.
- **Admin layout:** the launcher must be a lazily loaded client island in `src/app/admin/layout.tsx`, so the admin pages keep their current speed.
- **Existing files that will be edited** (on approval only): `prisma/schema.prisma` (additions), `src/lib/permissions.ts` (3 permissions), `src/lib/settings-schema.ts` + `settings-defaults.ts` (`ai` group), `src/server/env.ts` (key), `src/components/admin/nav.ts` (AI group), `src/app/admin/layout.tsx` (launcher), `src/server/rate-limit.ts` (limit), `.env.example`.
- **Bangla text:** the current fonts (Inter, Cormorant) have no Bengali glyphs, so browsers fall back to a system font. Adding Noto Sans Bengali through `next/font` would give consistent rendering.
- **Time zone:** some admin pages hard-code `Asia/Dhaka`; AI tools will use the settings time zone, the same as the reports.

---

## 9. Decisions needed before implementation

1. **Approve the schema in section 6:** 5 new tables, with AI config reusing `Setting` and AI audit reusing `AuditLog`.
2. **OpenAI integration approach:**
   - *Recommended:* AI SDK + `@ai-sdk/openai` (Vercel's official OpenAI provider). It reuses the `ai` package already installed, streams straight into the chat UI with `useChat`, supports tool calling, and can switch between OpenAI and Gemini in settings.
   - *Alternative:* the `openai` npm SDK directly. This adds a second AI stack with custom streaming and UI glue.
3. **API key:** an `OPENAI_API_KEY` is needed for Steps 3 to 5. If you don't have one yet, the same code can run on the existing Gemini key until you do.
4. **Purchase and supplier tools:** there is no purchase or supplier data to read.
   - *Recommended:* skip those 5 tools now and build a Purchasing & Suppliers module as a separate project. That module needs new business tables and admin screens.
   - *Alternative:* build that module first, before the AI work.
