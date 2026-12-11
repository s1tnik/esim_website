'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
export function StaffRetry({ itemId, type }: { itemId: string; type: 'mail' | 'reconcile' }) {
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const router = useRouter();
  return <div><Button pending={busy} variant="outline" disabled={busy} onClick={async () => {
    setBusy(true); try { const response = await fetch('/api/admin/orders/retry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ itemId, type }) });
      const data = await response.json(); setMessage(response.ok ? 'Задача поставлена в очередь.' : data.message); if (response.ok) router.refresh();
    } catch { setMessage('Сервис временно недоступен.'); } finally { setBusy(false); }
  }}>{type === 'mail' ? 'Повторить письмо' : 'Сверить закупку'}</Button><p role="status" className="text-sm">{message}</p></div>;
}
