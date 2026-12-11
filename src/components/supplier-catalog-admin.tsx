'use client';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { supplierCatalogView } from '@/lib/supplier/admin';
type View = Awaited<ReturnType<typeof supplierCatalogView>> & { enabled: boolean };
const date = (value: string | Date | null | undefined) => value ? new Date(value).toISOString() : 'Нет успешного обновления';
export function SupplierCatalogAdmin() {
  const [view,setView]=useState<View|null>(null),[q,setQ]=useState(''),[state,setState]=useState('all'),[page,setPage]=useState(1),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [download,setDownload]=useState<{id:string;query:string}|null>(null);
  const queueKey=useRef<string|null>(null),reviews=useRef(new Map<string,string>());
  const filters=new URLSearchParams({q,state});
  async function load(signal?:AbortSignal){const response=await fetch(`/api/admin/catalog/supplier?${new URLSearchParams({q,state,page:String(page)})}`,{cache:'no-store',signal});const data=await response.json();if(!response.ok)throw Error(data.message);return data as View;}
  useEffect(()=>{const controller=new AbortController();let live=true;async function refresh(){try{const data=await load(controller.signal);if(live)setView(data);}catch(e){if(live&&!controller.signal.aborted)setMessage(e instanceof Error?e.message:'Не удалось загрузить список.');}}void refresh();const timer=setInterval(()=>{if(!document.hidden)void refresh();},5000);return()=>{live=false;controller.abort();clearInterval(timer);};},[q,state,page]);
  async function saveFile(query:string){const response=await fetch(`/api/admin/catalog/supplier/export?${query}`,{cache:'no-store'});if(!response.ok){const data=await response.json();throw Error(data.message);}const blob=await response.blob(),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='tsim-supplier-prices.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  useEffect(()=>{
    if(!download||view?.latest?.id!==download.id)return;
    if(view.latest.status==='FAILED'){setMessage('TSim не обновлён. Прежние данные сохранены. Можно скачать последний успешный снимок.');setDownload(null);return;}
    if(view.latest.status==='SUCCEEDED'){
      const target=download;setDownload(null);setBusy(true);
      void saveFile(target.query).then(()=>setMessage('Цены поставщика обновлены из API и выгружены. Розница LETO не менялась.')).catch(error=>setMessage(error.message)).finally(()=>setBusy(false));
    }
  },[download,view]);
  const running=Boolean(view?.latest&&['QUEUED','RUNNING'].includes(view.latest.status));
  async function start(withDownload:boolean){setBusy(true);setMessage('');queueKey.current??=crypto.randomUUID();try{const response=await fetch('/api/admin/catalog/supplier',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestKey:queueKey.current})});const data=await response.json();if(!response.ok)throw Error(data.message);queueKey.current=null;if(withDownload)setDownload({id:data.id,query:filters.toString()});setView(await load());setMessage('Обновление поставлено в очередь. Файл будет подготовлен после получения полного каталога.');}catch(error){setMessage(error instanceof Error?error.message:'Результат неизвестен. Повторите с тем же запросом.');}finally{setBusy(false);}}
  async function review(planId:string,revision:number){const key=planId+':'+revision;reviews.current.set(key,reviews.current.get(key)??crypto.randomUUID());setBusy(true);setMessage('');try{const response=await fetch('/api/admin/catalog/supplier/review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({planId,revision,requestKey:reviews.current.get(key)})});const data=await response.json();if(!response.ok)throw Error(data.message);setView(await load());setMessage('Изменение закупки проверено. Розничная цена не менялась.');}catch(error){setMessage(error instanceof Error?error.message:'Не удалось подтвердить проверку.');}finally{setBusy(false);}}
  return <section className="space-y-5 rounded-2xl border p-5" aria-label="Закупочные цены TSim"><h2 className="text-xl font-semibold">Закупочные цены TSim</h2><p className="text-sm text-muted-foreground">Здесь — данные поставщика. Розничные цены и условия LETO меняются только публикацией Excel-прайса ниже. Ошибка API или пропуск тарифа не снимает его с продажи.</p>
    <div className="flex flex-wrap gap-3"><Button pending={busy} disabled={busy||running||!view?.enabled||Boolean(download)} onClick={()=>void start(true)}>Скачать цены поставщика</Button><Button pending={busy} variant="outline" disabled={busy||running||!view?.enabled} onClick={()=>void start(false)}>Обновить из API</Button>{view?.successful&&<Button pending={busy} variant="outline" disabled={busy} onClick={()=>{setBusy(true);void saveFile(filters.toString()).catch(error=>setMessage(error.message)).finally(()=>setBusy(false));}}>Скачать последний снимок</Button>}</div>
    <p className="text-sm">Последнее успешное полное обновление: {date(view?.successful?.finishedAt)}</p>
    {view&&!view.enabled&&<p className="text-sm">Обновление TSim не настроено. Сохранённые данные доступны без закупки eSIM.</p>}
    {running&&<p role="status">{view?.latest?.status==='QUEUED'?'Ожидает обработчика':'Получаем полный каталог'}: {view?.latest?.received??0} из {view?.latest?.total??'…'} тарифов. Неполные данные не публикуются.</p>}
    {view?.latest?.status==='FAILED'&&<p className="text-sm">Последняя попытка не завершена. Закупки и доступность не изменены этой попыткой.</p>}
    {message&&<p role="status" className="text-sm">{message}</p>}
    <div className="grid gap-3 sm:grid-cols-2"><div><Label htmlFor="supplier-search">Поиск по названию или коду</Label><Input id="supplier-search" maxLength={100} value={q} onChange={event=>{setQ(event.target.value);setPage(1);}}/></div><div><Label htmlFor="supplier-state">Показать тарифы</Label><select id="supplier-state" className="h-10 w-full rounded-md border bg-background px-3" value={state} onChange={event=>{setState(event.target.value);setPage(1);}}><option value="all">Все</option><option value="changed">Цена изменилась</option><option value="unavailable">Подтверждённо недоступные</option></select></div></div>
    <p className="text-sm">Найдено: {view?.total??'…'}. Выгрузка учитывает выбранные фильтры.</p>
    <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{['Коды','Тариф','Закупка','Изменение','Доступность','Проверка'].map(title=><th key={title} className="p-2">{title}</th>)}</tr></thead><tbody>{view?.rows.map(row=><tr key={row.id} className="border-t"><td className="p-2"><span className="block">{row.letoCode??'Без кода LETO'}</span><code>{row.supplierPlanId}</code></td><td className="min-w-52 p-2"><b>{row.supplierName??row.name}</b>{row.supplierName!==row.name&&<p>LETO: {row.name}</p>}</td><td className="whitespace-nowrap p-2">{row.cost??'Неизвестна'} {row.currency??''}<small className="block">{date(row.updatedAt)}</small></td><td className="min-w-48 p-2">{row.changed?<><b>Цена изменилась</b><p>{row.previousCost??'Неизвестна'} {row.previousCurrency??''} → {row.cost} {row.currency}</p><small>{date(row.changedAt)}</small></>:'—'}</td><td className="p-2">{row.available===null?'Не проверена':row.available?'Доступен':'Недоступен: новые покупки остановлены'}</td><td className="p-2">{row.changed&&<Button pending={busy} variant="outline" disabled={busy} onClick={()=>void review(row.id,row.revision)}>Проверено</Button>}</td></tr>)}</tbody></table></div>
    <div className="flex items-center gap-3"><Button variant="outline" disabled={page===1} onClick={()=>setPage(page-1)}>Назад</Button><span>Страница {page}</span><Button variant="outline" disabled={!view||page*view.pageSize>=view.total} onClick={()=>setPage(page+1)}>Далее</Button></div>
  </section>;
}
