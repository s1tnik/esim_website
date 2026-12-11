'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { BuyerRefundClaims } from '@/lib/refund-claims/read';
import { claimCategories, claimStatuses, claimEvents, claimDate } from '@/lib/refund-claims/constants';
import { money } from '@/lib/account/status';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
export function BuyerRefundClaimsPanel({ orderId }: { orderId: string }) {
  const [data, setData] = useState<BuyerRefundClaims | null>(null), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  const key = useRef({ fingerprint: '', value: '' });
  const load = useCallback(async () => { const response = await fetch(`/api/v1/orders/${orderId}/refund-claims`, { cache: 'no-store' }); const body = await response.json(); if (!response.ok) throw new Error(body.message); setData(body); }, [orderId]);
  useEffect(() => { void load().catch(() => setMessage('Не удалось загрузить заявки. Обновите страницу.')); }, [load]);
  async function submit(form: FormData) {
    setBusy(true); setMessage('');
    const fields = { orderItemId: String(form.get('item')), category: String(form.get('category')), reason: String(form.get('reason')) };
    const fingerprint = JSON.stringify(fields); if (key.current.fingerprint !== fingerprint) key.current = { fingerprint, value: crypto.randomUUID() };
    try { const response = await fetch(`/api/v1/orders/${orderId}/refund-claims`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...fields, requestKey: key.current.value }) }); const result = await response.json(); if (!response.ok) throw new Error(result.message); await load(); setMessage('Заявка получена. Срок рассмотрения указан ниже.'); } catch (error) { setMessage(error instanceof Error ? error.message : 'Не удалось отправить заявку. Повторите попытку.'); } finally { setBusy(false); }
  }
  return <Card><CardHeader><CardTitle>Заявки на возврат</CardTitle></CardHeader><CardContent className="space-y-5">
    {message && <p role="status">{message}</p>}
    {!data ? <p>Загружаем заявки…</p> : <>
      {data.unavailable && <p>{data.unavailable}</p>}
      {data.submitBefore && data.timeZone && <p className="text-sm">Новая заявка — до {claimDate(data.submitBefore, data.timeZone)} ({data.timeZone}, не включая указанное время). Поданная вовремя заявка остаётся в работе после этой даты.</p>}
      {data.items.some(item => item.canCreate) && <form action={submit} className="grid max-w-xl gap-3">
        <label>Позиция<select name="item" required className="block w-full rounded-md border p-2">{data.items.filter(item => item.canCreate).map(item => <option key={item.id} value={item.id}>{item.name} · {money(item.cashMinor, data.currency)}</option>)}</select></label>
        <label>Причина<select name="category" required className="block w-full rounded-md border p-2">{Object.entries(claimCategories).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Описание<textarea name="reason" required maxLength={2000} rows={4} className="block w-full rounded-md border p-2" /></label>
        <p className="text-sm text-muted-foreground">Начисленные бонусы спорной позиции будут приостановлены на время рассмотрения. Одобрение заявки и подтверждение возврата денег — отдельные этапы.</p>
        <Button pending={busy} disabled={busy} type="submit">Подать заявку</Button>
      </form>}
      {data.claims.map(claim => <article key={claim.id} className="space-y-2 rounded-lg border p-4">
        <h3>{claim.orderItem.planName} · {money(claim.cashMinor, claim.currency)}</h3><p>{claimStatuses[claim.status]}</p>
        <p className="text-sm">Первое обращение: {claimDate(claim.firstContactAt, claim.timeZone)}. Рассмотрение — до {claimDate(claim.reviewBefore, claim.timeZone)} ({claim.timeZone}, не включая указанное время).</p>
        {claim.reason && <p className="whitespace-pre-wrap">{claim.reason}</p>}
        {claim.publicDecision && <p className="whitespace-pre-wrap">Решение: {claim.publicDecision}</p>}
        <ul className="space-y-1 text-sm">{claim.events.filter(event => event.type !== 'NOTE').map(event => <li key={event.id}>{claimDate(event.createdAt, claim.timeZone)} · {claimEvents[event.type] ?? event.type}{event.publicMessage && <p className="whitespace-pre-wrap">{event.publicMessage}</p>}</li>)}</ul>
      </article>)}
      <Button pending={busy} variant="outline" disabled={busy} onClick={() => void load().catch(() => setMessage('Не удалось обновить заявки.'))}>Обновить заявки</Button>
    </>}
  </CardContent></Card>;
}
