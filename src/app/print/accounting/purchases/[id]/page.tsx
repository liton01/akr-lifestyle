import { notFound } from "next/navigation";
import { PurchaseDocument } from "@/components/admin/accounting/print";
import { requireStaffPage } from "@/server/auth/session";
import { getSettings } from "@/server/cache";
import { prisma } from "@/server/db";
import { getPurchase } from "@/server/services/accounting/purchases";

export const metadata = { title: "Purchase" };

export default async function PrintPurchasePage({ params }: PageProps<"/print/accounting/purchases/[id]">) {
  const { id } = await params;
  await requireStaffPage("accounting:manage", `/admin/accounting/purchases/${id}`);
  const [purchase, settings] = await Promise.all([getPurchase(prisma, id), getSettings()]);
  if (!purchase) notFound();
  return <PurchaseDocument purchase={purchase} settings={settings} />;
}
