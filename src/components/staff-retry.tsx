'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
export function StaffRetry({ itemId, type }: { itemId: string; type: 'mail' | 'reconcile' | 'check' | 'bind' }) {
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const router = useRouter();
  const [topupId, setTopupId] = useState('');
  const provider = type === 'check' || type === 'bind';
  const label = { mail: 'Повторно отправить письмо', reconcile: 'Проверить выдачу', check: 'Проверить выдачу', bind: 'Привязать и выдать профиль' }[type];
  return <div className="space-y-2">
    {type === 'bind' && <label className="block text-sm">Номер закупки TSim
      <input className="mt-1 block w-full max-w-xs rounded-md border bg-background px-3 py-2" value={topupId}
        maxLength={128} onChange={event => setTopupId(event.target.value)} />
    </label>}
    <Button pending={busy} variant="outline" disabled={busy || (type === 'bind' && !topupId.trim())} onClick={async () => {
    setBusy(true); try { const response = await fetch(provider ? '/api/admin/orders/profile' : '/api/admin/orders/retry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(provider ? { itemId, ...(type === 'bind' ? { topupId: topupId.trim() } : {}) } : { itemId, type }) });
      const data = await response.json(); setMessage(response.ok && !provider ? 'Задача поставлена в очередь.' : data.message); if (response.ok) router.refresh();
    } catch { setMessage('Сервис временно недоступен.'); } finally { setBusy(false); }
  }}>{label}</Button><p role="status" className="text-sm">{message}</p></div>;
}
