import { PurchaseForm } from "@/components/admin/accounting/goods-forms";
import { AdminPageHeader, Panel } from "@/components/admin/ui";
import { firstParam } from "@/lib/utils";
import { prisma } from "@/server/db";
import { productChoices } from "@/server/services/accounting/goods";
import { formChoices } from "@/server/services/accounting/vouchers";
import { openAccounting } from "../../page-context";

export const metadata = { title: "New purchase" };

export default async function NewPurchasePage({ searchParams }: PageProps<"/admin/accounting/purchases/new">) {
  const { today } = await openAccounting("/admin/accounting/purchases/new");
  const [{ accounts, parties }, products, params] = await Promise.all([formChoices(prisma), productChoices(prisma), searchParams]);
  const suppliers = parties.filter((p) => p.type === "SUPPLIER");
  const wanted = firstParam(params.party);
  return (
    <>
      <AdminPageHeader title="New purchase" back={{ href: "/admin/accounting/purchases", label: "Purchases" }} description="The goods are added to stock when you save. What you do not pay now stays as a due to the supplier." />
      <Panel>
        <PurchaseForm products={products} accounts={accounts} suppliers={suppliers} supplierId={suppliers.find((s) => s.id === wanted)?.id ?? ""} today={today} />
      </Panel>
    </>
  );
}
