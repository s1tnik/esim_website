'use client';
import { RichContent } from '@/components/rich-content';
import { useMemo, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { deviceVerdict, searchDevices, type DevicesPayload, type DeviceGroup, type DeviceRegion } from '@/lib/devices/schema';
export function DeviceSearch({ content }: { content: DevicesPayload }) {
  const [query, setQuery] = useState(''), [brand, setBrand] = useState('');
  const [choice, setSelected] = useState<{ group: DeviceGroup; model: string } | null>(null);
  const currentGroup = choice ? content.groups.find(group => group.id === choice.group.id && group.models.includes(choice.model)) : null;
  const selected = choice && currentGroup ? { group: currentGroup, model: choice.model } : null;
  const [region, setRegion] = useState<DeviceRegion>('unknown'), [lock, setLock] = useState<'unlocked' | 'locked' | 'unknown'>('unknown');
  const [limit, setLimit] = useState(12);
  const matches = useMemo(() => searchDevices(content.groups, query, brand), [content.groups, query, brand]);
  const verdict = selected ? deviceVerdict(selected.group, region, lock) : null;
  return <section className="reading-panel space-y-5" aria-label="Поиск совместимости устройства">
    <h2>Найдите свою модель</h2>
    <div className="grid gap-4 sm:grid-cols-2"><div className="space-y-2"><Label htmlFor="device-query">Модель телефона</Label><Input id="device-query" value={query} maxLength={100} placeholder="Например, iPhone 13 или Galaxy S23" onChange={event => { setQuery(event.target.value); setSelected(null); setLimit(12); }} /></div>
      <div className="space-y-2"><Label htmlFor="device-brand">Производитель</Label><select id="device-brand" className="h-10 w-full rounded-md border bg-background px-3" value={brand} onChange={event => { setBrand(event.target.value); setSelected(null); setLimit(12); }}><option value="">Все производители</option>{[...new Set(content.groups.map(group => group.brand))].map(brand => <option key={brand}>{brand}</option>)}</select></div></div>
    <p className="text-sm text-muted-foreground" role="status">{matches.length ? `Найдено моделей: ${matches.length}. Выберите точную модель из списка.` : 'Модель не найдена в нашей базе. Это не означает, что eSIM не поддерживается: уточните модификацию у производителя.'}</p>
    <div className="grid gap-2 sm:grid-cols-2">{matches.slice(0, limit).map(row => <button key={row.group.id + row.model} type="button" className={`min-h-11 rounded-xl border p-3 text-left text-sm break-words ${selected?.model === row.model && selected.group.id === row.group.id ? 'border-foreground bg-muted' : ''}`} aria-pressed={selected?.model === row.model && selected.group.id === row.group.id} onClick={() => { setSelected(row); setRegion('unknown'); setLock('unknown'); }}>{row.group.brand} · {row.model}</button>)}</div>
    {matches.length > limit && <Button variant="outline" onClick={() => setLimit(limit + 24)}>Показать ещё модели</Button>}
    {selected && <div className="space-y-4 rounded-xl border bg-background p-4" aria-label="Результат проверки">
      <h3 className="font-semibold">{selected.model}</h3>
      <div className="grid gap-4 sm:grid-cols-2"><div className="space-y-2"><Label htmlFor="device-region">Регион первоначальной продажи</Label><select id="device-region" className="min-h-10 w-full rounded-md border bg-background px-3" value={region} onChange={event => setRegion(event.target.value as DeviceRegion)}><option value="unknown">Не знаю</option><option value="china">Материковый Китай</option><option value="hkmo">Гонконг или Макао</option><option value="japan">Япония</option><option value="other">Другой регион</option></select><p className="text-xs text-muted-foreground">Регион телефона, а не страна поездки.</p></div>
      <div className="space-y-2"><Label htmlFor="device-lock">Блокировка оператором</Label><select id="device-lock" className="min-h-10 w-full rounded-md border bg-background px-3" value={lock} onChange={event => setLock(event.target.value as typeof lock)}><option value="unknown">Не проверял</option><option value="unlocked">Разрешены SIM других операторов</option><option value="locked">Есть блокировка оператором</option></select></div></div>
      <div role="status" className="space-y-2"><p className="font-semibold">{verdict?.message}</p>{selected.group.noteHtml ? <RichContent className="text-sm" html={selected.group.noteHtml} /> : <p className="whitespace-pre-line text-sm">{selected.group.note}</p>}</div>
      <div className="space-y-2">{selected.group.sources.map(source => <p key={source.url} className="text-sm break-words"><a className="underline" href={source.url} target="_blank" rel="noopener noreferrer">{source.label}</a><span className="block text-xs text-muted-foreground">Проверено: {source.checkedOn}</span></p>)}</div>
    </div>}
    <p className="text-sm text-muted-foreground">База дополняется. Точный код модели смотрите в разделе «Об устройстве». Не отправляйте IMEI, EID или QR-код для этой проверки.</p>
  </section>;
}
