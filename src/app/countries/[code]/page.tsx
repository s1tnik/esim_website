import {CountryFlag} from '@/components/site/country-flag';
import {currentUser} from '@/lib/auth/http';
import {checkoutAccount} from '@/lib/account/checkout-summary';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Globe2, Smartphone, ShieldCheck } from 'lucide-react';
import { catalogData } from '@/lib/catalog/server';
import { destinations, countryName, flagFor } from '@/lib/destinations/countries';
import countryData from '@/data/countries.json';
import { TariffSelector } from '@/components/site/tariff-selector';
import { FaqList } from '@/components/site/faq-list';
import { publicFaq } from '@/lib/content/public';
export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return { title: /^[a-zA-Z]{2}$/.test(code) ? `eSIM — ${countryName(code.toUpperCase())}` : 'Направление' };
}
export default async function CountryPage({ params, searchParams }: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ plan?: string | string[] }>;
}) {
  const [{ code: raw }, query] = await Promise.all([params, searchParams]);
  const code = raw.toUpperCase();
  if (!/^[A-Z]{2}$/.test(code) || !countryData.some(c => c.code === code)) notFound();
  const [data,user] = await Promise.all([catalogData(),currentUser()]);
  const account=user?await checkoutAccount(user.id):undefined;
  const country = destinations(data.items).find(c => c.code === code);
  return <main className="shell tariff-page">
    <TariffSelector heading={<>
    <nav className="tariff-breadcrumb" aria-label="Хлебные крошки"><Link href="/countries">Страны и тарифы</Link><span>/</span><span>{countryName(code)}</span></nav>
    <header className="tariff-country-header"><span className="tariff-country-flag" aria-hidden="true"><CountryFlag code={code}/></span><div><h1>{countryName(code)} eSIM</h1><p>Интернет для путешествий. Выберите срок и подходящий пакет.</p></div></header>
    {data.mode === 'demo' && <p className="tariff-demo-label">Демонстрационные тарифы — примеры для проверки интерфейса.</p>}
    </>} plans={country?.plans ?? []} country={countryName(code)} countryCode={code} initialPlanId={typeof query.plan === 'string' ? query.plan : undefined} mode={data.mode} checkoutEnabled={data.checkoutEnabled} email={user?.email} account={account} />
    <section className="tariff-help-section"><h2>Сколько интернета нужно для поездки: {countryName(code)}</h2><p>Ориентиры расхода для разных привычек. Это примеры: они не меняют выбранный тариф и цену.</p><div className="tariff-use-cases">{[
      ['Минимум', 'До 0,5 ГБ в день', 'Карты, такси и бронирования.'],
      ['Старт', 'Около 1 ГБ в день', 'Мессенджеры, почта и поиск.'],
      ['Комфорт', 'Около 2 ГБ в день', 'Соцсети, фото и видеозвонки.'],
      ['Для работы', '2–3 ГБ в день', 'Видеовстречи и загрузка файлов.'],
      ['Безлимит', 'Для активного использования', 'Проверьте дневную квоту и скорость после её расходования.'],
    ].map(([title, amount, text]) => <article key={title} className={`tariff-usage-item ${code === 'EG' && title === 'Комфорт' ? 'is-highlighted' : ''}`}><h3 className="tariff-usage-label">{title}</h3><div className="tariff-usage-chart"><strong>{amount}</strong></div><div className="tariff-usage-description"><h3>{title}</h3><p>{text}</p></div></article>)}</div></section>
    <section className="tariff-help-section"><h2>Связь в путешествии — без лишних сложностей</h2><div className="tariff-benefit-cards"><article><Globe2 /><h3>Местные сети</h3><p>Страны покрытия и доступные операторы указаны в условиях пакета.</p></article><article><Smartphone /><h3>Без пластиковой SIM</h3><p>Установите профиль на совместимое устройство по инструкции.</p></article><article><ShieldCheck /><h3>Сохраните свою SIM</h3><p>Пользуйтесь привычным номером, выбрав туристическую eSIM для интернета.</p></article></div></section>
    <section className="tariff-help-section"><h2>Вопросы и ответы</h2><p>Об установке и использовании eSIM в поездке.</p><FaqList items={(await publicFaq()).items.filter(item => item.featured)} /><Link href="/help/faq" className="leto-button pale">Посмотреть остальные ответы</Link></section>
  </main>;
}
