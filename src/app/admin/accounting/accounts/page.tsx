import Link from "next/link";
import { Fragment } from "react";
import { AccountingNotices, Amount } from "@/components/admin/accounting/parts";
import { AccountForm } from "@/components/admin/accounting/record-forms";
import { ActionButton } from "@/components/admin/action-button";
import { AdminPageHeader, Panel, Table, Td, Th } from "@/components/admin/ui";
import { ButtonLink } from "@/components/ui/button";
import { Badge } from "@/components/ui/feedback";
import { ACCOUNT_TYPE_LABELS } from "@/lib/accounting";
import { deleteAccountAction, setAccountActiveAction } from "@/server/actions/admin/accounting";
import { prisma } from "@/server/db";
import { accountBalances, groupByType } from "@/server/services/accounting/reports";
import { openAccounting } from "../page-context";

export const metadata = { title: "Chart of accounts" };
const PATH = "/admin/accounting/accounts";

export default async function AccountsPage() {
  const { upToDate } = await openAccounting(PATH);
  const accounts = await accountBalances(prisma);

  return (
    <>
      <AdminPageHeader
        title="Chart of accounts"
        description="Every heading money is recorded under, with its balance today. Add your own, such as another bank or a new kind of expense."
        actions={
          <ButtonLink size="sm" variant="outline" href="/admin/accounting/opening">
            Opening balances
          </ButtonLink>
        }
      />
      <AccountingNotices upToDate={upToDate} />
      <Panel title="Add an account" className="mb-6">
        <AccountForm key={accounts.length} />
      </Panel>
      <Table>
        <thead>
          <tr>
            <Th>Code</Th>
            <Th>Account</Th>
            <Th align="right">Balance</Th>
            <Th />
          </tr>
        </thead>
        <tbody>
          {groupByType(accounts).map((group) => (
            <Fragment key={group.type}>
              <tr>
                <td colSpan={4} className="px-4 pb-1 pt-5 text-xs font-semibold uppercase tracking-wider text-muted">
                  {ACCOUNT_TYPE_LABELS[group.type]}
                </td>
              </tr>
              {group.rows.map((account) => (
                <tr key={account.id} className={account.isActive ? undefined : "text-muted"}>
                  <Td className="align-top font-mono text-xs">{account.code}</Td>
                  <Td>
                    <Link href={`/admin/accounting/ledger?account=${account.id}`} className="font-medium hover:underline">
                      {account.name}
                    </Link>{" "}
                    {account.isActive ? null : <Badge tone="neutral">Hidden</Badge>}
                    {account.description ? <span className="block text-xs text-muted">{account.description}</span> : null}
                    <details className="mt-1">
                      <summary className="cursor-pointer text-xs text-muted hover:text-ink">Edit</summary>
                      <div className="mt-3 space-y-3 rounded-lg border border-line bg-ivory/30 p-4">
                        <AccountForm
                          account={{
                            id: account.id,
                            code: account.code,
                            name: account.name,
                            type: account.type,
                            isMoney: account.isMoney,
                            description: account.description,
                            typeLocked: account.used || account.systemKey !== null,
                            system: account.systemKey !== null,
                          }}
                        />
                        {account.systemKey ? (
                          <p className="text-xs text-muted">The shop posts to this account by itself, so it cannot be hidden or deleted.</p>
                        ) : (
                          <div className="flex gap-2">
                            <ActionButton action={setAccountActiveAction} fields={{ id: account.id, active: String(!account.isActive) }}>
                              {account.isActive ? "Hide" : "Show again"}
                            </ActionButton>
                            {account.used ? null : (
                              <ActionButton action={deleteAccountAction} fields={{ id: account.id }} variant="danger" confirm={{ title: `Delete ${account.name}?`, description: "Nothing was ever recorded under it.", confirmLabel: "Delete" }}>
                                Delete
                              </ActionButton>
                            )}
                          </div>
                        )}
                      </div>
                    </details>
                  </Td>
                  <Td align="right" className="align-top">
                    <Amount value={account.balance} />
                  </Td>
                  <Td align="right" className="align-top">
                    <Link href={`/admin/accounting/ledger?account=${account.id}`} className="text-sm hover:underline">
                      Ledger
                    </Link>
                  </Td>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </Table>
    </>
  );
}
