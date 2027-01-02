import { InvoiceForm } from "@/components/admin/accounting/goods-forms";
import { AdminPageHeader, Panel } from "@/components/admin/ui";
import { firstParam } from "@/lib/utils";
import { prisma } from "@/server/db";
import { productChoices } from "@/server/services/accounting/goods";
import { formChoices } from "@/server/services/accounting/vouchers";
import { openAccounting } from "../../page-context";

export const metadata = { title: "New invoice" };

export default async function NewInvoicePage({ searchParams }: PageProps<"/admin/accounting/sales/new">) {
  const { today } = await openAccounting("/admin/accounting/sales/new");
  const [{ accounts, parties }, products, params] = await Promise.all([formChoices(prisma), productChoices(prisma), searchParams]);
  const customers = parties.filter((p) => p.type === "CUSTOMER");
  const wanted = firstParam(params.party);
  return (
    <>
      <AdminPageHeader title="New invoice" back={{ href: "/admin/accounting/sales", label: "Sales & invoices" }} description="For sales outside the website. The goods leave your stock when you save." />
      <Panel>
        {/* Only what the form shows is sent to the browser; cost prices stay on the server. */}
        <InvoiceForm products={products.map((p) => ({ ...p, cost: null }))} accounts={accounts} customers={customers} customerId={customers.find((c) => c.id === wanted)?.id ?? ""} today={today} />
      </Panel>
    </>
  );
}
