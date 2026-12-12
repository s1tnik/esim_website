"use client";
import {CheckoutForm} from '@/components/checkout/checkout-form';
import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { CalendarDays, Check, ChevronDown, ShieldCheck, Smartphone, Info } from 'lucide-react';
import { rub, type Plan } from '@/lib/catalog';
import { dataLabel, plansForDuration, tariffCategory } from '@/lib/catalog/tariff';
import { CompatibilityButton } from './compatibility-dialog';
import { TariffDetails } from './tariff-details';

export function TariffSelector({ plans, country, countryCode, initialPlanId, mode, checkoutEnabled, email, account, heading }: {
  heading?:React.ReactNode;
  plans: Plan[]; country: string; countryCode: string; initialPlanId?: string; mode: 'demo' | 'database'; checkoutEnabled: boolean; email?:string; account?:{availablePoints:number;cashbackPercent:number;spendingPercent:number};
}) {
  const emailContainerId=useId();
  const [checkoutBusy,setCheckoutBusy]=useState(false),[summaryMinor,setSummaryMinor]=useState<number|null>(null);
  const eligible = plans.filter(p => p.purchasable !== false);
  const durations = [...new Set(eligible.map(p => p.days))].sort((a, b) => a - b);
  const initial = eligible.find(p => p.id === initialPlanId);
  const [days, setDays] = useState(initial?.days ?? durations[0]);
  const [selectedId, setSelectedId] = useState(initial?.id ?? '');
  const [returnVisible, setReturnVisible] = useState(false);
  const selection = useRef<HTMLDivElement>(null);
  const available = plansForDuration(eligible, days);
  const selected = available.find(p => p.id === selectedId) ?? available[0];
  useEffect(() => {
    const el = selection.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setReturnVisible(!entry.isIntersecting && entry.boundingClientRect.top < 0), { rootMargin: '-90px 0px 0px 0px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  function choose(plan: Plan) {
    setSelectedId(plan.id);
    setDays(plan.days);
    const url = new URL(location.href);
    url.searchParams.set('plan', plan.id);
    history.replaceState(null, '', url.pathname + url.search);
  }
  function duration(value: number) {
    setDays(value);
    const current = plansForDuration(eligible, value);
    if (current[0]) choose(current[0]);
    else setSelectedId('');
  }
  const canCheckout = mode === 'database' && Boolean(selected?.priceId) && checkoutEnabled;
  const checkoutUrl = selected ? `/checkout/${encodeURIComponent(selected.id)}?country=${encodeURIComponent(countryCode.toLowerCase())}` : '';
  return <>
    <div className="tariff-layout" ref={selection} id="tariff-choice">
      <section className="tariff-choice-panel" aria-label="Выбор тарифа">
        {heading}
        {mode==='database'&&selected?.priceId&&<div className="tariff-email-block"><h2>Получите eSIM на email</h2><div id={emailContainerId}/></div>}
        <div className="tariff-duration"><label htmlFor="trip-duration"><CalendarDays size={21} />На сколько дней нужен интернет?</label><div><select id="trip-duration" value={days ?? ''} disabled={!durations.length||checkoutBusy} onChange={e => duration(Number(e.target.value))}>{durations.length ? durations.map(day => <option value={day} key={day}>{day} дней</option>) : <option value="">Нет тарифов</option>}</select><ChevronDown size={18} /></div></div>
        {selected && <div className="tariff-conditions"><h2>Условия выбранного пакета</h2><TariffDetails plan={selected} />{selected.coverages && selected.coverages.length > 1 && <details className="tariff-coverage"><summary>Страны покрытия ({selected.coverages.length})</summary><p>{selected.coverages.map(c => c.name).join(', ')}</p></details>}</div>}
        <fieldset className="tariff-options"><legend className="sr-only">Доступные пакеты</legend>{available.map(plan => <label className={`tariff-option ${selected?.id === plan.id ? 'is-selected' : ''}`} key={plan.id}>
          <input type="radio" disabled={checkoutBusy} name="tariff" value={plan.id} checked={selected?.id === plan.id} onChange={() => choose(plan)} />
          <span className="tariff-option-copy"><strong>{dataLabel(plan)}{tariffCategory(plan) && <span> · {tariffCategory(plan)}</span>}</strong><small>{plan.description ?? plan.name ?? 'Интернет для вашей поездки'}</small></span>
          <b>{rub(plan.price)}</b><span className="tariff-check" aria-hidden="true">{selected?.id === plan.id && <Check size={14} />}</span>
        </label>)}</fieldset>
        {!selected && <div className="tariff-empty" role="status"><h2>Пока нет доступных тарифов</h2><p>Попробуйте выбрать другое направление.</p><Link className="leto-button pale" href="/countries">Посмотреть все страны</Link></div>}

      </section>
      <aside id="tariff-order" className="tariff-summary" aria-label="Итог выбора">
        <h2>К оплате</h2><div className="tariff-advice"><Info size={20} /><p>Перед покупкой убедитесь, что ваш телефон поддерживает eSIM.</p></div>
        <CompatibilityButton modal className="leto-button pale"><Smartphone size={18} />Проверить совместимость</CompatibilityButton>
        {selected && <div className="tariff-summary-plan"><strong>{country}</strong><p>{dataLabel(selected)} · {selected.days} дней</p></div>}
        {mode==='database'&&selected?.priceId?<CheckoutForm planId={selected.id} priceId={selected.priceId} priceMinor={Math.round(selected.price*100)} email={email} account={account} enabled={checkoutEnabled} emailContainerId={emailContainerId} onTotalChange={setSummaryMinor} onPendingChange={setCheckoutBusy}/>:<><div className="tariff-total"><span>Итого</span><strong aria-live="polite">{selected?rub(selected.price):'—'}</strong></div><button className="leto-button tariff-checkout" disabled type="button">Демонстрационный тариф</button></>}
        {!(mode==='database'&&selected?.priceId)&&<p className="tariff-legal">Условия: <Link href="/info/offer">Договор-оферта</Link> и <Link href="/info/privacy">Политика конфиденциальности</Link>.</p>}
      </aside>
    </div>
    {returnVisible && <div className="tariff-return"><button type="button" onClick={() => selection.current?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' })}>Вернуться к выбору</button></div>}
    {selected && <div className="tariff-mobile-bar" aria-label="Выбранный тариф"><div><small>{selected.days} дней · {dataLabel(selected)}</small><strong>{rub((summaryMinor??Math.round(selected.price*100))/100)}</strong></div>{canCheckout ? <button className="leto-button" type="button" onClick={()=>document.getElementById('tariff-order')?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'})} aria-label="Оформить выбранный тариф">Оформить</button> : <span>{mode === 'demo' ? 'Демо' : 'Недоступно'}</span>}</div>}
  </>;
}
