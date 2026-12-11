'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { StaffRefundClaims } from '@/lib/refund-claims/read';
import { claimCategories, claimStatuses, claimEvents, claimDate } from '@/lib/refund-claims/constants';
import { money } from '@/lib/account/status';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
type Queue = StaffRefundClaims & { paymentsAvailable: boolean };
export function RefundClaimsAdmin() {
  const [data, setData] = useState<Queue | null>(null), [all, setAll] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const keys = useRef(new Map<string, string>());
  const load = useCallback(async () => { const response = await fetch(`/api/admin/refund-claims?all=${all}`, { cache: 'no-store' }); const body = await response.json(); if (!response.ok) throw new Error(body.message); setData(body); }, [all]);
  useEffect(() => { void load().catch(() => setMessage('Не удалось загрузить очередь.')); }, [load]);
  async function send(action: 'create' | 'change', fields: Record<string, unknown>) {
    setBusy(true); setMessage(''); const fingerprint = JSON.stringify([action, fields]); if (!keys.current.has(fingerprint)) keys.current.set(fingerprint, crypto.randomUUID());
    try { const response = await fetch('/api/admin/refund-claims', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, data: { ...fields, requestKey: keys.current.get(fingerprint) } }) }); const result = await response.json(); if (!response.ok) throw new Error(result.message); await load(); setMessage('Изменения сохранены.'); } catch (error) { setMessage(error instanceof Error ? error.message : 'Результат не подтверждён. Обновите заявку.'); } finally { setBusy(false); }
  }
  const owner = data?.role === 'ADMIN';
  return <div className="space-y-6">
    <p>Первые 100 заявок по сроку рассмотрения. Денежные операции доступны владельцу; завершение подтверждает банк либо возврат позиции без денежной доплаты.</p>
    <label className="flex gap-2"><input type="checkbox" checked={all} onChange={event => setAll(event.target.checked)} />Показать также завершённые и отклонённые</label>
    <Button pending={busy} variant="outline" disabled={busy} onClick={() => void load().catch(() => setMessage('Не удалось обновить очередь.'))}>Обновить очередь</Button>
    {message && <p role="status">{message}</p>}
    {data && <details className="rounded-lg border p-4"><summary>Зарегистрировать обращение покупателя</summary><form action={async form => { const entered = String(form.get('firstContactAt')); const date = new Date(entered); if (!/(Z|[+-]\d{2}:\d{2})$/.test(entered) || !Number.isFinite(date.getTime())) { setMessage('Укажите время первого обращения с часовым поясом.'); return; } await send('create', { orderId: String(form.get('orderId')), orderItemId: String(form.get('orderItemId')), firstContactAt: date.toISOString(), category: String(form.get('category')), reason: String(form.get('reason')) }); }} className="mt-4 grid max-w-xl gap-3">
      <label>UUID заказа<Input name="orderId" required /></label><label>UUID позиции<Input name="orderItemId" required /></label>
      <label>Первое обращение, ISO с часовым поясом<Input name="firstContactAt" placeholder="2026-12-09T14:30:00+03:00" required /></label>
      <label>Категория<select name="category" className="block w-full rounded-md border p-2">{Object.entries(claimCategories).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <label>Описание для владельца<textarea name="reason" required maxLength={2000} rows={3} className="block w-full rounded-md border p-2" /></label><Button pending={busy} disabled={busy}>Зарегистрировать заявку</Button>
    </form></details>}
    {data?.claims.length === 0 && <p>Заявок по выбранному фильтру нет.</p>}
    {data?.claims.map(claim => <article key={claim.id} className="space-y-3 rounded-xl border p-4 sm:p-6">
      <h2 className="text-xl">{claim.orderItem.planName} · {money(claim.cashMinor, claim.currency)}</h2><p>{claimStatuses[claim.status]}</p>
      <p className="break-all text-sm">Заявка {claim.id} · заказ {claim.orderId} · позиция {claim.orderItemId}</p>
      <p>{claimCategories[claim.category as keyof typeof claimCategories]}</p>
      <p>Первое обращение: {claimDate(claim.firstContactAt, claim.timeZone)}. Рассмотреть до {claimDate(claim.reviewBefore, claim.timeZone)} ({claim.timeZone}, не включая указанное время). {claim.overdue && <strong>Срок рассмотрения истёк.</strong>}</p>
      {owner && claim.reason && <p className="whitespace-pre-wrap">Описание: {claim.reason}</p>}
      {owner && claim.publicDecision && <p className="whitespace-pre-wrap">Ответ покупателю: {claim.publicDecision}</p>}
      {!owner && <p className="text-sm text-muted-foreground">Свободный текст обращений и заметок доступен владельцу. Здесь показаны категория и этапы рассмотрения.</p>}
      <ul className="space-y-2 text-sm">{claim.events.map(event => <li key={event.id}>{claimDate(event.createdAt, claim.timeZone)} · {claimEvents[event.type] ?? event.type}{owner && event.note && <p className="whitespace-pre-wrap">{event.note}</p>}{owner && event.refundId && <p className="break-all">Операция возврата: {event.refundId}</p>}</li>)}</ul>
      <form action={async form => { await send('change', { id: claim.id, expectedRevision: claim.revision, action: String(form.get('action')), message: String(form.get('message')) }); }} className="grid max-w-xl gap-3">
        <label>Сообщение<textarea name="message" maxLength={2000} rows={3} className="block w-full rounded-md border p-2" /></label>
        <p className="text-sm">«Заметка» видна владельцу. При одобрении, отказе и повторном рассмотрении сообщение получает покупатель. Для отказа укажите причину.</p>
        <div className="flex flex-wrap gap-2">
          {claim.status === 'OPEN' && <Button pending={busy} disabled={busy} name="action" value="review">Взять в работу</Button>}
          <Button pending={busy} disabled={busy} variant="outline" name="action" value="note">Заметка владельцу</Button>
          {owner && ['OPEN','IN_REVIEW'].includes(claim.status) && <><Button pending={busy} disabled={busy} name="action" value="approve">Одобрить</Button><Button pending={busy} disabled={busy} variant="outline" name="action" value="reject">Отказать</Button></>}
          {owner && ['REJECTED','APPROVED'].includes(claim.status) && (!claim.refund || claim.refund.status === 'CANCELED') && <Button pending={busy} disabled={busy} variant="outline" name="action" value="reopen">Повторно рассмотреть</Button>}
          {owner && claim.status === 'APPROVED' && !claim.refund && <Button pending={busy} disabled={busy || claim.cashMinor > 0 && !data.paymentsAvailable} name="action" value="fund">{claim.cashMinor === 0 ? 'Вернуть позицию и бонусы' : 'Запустить тестовый возврат'}</Button>}
        </div>
      </form>
      {owner && claim.status === 'APPROVED' && claim.cashMinor > 0 && !claim.refund && !data.paymentsAvailable && <p>Денежный возврат не запущен: провайдер не настроен. Заявка остаётся одобренной до подтверждения операции.</p>}
      {claim.refund && <p>Денежная операция: {claim.refund.status}. {claim.refund.status === 'CANCELED' ? 'Проверьте причину в разделе возвратов, затем возобновите рассмотрение.' : ''}</p>}
    </article>)}
  </div>;
}
