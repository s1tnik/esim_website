import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { z } from 'zod';
import { currentUser } from '@/lib/auth/http';
import { getDb } from '@/lib/db/client';
import { staffOrder, staffRole } from '@/lib/admin/orders';
import { AdminOrderCard } from '@/components/admin-order-view';

export const metadata = { title: 'Карточка заказа', robots: { index: false, follow: false } };

export default async function OrderDetails({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect('/login');
  if (!staffRole(user.role)) notFound();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const order = await staffOrder(getDb(), user.role, id);
  if (!order) notFound();
  return <main className="shell min-h-[70vh] space-y-6 py-10">
    <Link href="/admin/orders" className="underline">← К заказам</Link>
    <AdminOrderCard order={order} />
  </main>;
}
