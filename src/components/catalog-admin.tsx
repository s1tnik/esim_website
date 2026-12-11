"use client";
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SupplierCatalogAdmin } from '@/components/supplier-catalog-admin';
import { rub } from '@/lib/catalog';
type Change = { code: string; name: string; action: string; previousPriceMinor: number | null; priceMinor: number; supplierAvailable: boolean };
export function CatalogAdmin({ versions }: { versions: { id: string; status: string; createdAt: string; count: number }[] }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null), [preview, setPreview] = useState<{ versionId: string; changes: Change[] } | null>(null);
  const [errors, setErrors] = useState<{ row: number; message: string }[]>([]), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  async function action(path: string, versionId: string) {
    setBusy(true); setMessage('');
    try {
      const response = await fetch(`/api/admin/catalog/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ versionId }) });
      const data = await response.json();
      setMessage(response.ok ? path === 'publish' ? 'Прайс опубликован.' : 'Версия отменена. Прежние условия восстановлены.' : data.message);
      if (response.ok) { setPreview(null); router.refresh(); }
    } catch { setMessage('Не удалось завершить действие. Проверьте историю версий перед повтором.'); }
    finally { setBusy(false); }
  }
  return <div className="space-y-8"><SupplierCatalogAdmin /><div className="flex flex-wrap gap-3"><Button asChild variant="outline"><a href="/api/admin/catalog/template">Скачать шаблон</a></Button><Button asChild variant="outline"><a href="/api/admin/catalog/export">Скачать текущий прайс</a></Button></div>
    <form className="space-y-4 rounded-2xl border border-border bg-card p-5" onSubmit={async e => {
      e.preventDefault(); if (!file) return; setBusy(true); setErrors([]); setPreview(null); setMessage('');
      try {
        if (file.size > 2 * 1024 * 1024) { setMessage('Файл больше 2 МБ.'); return; }
        const response = await fetch('/api/admin/catalog/preview', { method: 'POST', headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, body: file });
        const data = await response.json();
        if (!response.ok) { setMessage(data.message); setErrors(data.errors ?? []); }
        else setPreview(data);
      } catch { setMessage('Не удалось загрузить файл.'); } finally { setBusy(false); }
    }}><Label htmlFor="catalog-file">Прайс XLSX</Label><Input id="catalog-file" type="file" accept=".xlsx" required onChange={e => { setFile(e.target.files?.[0] ?? null); setPreview(null); }} /><p className="text-sm text-muted-foreground">До 1000 строк, 2 МБ. Отсутствующие строки остаются без изменений. Для снятия тарифа укажите «В продаже = 0».</p><Button pending={busy} disabled={busy || !file}>Проверить прайс</Button></form>
    {message && <p role="status" className="text-sm">{message}</p>}
    {errors.length > 0 && <ul className="space-y-2 text-sm text-destructive">{errors.map((error, i) => <li key={i}>Строка {error.row}: {error.message}</li>)}</ul>}
    {preview && <section className="space-y-4"><h2 className="text-xl font-semibold">Предпросмотр изменений</h2><p className="text-sm text-muted-foreground">Новый тариф поставщика станет доступен после синхронизации наличия. Розничная цена и условия берутся из этого прайса.</p><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th>Код</th><th>Тариф</th><th>Действие</th><th>Было</th><th>Будет</th></tr></thead><tbody>{preview.changes.map(change => <tr key={change.code}><td className="p-2">{change.code}</td><td className="p-2">{change.name}</td><td className="p-2">{change.action}</td><td className="p-2 whitespace-nowrap">{change.previousPriceMinor === null ? '—' : rub(change.previousPriceMinor / 100)}</td><td className="p-2 whitespace-nowrap">{rub(change.priceMinor / 100)}</td></tr>)}</tbody></table></div><Button pending={busy} disabled={busy} onClick={() => void action('publish', preview.versionId)}>Опубликовать прайс целиком</Button></section>}
    <section className="space-y-3"><h2 className="text-xl font-semibold">История версий</h2>{versions.length === 0 && <p className="text-sm text-muted-foreground">Публикаций пока нет.</p>}{versions.map((v, i) => <div key={v.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4"><div><b>{v.status === 'PUBLISHED' ? 'Опубликована' : v.status === 'ROLLED_BACK' ? 'Отменена' : 'Проверена'}</b><p className="m-0 text-sm text-muted-foreground">{new Date(v.createdAt).toLocaleString('ru-RU', { timeZone: 'UTC' })} UTC · {v.count} строк</p></div>{v.status === 'PUBLISHED' && versions.find(x => x.status === 'PUBLISHED')?.id === v.id && <Button pending={busy} variant="outline" disabled={busy} onClick={() => void action('rollback', v.id)}>Откатить версию</Button>}</div>)}</section>
  </div>;
}
