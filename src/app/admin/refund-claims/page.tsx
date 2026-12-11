import { redirect, notFound } from 'next/navigation';
import { currentUser } from '@/lib/auth/http';
import { RefundClaimsAdmin } from '@/components/refund-claims-admin';
export const metadata = { title: 'Заявки на возврат', robots: { index: false, follow: false } };
export default async function RefundClaimsPage() {
  const user = await currentUser(); if (!user) redirect('/login'); if (!['ADMIN','SUPPORT'].includes(user.role)) notFound();
  return <main className="shell min-h-[70vh] space-y-6 py-10"><h1 className="text-3xl">Заявки на возврат</h1><p>Первое обращение, рассмотрение, решение владельца и подтверждение денежного возврата учитываются отдельно. Спорная позиция приостанавливает только своё бонусное начисление.</p><RefundClaimsAdmin /></main>;
}
