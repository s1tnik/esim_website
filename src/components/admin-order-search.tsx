'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { money, orderChannels, orderStatuses } from '@/lib/account/status';
import type { StaffOrder } from '@/lib/admin/orders';

export function AdminOrderList({ orders }: { orders: StaffOrder[] }) {
  return <ul className="divide-y rounded-xl border">
    {orders.map(order => <li className="flex flex-wrap items-baseline justify-between gap-3 p-4" key={order.id}>
      <div className="min-w-0">
        <Link className="break-all font-medium underline" href={`/admin/orders/${order.id}`}>Заказ № {order.number}</Link>
        <p className="m-0 break-words text-sm text-muted-foreground">{order.items.map(item => item.planName).join(', ')}</p>
      </div>
      <p className="m-0 text-sm">{orderChannels[order.channel]} · {orderStatuses[order.status]} · {money(order.totalMinor, order.currency)}</p>
    </li>)}
  </ul>;
}

export function AdminOrderSearch({ canSearchEmail }: { canSearchEmail: boolean }) {
  const [query, setQuery] = useState('');
  const [orders, setOrders] = useState<StaffOrder[] | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  return <section className="space-y-3">
    <form className="flex flex-wrap items-end gap-3" onSubmit={async event => {
      event.preventDefault();
      if (!query.trim()) return;
      setBusy(true);
      setMessage('');
      setOrders(null);
      try {
        const response = await fetch('/api/admin/orders', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query }),
        });
        if (!response.ok) throw new Error('Поиск недоступен.');
        const result = await response.json() as { orders: StaffOrder[] };
        setOrders(result.orders);
        if (!result.orders.length) setMessage('По запросу ничего не найдено.');
      } catch {
        setMessage('Поиск сейчас недоступен.');
      } finally {
        setBusy(false);
      }
    }}>
      <label className="w-full max-w-sm text-sm font-medium">
        {canSearchEmail ? 'Номер заказа или email покупателя' : 'Номер заказа'}
        <Input required maxLength={320} value={query} onChange={event => setQuery(event.target.value)} className="mt-1" disabled={busy} />
      </label>
      <Button pending={busy} disabled={busy}>Найти заказ</Button>
    </form>
    {message && <p role="status">{message}</p>}
    {orders && orders.length > 0 && <div aria-label="Результаты поиска" role="region"><AdminOrderList orders={orders} /></div>}
  </section>;
}
