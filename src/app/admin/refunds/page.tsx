import { notFound, redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth/http';
import { RefundAdmin } from '@/components/refund-admin';
export const metadata = { title: 'Возвраты покупателям', robots: { index: false, follow: false } };
export default async function Refunds({ searchParams }: { searchParams: Promise<{ orderId?: string }> }) {
  const user = await currentUser(); if (!user) redirect('/login'); if (user.role !== 'ADMIN') notFound();
  const query = await searchParams;
  return <main className="shell min-h-[70vh] space-y-6 py-10"><h1 className="text-3xl">Возвраты покупателям</h1><p className="text-sm text-muted-foreground">Выбор позиций фиксирует исходные денежные доли. Возврат считается выполненным после подтверждения провайдера. Пока доступен только локальный симулятор; Ozon не подключён.</p><RefundAdmin initialOrderId={query.orderId} /></main>;
}
