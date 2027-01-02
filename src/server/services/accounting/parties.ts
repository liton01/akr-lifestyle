import { Prisma, type PartyType, type PrismaClient } from "@prisma/client";
import { ConflictError, NotFoundError, ValidationError, isUniqueViolation } from "@/lib/errors";
import { toMinor } from "@/lib/money";
import type { Actor } from "@/lib/permissions";
import { normalizeBdPhone } from "@/lib/utils";
import { partySchema } from "@/lib/validation/accounting";
import { writeAudit } from "@/server/audit";
import { withTransaction, type Db, type Tx } from "@/server/db";
import { assertPermission } from "@/server/services/authz";
import { postVouchers } from "./books";

/** Mobile numbers are stored one way, so the same person is found again however the number is typed. */
function storedPhone(phone: string | null | undefined): string | null {
  const trimmed = phone?.trim();
  return trimmed ? (normalizeBdPhone(trimmed) ?? trimmed) : null;
}

const nameField = (type: PartyType) => (type === "SUPPLIER" ? "newPartyName" : "customerName");

export async function requireParty(db: Db, id: string, type: PartyType) {
  const party = await db.party.findUnique({ where: { id } });
  if (!party || party.type !== type) {
    throw new ValidationError(type === "SUPPLIER" ? "Choose the supplier." : "Choose the customer.", { partyId: ["Choose one from the list."] });
  }
  return party;
}

/** Add a supplier or customer from a purchase or invoice form. The same phone number means the same party. */
export async function createParty(tx: Tx, actor: Actor, input: { type: PartyType; name: string; phone?: string | null; address?: string | null }) {
  const name = input.name.trim();
  if (name.length < 2) {
    throw new ValidationError(input.type === "SUPPLIER" ? "Choose a supplier, or enter the new supplier's name." : "Enter the customer's name.", { [nameField(input.type)]: ["Enter a name."] });
  }
  const phone = storedPhone(input.phone);
  if (phone) {
    const existing = await tx.party.findUnique({ where: { type_phone: { type: input.type, phone } } });
    if (existing) return existing;
  }
  const party = await tx.party.create({ data: { type: input.type, name, phone, address: input.address ?? null } });
  await writeAudit(tx, actor, { action: "accounting.party", entityType: "Party", entityId: party.id, metadata: { type: party.type, name } });
  return party;
}

/** Add or change a supplier or customer. What they owed (or were owed) before is posted once, when added. */
export async function saveParty(db: PrismaClient, actor: Actor, raw: unknown, today: Date) {
  assertPermission(actor, "accounting:manage");
  const input = partySchema.parse(raw);
  const data = { name: input.name, phone: storedPhone(input.phone), email: input.email, address: input.address, note: input.note };
  try {
    return await withTransaction(db, async (tx) => {
      if (input.id) {
        const existing = await tx.party.findUnique({ where: { id: input.id } });
        if (!existing) throw new NotFoundError("Not found.");
        const party = await tx.party.update({ where: { id: input.id }, data });
        await writeAudit(tx, actor, { action: "accounting.party-update", entityType: "Party", entityId: party.id, metadata: { name: party.name } });
        return party;
      }
      const party = await tx.party.create({ data: { ...data, type: input.type } });
      const opening = input.openingBalance ?? 0;
      if (opening > 0) {
        const supplier = input.type === "SUPPLIER";
        await postVouchers(tx, [
          {
            type: "JOURNAL",
            date: today,
            narration: supplier ? `Owed to ${party.name} from before` : `Owed by ${party.name} from before`,
            partyId: party.id,
            sourceKey: `party:${party.id}:opening`,
            createdById: actor.id,
            lines: supplier
              ? [{ account: "CAPITAL", debit: opening }, { account: "PAYABLE", credit: opening, partyId: party.id }]
              : [{ account: "RECEIVABLE", debit: opening, partyId: party.id }, { account: "CAPITAL", credit: opening }],
          },
        ]);
      }
      await writeAudit(tx, actor, { action: "accounting.party", entityType: "Party", entityId: party.id, metadata: { type: party.type, name: party.name } });
      return party;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError(`Another ${input.type === "SUPPLIER" ? "supplier" : "customer"} already has this phone number.`);
    throw error;
  }
}

export async function setPartyActive(db: Db, actor: Actor, id: string, isActive: boolean) {
  assertPermission(actor, "accounting:manage");
  await db.party.update({ where: { id }, data: { isActive } });
  await writeAudit(db, actor, { action: isActive ? "accounting.party-show" : "accounting.party-hide", entityType: "Party", entityId: id });
}

/**
 * What each party owes (customers) or is owed (suppliers), in poisha. Below zero means the other way
 * round. Website customers are not parties; their unpaid orders are returned as `websiteOrders`.
 */
export async function partyBalances(db: Db, ids?: string[]): Promise<{ byParty: Map<string, number>; websiteOrders: number }> {
  const rows = await db.$queryRaw<{ partyId: string | null; systemKey: string; balance: Prisma.Decimal }[]>`
    SELECT l."partyId", a."systemKey", SUM(l."debit" - l."credit") AS "balance"
    FROM "VoucherLine" l
    JOIN "Voucher" v ON v."id" = l."voucherId" AND v."status" = 'POSTED'
    JOIN "LedgerAccount" a ON a."id" = l."accountId" AND a."systemKey" IN ('RECEIVABLE', 'PAYABLE')
    ${ids ? Prisma.sql`WHERE l."partyId" IN (${Prisma.join(ids.length ? ids : [""])})` : Prisma.empty}
    GROUP BY l."partyId", a."systemKey"`;
  const byParty = new Map<string, number>();
  let websiteOrders = 0;
  for (const row of rows) {
    const balance = row.systemKey === "PAYABLE" ? -toMinor(row.balance) : toMinor(row.balance);
    if (row.partyId) byParty.set(row.partyId, (byParty.get(row.partyId) ?? 0) + balance);
    else if (row.systemKey === "RECEIVABLE") websiteOrders += balance;
  }
  return { byParty, websiteOrders };
}

export async function listParties(db: Db, filters: { type: PartyType; q?: string; dueOnly?: boolean }) {
  const q = filters.q?.trim();
  const contains = q ? { contains: q, mode: "insensitive" as const } : undefined;
  const [parties, balances] = await Promise.all([
    db.party.findMany({
      where: { type: filters.type, ...(contains ? { OR: [{ name: contains }, { phone: contains }, { email: contains }] } : {}) },
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
    }),
    partyBalances(db),
  ]);
  const rows = parties.map((party) => ({ ...party, balance: balances.byParty.get(party.id) ?? 0 }));
  return { rows: filters.dueOnly ? rows.filter((r) => r.balance !== 0) : rows, websiteOrders: balances.websiteOrders };
}
