import { notFound } from "next/navigation";
import { VoucherDocument } from "@/components/admin/accounting/print";
import { requireStaffPage } from "@/server/auth/session";
import { getSettings } from "@/server/cache";
import { prisma } from "@/server/db";
import { getVoucher } from "@/server/services/accounting/vouchers";

export const metadata = { title: "Voucher" };

export default async function PrintVoucherPage({ params }: PageProps<"/print/accounting/vouchers/[id]">) {
  const { id } = await params;
  await requireStaffPage("accounting:manage", `/admin/accounting/vouchers/${id}`);
  const [voucher, settings] = await Promise.all([getVoucher(prisma, id), getSettings()]);
  if (!voucher) notFound();
  return <VoucherDocument voucher={voucher} settings={settings} />;
}
