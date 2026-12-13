import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth/http';
import { getDb } from '@/lib/db/client';
import { staffOrders, staffRole } from '@/lib/admin/orders';
import { OrderAttention } from '@/components/admin-order-view';
import { AdminOrderList, AdminOrderSearch } from '@/components/admin-order-search';
export const metadata = { title: 'Заказы', robots: { index: false, follow: false } };

export default async function Orders({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const user = await currentUser();
  if (!user) redirect('/login');
  if (!staffRole(user.role)) notFound();
  const filter = (await searchParams).filter === 'all' ? 'all' : 'attention';
  const orders = await staffOrders(getDb(), user.role, filter);
  return <main className="shell min-h-[70vh] space-y-6 py-10">
    <h1 className="m-0 text-3xl">Заказы</h1>
    <AdminOrderSearch canSearchEmail={user.role === 'ADMIN'} />
    <nav className="flex flex-wrap gap-5" aria-label="Списки заказов">
      <Link className="underline" href="/admin/orders">Требует внимания</Link>
      <Link className="underline" href="/admin/orders?filter=all">Последние 100</Link>
    </nav>
    {filter === 'attention' ? <OrderAttention orders={orders} />
      : orders.length ? <AdminOrderList orders={orders} /> : <p>Заказов пока нет.</p>}
  </main>;
}
