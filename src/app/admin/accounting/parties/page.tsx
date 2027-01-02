import type { PartyType } from "@prisma/client";
import Link from "next/link";
import { AccountingNotices, ListTotals, Tabs, textLink } from "@/components/admin/accounting/parts";
import { PartyForm } from "@/components/admin/accounting/record-forms";
import { AdminPageHeader, EmptyRow, FilterBar, FilterField, filterInput, Panel, Table, Td, Th } from "@/components/admin/ui";
import { ButtonLink } from "@/components/ui/button";
import { Badge } from "@/components/ui/feedback";
import { formatBDT } from "@/lib/money";
import { firstParam } from "@/lib/utils";
import { prisma } from "@/server/db";
import { listParties } from "@/server/services/accounting/parties";
import { openAccounting } from "../page-context";

export const metadata = { title: "Suppliers and customers" };
const PATH = "/admin/accounting/parties";

export default async function PartiesPage({ searchParams }: PageProps<"/admin/accounting/parties">) {
  const { upToDate } = await openAccounting(PATH);
  const params = await searchParams;
  const type: PartyType = firstParam(params.type) === "CUSTOMER" ? "CUSTOMER" : "SUPPLIER";
  const supplier = type === "SUPPLIER";
  const q = firstParam(params.q);
  const due = firstParam(params.due) === "1";
  const { rows, websiteOrders } = await listParties(prisma, { type, q, dueOnly: due });
  const owed = rows.reduce((sum, r) => sum + Math.max(r.balance, 0), 0);

  return (
    <>
      <AdminPageHeader title="Suppliers & dues" description="Who you owe, who owes you, and every entry between you." />
      <AccountingNotices upToDate={upToDate} />
      <Tabs
        label="Suppliers or customers"
        items={[
          { href: PATH, label: "Suppliers", active: supplier },
          { href: `${PATH}?type=CUSTOMER`, label: "Customers with an account", active: !supplier },
        ]}
      />
      <FilterBar action={PATH} resetHref={supplier ? PATH : `${PATH}?type=CUSTOMER`}>
        <input type="hidden" name="type" value={type} />
        <FilterField label="Search" htmlFor="q">
          <input id="q" name="q" type="search" defaultValue={q} placeholder="Name or phone" className={`${filterInput} w-60`} />
        </FilterField>
        <label className="flex h-9 items-center gap-2 text-sm">
          <input type="checkbox" name="due" value="1" defaultChecked={due} className="h-4 w-4 accent-gold-dark" /> Only with a balance
        </label>
      </FilterBar>
      <Table>
        <thead>
          <tr>
            <Th>Name</Th>
            <Th>Phone</Th>
            <Th align="right">{supplier ? "You owe" : "Owes you"}</Th>
            <Th align="right">Advance</Th>
            <Th />
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <EmptyRow colSpan={5}>{q || due ? "Nobody matches these filters." : supplier ? "No suppliers yet. Add one below, or while entering a purchase." : "No customers yet. They are added when an invoice has a phone number."}</EmptyRow>
          ) : null}
          {rows.map((party) => (
            <tr key={party.id}>
              <Td>
                <Link href={`${PATH}/${party.id}`} className={textLink}>
                  {party.name}
                </Link>{" "}
                {party.isActive ? null : <Badge tone="neutral">Hidden</Badge>}
              </Td>
              <Td>{party.phone ?? "–"}</Td>
              <Td align="right">{party.balance > 0 ? formatBDT(party.balance) : "–"}</Td>
              <Td align="right">{party.balance < 0 ? formatBDT(-party.balance) : "–"}</Td>
              <Td align="right">
                {party.isActive ? (
                  <ButtonLink size="sm" variant="ghost" href={`/admin/accounting/vouchers/new?type=${supplier ? "PAYMENT" : "RECEIPT"}&party=${party.id}`}>
                    {supplier ? "Pay" : "Receive"}
                  </ButtonLink>
                ) : null}
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
      <ListTotals
        items={[
          { label: supplier ? "You owe in total" : "They owe in total", value: formatBDT(owed) },
          ...(supplier || websiteOrders === 0 ? [] : [{ label: "Delivered website orders still to be paid", value: formatBDT(websiteOrders) }]),
        ]}
      />
      <Panel title={supplier ? "Add a supplier" : "Add a customer"} className="mt-8 max-w-3xl">
        <PartyForm key={type} type={type} />
      </Panel>
    </>
  );
}
