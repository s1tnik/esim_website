"use client";
import { useEffect, useState } from 'react';
import { trafficSummary } from '@/lib/fulfillment/traffic';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardContent, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
type View = { traffic: { allowanceMb: string | null; remainingMb: string | null; daily: boolean; unlimited: boolean }; id: string; orderId: string; name: string; days: number; deviceId: string; lpa: string; mode: 'mock' | 'tsim-sandbox' | 'tsim-production'; iosInstallUrl: string | null; androidInstallUrl: string | null; usageMb: string | null; usageUpdatedAt: string | null; activatedAt: string | null; expiresAt: string | null; canQueryUsage: boolean };
export function EsimPanel({ id }: { id: string }) {
  const [profile, setProfile] = useState<View | null>(null), [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/v1/esims/${id}`, { cache: 'no-store', signal: controller.signal }).then(async response => {
      const data = await response.json();
      if (!response.ok) { setError(data.message); return; }
      setProfile(data);
    }).catch(() => { if (!controller.signal.aborted) setError('Не удалось получить eSIM. Обновите страницу.'); });
    return () => controller.abort();
  }, [id]);
  if (error) return <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>;
  if (!profile) return <p role="status">Загружаем данные вашей eSIM…</p>;
  const mb = (value: string | null) => value === null ? 'Данные пока недоступны' : `${Number(value).toLocaleString('ru-RU')} МБ`;
  const date = (value: string | null) => value ? `${new Date(value).toLocaleString('ru-RU', { timeZone: 'UTC' })} UTC` : 'Данные пока недоступны';
  return <div className="space-y-6">{profile.mode !== 'tsim-production' && <Alert><AlertDescription><strong>Тестовая eSIM.</strong> {profile.mode === 'mock' ? 'Профиль создан локальным симулятором. Его нельзя установить или использовать для связи.' : 'Профиль тестового аккаунта TSim. Реальная связь и проверка статуса могут быть недоступны.'}</AlertDescription></Alert>}
    <div className="grid items-start gap-6 md:grid-cols-2"><Card><CardHeader><CardTitle>{profile.name}</CardTitle></CardHeader><CardContent className="space-y-4"><p>{profile.days} дней</p><p className="break-all text-sm">Идентификатор: {profile.deviceId}</p><p className="text-sm">Активация: {date(profile.activatedAt)}</p><p className="text-sm">Пакет действует до: {date(profile.expiresAt)}</p><p className="text-sm">Пакет: {profile.traffic.unlimited ? 'Безлимитный' : `${mb(profile.traffic.allowanceMb)}${profile.traffic.daily ? ' в сутки' : ''}`}</p>{!profile.traffic.daily && !profile.traffic.unlimited && <p className="text-sm">Осталось: {mb(profile.traffic.remainingMb)}</p>}<p className="text-sm">Использовано: {profile.usageMb === null ? 'Данные пока недоступны' : `${Number(profile.usageMb).toLocaleString('ru-RU')} МБ`}</p><p className="text-xs text-muted-foreground">Обновлено: {date(profile.usageUpdatedAt)}</p>{profile.canQueryUsage && <Button pending={busy} variant="outline" disabled={busy} onClick={async () => { setBusy(true); try { const response = await fetch(`/api/v1/esims/${id}/usage`, { method: 'POST' }); const data = await response.json(); if (response.ok) { setProfile(p => p ? { ...p, usageMb: data.usageMb, usageUpdatedAt: data.updatedAt, traffic: trafficSummary({ ...p.traffic, usageMb: data.usageMb }) } : p); } setNotice(data.message); } catch { setNotice('Обновление недоступно. Последние данные сохранены.'); } finally { setBusy(false); } }}>Обновить расход</Button>}<Link className="block text-sm underline" href={`/orders/${profile.orderId}`}>Открыть заказ</Link></CardContent></Card>
    <Card><CardHeader><CardTitle>Установка</CardTitle></CardHeader><CardContent className="space-y-4"><div className="flex flex-wrap gap-3">{profile.iosInstallUrl && <Button asChild><a href={profile.iosInstallUrl}>iPhone</a></Button>}{profile.androidInstallUrl && <Button asChild><a href={profile.androidInstallUrl}>Android</a></Button>}</div><img src={`/api/v1/esims/${id}/qr`} alt="QR-код для установки eSIM" width={256} height={256} className="mx-auto max-w-full rounded-xl bg-white" /><label className="block text-sm font-medium" htmlFor="lpa-code">Код для ручной установки</label><textarea id="lpa-code" readOnly value={profile.lpa} className="min-h-24 w-full rounded-xl border border-input p-3 text-sm" /><Button variant="outline" onClick={async () => { try { await navigator.clipboard.writeText(profile.lpa); setNotice('Код скопирован.'); } catch { setNotice('Выделите код и скопируйте вручную.'); } }}>Скопировать код</Button><Link className="block text-sm underline" href="/help/installation">Как установить eSIM</Link><p className="text-sm text-muted-foreground">Нужна помощь? Напишите нам в чат поддержки или Telegram.</p></CardContent></Card></div>
    {notice && <p role="status" className="text-sm">{notice}</p>}
  </div>;
}
