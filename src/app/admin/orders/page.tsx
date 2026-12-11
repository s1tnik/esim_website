import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth/http';
import { getDb } from '@/lib/db/client';
import { staffOrders, staffRole } from '@/lib/admin/orders';
import { StaffRetry } from '@/components/staff-retry';
export const metadata = { title: 'Очередь заказов', robots: { index: false, follow: false } };
export default async function Orders({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const user = await currentUser(); if (!user) redirect('/login'); if (!staffRole(user.role)) notFound();
  const filter = (await searchParams).filter === 'all' ? 'all' : 'attention';
  const orders = await staffOrders(getDb(), user.role, filter);
  return <main className="shell min-h-[70vh] space-y-6 py-10"><h1 className="text-3xl">Заказы</h1><nav className="flex gap-5"><Link className="underline" href="/admin/orders">Требуют внимания</Link><Link className="underline" href="/admin/orders?filter=all">Последние 100</Link></nav>
    <p className="text-sm text-muted-foreground">Оплата, выдача профиля и отправка письма учитываются отдельно. При неизвестном результате закупки запускается только сверка существующей операции.</p>
    {!orders.length && <p>Заказов в этой очереди нет.</p>}{orders.map(order => <article key={order.id} className="space-y-4 rounded-2xl border p-5"><h2 className="break-all font-semibold">Заказ {order.id}</h2>{order.simulation && <p className="font-semibold">Локальная симуляция — реальные деньги и связь не используются</p>}<p>{order.channel} · {order.status} · {(order.totalMinor / 100).toLocaleString('ru-RU')} {order.currency}</p><p className="text-sm">Создан: {new Date(order.createdAt).toLocaleString('ru-RU', { timeZone: 'UTC' })} UTC</p><p className="text-sm">Оплата: {order.payments.map(p => `${p.status}${p.testMode ? ' (тест)' : ''}`).join(', ') || (order.simulation ? 'имитация предоплаты маркетплейса' : 'Платёж не создан')}</p>
    {order.items.map(item => <section key={item.id} className="space-y-2 border-t pt-3"><h3>{item.position + 1}. {item.planName}</h3><p className="text-sm">Профиль: {item.esim ? 'готов' : 'ожидается'} · Закупка: {item.supplierOperation?.status ?? 'не начата'}{item.refundedAt ? ' · Возврат выполнен' : ''}</p>{item.deliveries.map(d => <p key={d.destination} className="text-sm">Доставка {d.destination}: {d.status}, попыток: {d.attempts}</p>)}{!item.refundedAt && !['CANCELED', 'REFUNDED'].includes(order.status) && <div className="flex flex-wrap gap-3">{!item.esim && item.supplierOperation && order.paidAt && <StaffRetry itemId={item.id} type="reconcile" />}{item.esim && item.deliveries.some(d => d.destination === 'email' && d.status === 'FAILED') && <StaffRetry itemId={item.id} type="mail" />}</div>}</section>)}</article>)}
  </main>;
}
