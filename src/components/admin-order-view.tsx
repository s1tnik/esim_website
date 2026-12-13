import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { StaffRetry } from '@/components/staff-retry';
import { money, orderChannels, orderStatuses } from '@/lib/account/status';
import type { StaffOrder } from '@/lib/admin/orders';

const procurementStatus: Record<string, string> = {
  PENDING: 'В очереди', IN_PROGRESS: 'Запрошена', UNKNOWN: 'Проверяем у поставщика',
  SUCCEEDED: 'Подтверждена', FAILED: 'Ошибка',
};
const emailStatus: Record<string, string> = {
  PENDING: 'В очереди', SENT: 'Принято почтовым сервисом', CONFIRMED: 'Доставлено', FAILED: 'Ошибка отправки',
};

function paymentStatus(order: StaffOrder) {
  if (order.simulation) return 'Имитация оплаты маркетплейса';
  if (order.status === 'REFUNDED' || order.payments.some(p => p.status === 'REFUNDED')) return 'Возвращена';
  const paid = order.payments.find(p => p.status === 'SUCCEEDED' && p.verifiedAt);
  if (paid) return paid.testMode ? 'Подтверждена (тест)' : 'Подтверждена';
  if (order.channel !== 'WEBSITE' && order.paidAt) return 'Подтверждена маркетплейсом';
  if (order.status === 'CANCELED' || order.payments[0]?.status === 'CANCELED') return 'Отменена';
  return order.payments.length ? 'Ожидается' : 'Платёж не создан';
}

function waitingTime(since: string, now: number) {
  const minutes = Math.max(0, Math.floor((now - Date.parse(since)) / 60000));
  if (minutes < 1) return 'Меньше минуты';
  if (minutes < 60) return `${minutes} мин`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} ч ${minutes % 60} мин`;
  return `${Math.floor(minutes / 1440)} д ${Math.floor(minutes / 60) % 24} ч`;
}

export function OrderAttention({ orders }: { orders: StaffOrder[] }) {
  const now = Date.now();
  const queue = orders.flatMap(order => order.items.flatMap(item =>
    item.attention.map(entry => ({ ...entry, order, item })),
  )).sort((a, b) => a.since.localeCompare(b.since));
  if (!queue.length) return <p className="rounded-xl border p-5 text-muted-foreground">Нет заказов, требующих внимания.</p>;
  return <ul className="divide-y rounded-xl border">
    {queue.map(({ order, item, kind, reason, since }) => (
      <li key={`${item.id}:${kind}`} className="grid gap-2 p-4 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto] sm:items-center">
        <div className="min-w-0">
          <p className="m-0 font-medium">{reason}</p>
          <p className="m-0 break-words text-sm text-muted-foreground">Заказ № {order.number} · {item.planName}</p>
        </div>
        <p className="m-0 text-sm">Ожидание: {waitingTime(since, now)}</p>
        <Link className="font-medium underline" href={`/admin/orders/${order.id}#item-${item.id}`}>
          {kind === 'mail' && item.actions.mail ? 'Открыть отправку письма'
            : kind === 'procurement' && (item.actions.reconcile || item.actions.manual) ? 'Открыть проверку выдачи' : 'Открыть заказ'}
        </Link>
      </li>
    ))}
  </ul>;
}

export function AdminOrderCard({ order }: { order: StaffOrder }) {
  const payment = paymentStatus(order);
  return <article className="space-y-4 rounded-2xl border p-5">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h1 className="m-0 break-all text-2xl">Заказ № {order.number}</h1>
      <Badge variant="secondary">{orderStatuses[order.status]}</Badge>
    </div>
    <p className="m-0">{orderChannels[order.channel]} · {money(order.totalMinor, order.currency)}</p>
    <p className="m-0 text-sm text-muted-foreground">Создан: {new Date(order.createdAt).toLocaleString('ru-RU', { timeZone: 'UTC' })} UTC</p>
    {order.simulation && <p className="m-0 text-sm font-medium">Локальная симуляция — реальные деньги и связь не используются</p>}
    {order.items.map(item => {
      const purchase = item.supplierOperation?.status;
      const email = item.deliveries.find(delivery => delivery.destination === 'email');
      const issue = item.refundedAt ? 'Возвращена' : item.refundPending ? 'Возврат в обработке' : item.esim ? 'Готова'
        : purchase === 'UNKNOWN' ? 'Проверяем у поставщика' : purchase === 'FAILED' ? 'Ошибка'
        : purchase === 'IN_PROGRESS' || purchase === 'SUCCEEDED' ? 'Запрошена' : 'Ожидается';
      return <section id={`item-${item.id}`} aria-labelledby={`title-${item.id}`} key={item.id} className="scroll-mt-24 space-y-3 border-t pt-4">
        <h2 id={`title-${item.id}`} className="m-0 break-words text-lg">{item.position + 1}. {item.planName}</h2>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div><dt className="text-muted-foreground">Оплата</dt><dd>{item.refundedAt ? 'Возвращена' : payment}</dd></div>
          <div><dt className="text-muted-foreground">Закупка</dt><dd>{purchase ? procurementStatus[purchase] : 'Не начата'}</dd></div>
          <div><dt className="text-muted-foreground">Выдача eSIM</dt><dd>{issue}</dd></div>
          <div><dt className="text-muted-foreground">Письмо</dt><dd>{email ? emailStatus[email.status] : 'Не поставлено в очередь'}</dd></div>
        </dl>
        {(item.actions.reconcile || item.actions.mail) && <div className="flex flex-wrap gap-3">
          {item.actions.reconcile && <StaffRetry itemId={item.id} type={item.actions.readOnly ? 'check' : 'reconcile'} />}
          {item.actions.mail && <StaffRetry itemId={item.id} type="mail" />}
        </div>}
        {item.actions.manual && <details className="max-w-lg rounded-xl border p-3">
          <summary className="cursor-pointer font-medium">Привязать уже выданный профиль</summary>
          <div className="mt-3"><StaffRetry itemId={item.id} type="bind" /></div>
        </details>}
      </section>;
    })}
  </article>;
}
