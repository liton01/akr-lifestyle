import { notFound } from "next/navigation";
import { StaffInvoiceDocument } from "@/components/admin/accounting/print";
import { requireStaffPage } from "@/server/auth/session";
import { getSettings } from "@/server/cache";
import { prisma } from "@/server/db";
import { getInvoice } from "@/server/services/accounting/invoices";

export const metadata = { title: "Invoice" };

export default async function PrintInvoicePage({ params }: PageProps<"/print/accounting/invoices/[id]">) {
  const { id } = await params;
  await requireStaffPage("accounting:manage", `/admin/accounting/sales/${id}`);
  const [invoice, settings] = await Promise.all([getInvoice(prisma, id), getSettings()]);
  if (!invoice) notFound();
  return <StaffInvoiceDocument invoice={invoice} settings={settings} />;
}
