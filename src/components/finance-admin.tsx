'use client';
import { useEffect, useState } from 'react';
import type { FinanceReport } from '@/lib/finance/report';
import { formatMinor } from '@/lib/finance/filters';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
const bonusLabels: Record<string, string> = { EARN: 'Начисление', RESERVE: 'Резервирование', RESTORE: 'Восстановление', ANNUL: 'Аннулирование', DEBT: 'Возникновение долга', DEBT_PAYMENT: 'Погашение долга', DEBT_RETURN: 'Обратная корректировка долга' };
function ItemSummary({ report }: { report: FinanceReport }) {
  const rub = (value: string | null) => value === null ? '—' : `${formatMinor(value)} ₽`;
  const bonuses = report.customerBonuses;
  return <section className="space-y-4 rounded-2xl border p-5" aria-labelledby="finance-item-summary">
    <h3 id="finance-item-summary" className="font-semibold">Продажи и возвраты eSIM</h3>
    <p className="text-sm">Продажи по дате оплаты, возвраты по дате подтверждения. Закупки учитываются по сохранённой стоимости в журнале TSim.</p>
    <div className="overflow-x-auto">
      <table className="w-full text-sm [&_td]:px-3 [&_td]:py-2 [&_th]:px-3 [&_th]:py-2">
        <thead className="text-left"><tr>
          <th scope="col">Тариф</th><th scope="col">Продано</th><th scope="col">Продажи</th>
          <th scope="col">Возвращено</th><th scope="col">Возвраты</th>
          <th scope="col">Учтённая закупка</th><th scope="col">Продажи без стоимости</th><th scope="col">Эквайринг</th>
        </tr></thead>
        <tbody>{report.items.totals.map(row => <tr key={row.planId ?? 'all'} className="border-t">
          <th scope="row" className="px-3 text-left">{row.planName ?? 'Все тарифы'}</th>
          <td>{row.sold}</td><td>{rub(row.salesMinor)}</td><td>{row.refunded}</td><td>{rub(row.refundsMinor)}</td>
          <td>{rub(row.procurementMinor)}</td><td>{row.missingProcurement}</td><td>—</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p className="text-sm">Фактические комиссии эквайринга пока недоступны.</p>
    <h3 className="font-semibold">Текущий баланс бонусов покупателей</h3>
    <dl className="grid gap-3 sm:grid-cols-4">
      <div><dt>Доступно</dt><dd>{bonuses.available}</dd></div>
      <div><dt>Ожидает начисления</dt><dd>{bonuses.pending}</dd></div>
      <div><dt>Заморожено</dt><dd>{bonuses.frozen}</dd></div>
      <div><dt>Долг</dt><dd>{bonuses.debt}</dd></div>
    </dl>
  </section>;
}
export function FinanceAdmin({ initialFrom, initialTo }: { initialFrom: string; initialTo: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => { setReady(true); }, []);
  const [from, setFrom] = useState(initialFrom), [to, setTo] = useState(initialTo), [mode, setMode] = useState('live'), [report, setReport] = useState<FinanceReport | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function load(page = 1) {
    setBusy(true); setError(''); setReport(null);
    try { const response = await fetch(`/api/admin/finance?${new URLSearchParams({ from, to, mode, page: String(page) })}`, { cache: 'no-store' }); const body = await response.json(); if (!response.ok) throw new Error(body.message); setReport(body); }
    catch (error) { setError(error instanceof Error ? error.message : 'Отчёт временно недоступен.'); } finally { setBusy(false); }
  }
  const money = (amount: string, currency: string) => `${formatMinor(amount)} ${currency}`;
  const dirty = report && (report.filters.from !== from || report.filters.to !== to || report.filters.mode !== mode);
  return <div className="space-y-6"><form className="grid items-end gap-4 rounded-2xl border p-5 sm:grid-cols-4" onSubmit={event => { event.preventDefault(); void load(); }}><div className="min-w-0 space-y-2"><Label htmlFor="finance-from">С даты</Label><Input id="finance-from" type="date" value={from} onChange={event => setFrom(event.target.value)} required disabled={busy || !ready} /></div><div className="min-w-0 space-y-2"><Label htmlFor="finance-to">По дату включительно</Label><Input id="finance-to" type="date" value={to} onChange={event => setTo(event.target.value)} required disabled={busy || !ready} /></div><div className="space-y-2"><Label htmlFor="finance-mode">Операции</Label><select id="finance-mode" className="h-10 w-full rounded-md border bg-background px-3" value={mode} onChange={event => setMode(event.target.value)} disabled={busy || !ready}><option value="live">Боевые</option><option value="test">Тестовые</option></select></div><Button pending={busy} disabled={busy || !ready}>{busy ? 'Построение…' : 'Построить отчёт'}</Button></form><p className="text-sm">Границы дат — UTC. По умолчанию выбран боевой режим. Заказы маркетплейсов и локальные симуляции Маркета в финансовые показатели сайта не входят.</p><p role="status">{error}</p>{dirty && <p>Параметры изменены. Постройте отчёт заново.</p>}{report && !dirty && <section aria-label="Результаты финансового отчёта" className="space-y-5"><h2 className="text-xl font-semibold">{report.filters.mode === 'test' ? 'Тестовые операции' : 'Боевые операции'} · {report.filters.from} — {report.filters.to}</h2><p className="text-sm">Построен: {new Date(report.generatedAt).toISOString()} · UTC</p>{(report.reconciliation.length > 0 || report.invalidConfirmedRefunds !== '0') && <div role="alert" className="rounded-xl border p-4"><h3 className="font-semibold">Есть расхождения: финансовый результат требует сверки</h3><p>Проверка текущего состояния учитывает всю историю выбранного режима, независимо от периода отчёта.</p>{report.reconciliation.map(row => <p key={`${row.provider}:${row.currency}`}>{row.provider}: {row.payments} платежей с расхождением журнала возвратов, {money(row.differenceMinor, row.currency)}.</p>)}{report.invalidConfirmedRefunds !== '0' && <p>Возвраты с некорректными реквизитами, исключённые из расчёта: {report.invalidConfirmedRefunds}.</p>}</div>}{report.summary.map(row => <article key={`${row.provider}:${row.currency}`} className="min-w-0 break-words space-y-2 rounded-2xl border p-5"><h3 className="break-all font-semibold">{row.provider} · {row.currency}</h3><p>Оплаты: {row.payments} · Заказы: {row.orders} · Возвраты: {row.refunds}</p><p>Поступления: {money(row.receivedMinor, row.currency)}</p><p>Подтверждённые возвраты: {money(row.returnedMinor, row.currency)}</p><p className="font-semibold">Разница движения: {money(row.netMinor, row.currency)}</p></article>)}{!report.summary.length && <p>Подтверждённых денежных операций за период нет.</p>}<ItemSummary report={report} /><h3 className="font-semibold">Скидки в оплаченных заказах периода</h3>{report.purchaseAdjustments.map(row => <p key={row.currency}>{row.currency}: списано бонусов — {row.spentPoints}; скидка промокодов — {money(row.couponDiscountMinor, row.currency)}.</p>)}<h3 className="font-semibold">Бонусный журнал за период</h3><p className="text-sm">Записи привязаны к исходному подтверждённому платежу выбранного режима. Резервирование включает неоплаченные заказы; это отдельный показатель. Долг и начисления не складываются в денежную прибыль.</p>{report.bonuses.map(row => <p key={row.kind}>{bonusLabels[row.kind] ?? row.kind}: {row.points} бонусов · записей: {row.entries}</p>)}{!report.bonuses.length && <p>Записей нет.</p>}<a className="leto-button" href={`/api/admin/finance/export?${new URLSearchParams({ from: report.filters.from, to: report.filters.to, mode: report.filters.mode })}`}>Скачать Excel</a><p className="text-sm">Excel содержит все операции периода, до 5 000 строк. При превышении лимита потребуется сократить период.</p><h3 className="font-semibold">Операции · страница {report.filters.page}</h3>{report.events.map(row => <article key={`${row.kind}:${row.id}`} className="space-y-1 rounded-xl border p-4"><p>{row.kind === 'PAYMENT' ? 'Оплата' : 'Возврат'} · {money(row.amountMinor, row.currency)} · {row.provider}</p><p className="break-all text-sm">Заказ {row.orderId}</p><p className="text-sm">{row.occurredAt} UTC</p></article>)}<nav className="flex gap-3" aria-label="Страницы финансового отчёта"><Button pending={busy} variant="outline" disabled={busy || report.filters.page <= 1} onClick={() => void load(report.filters.page - 1)}>Назад</Button><Button pending={busy} variant="outline" disabled={busy || !report.hasNext} onClick={() => void load(report.filters.page + 1)}>Далее</Button></nav></section>}</div>;
}
