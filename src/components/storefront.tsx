import {CountryFlag} from '@/components/site/country-flag';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, Check } from 'lucide-react';
import type { Plan } from '@/lib/catalog';
import { destinations } from '@/lib/destinations/countries';
import { DestinationSearch } from '@/components/site/destination-search';
import { FaqList } from '@/components/site/faq-list';
import { Reviews } from '@/components/site/reviews';
import type { ContentPayload } from '@/lib/content/schema';
import { HomeBenefits, HomeSteps } from '@/components/site/home-sections';
import { CompatibilityButton } from '@/components/site/compatibility-dialog';
import { PaymentLogos } from '@/components/site/payment-logos';
const popular = ['TR', 'EG', 'CN', 'TH', 'AE', 'VN', 'JP', 'IT', 'ID', 'FR', 'US', 'KR', 'ES', 'DE'];
export function Storefront({ initialPlans, catalogMode, faqItems }: { faqItems: Extract<ContentPayload, {kind: 'faq'}>['items']; initialPlans: Plan[]; catalogMode: string; checkoutEnabled: boolean }) {
  const countries = destinations(initialPlans);
  const featured = [...countries].sort((a, b) => {
    const rank = (code: string) => popular.includes(code) ? popular.indexOf(code) : 999;
    return rank(a.code) - rank(b.code);
  }).slice(0, 14);
  return <main className="home-page">
    <section className="home-hero">
      <div className="shell home-hero-inner">
        <div className="home-hero-copy">
          <h1><span className="home-title-desktop">eSIM для путешествий</span><span className="home-title-mobile">Интернет для путешествий <em>без роуминга</em></span></h1>
          <p className="home-subtitle">Стабильный и выгодный интернет<br />в любой стране</p>
          <p className="home-lead">Подключите eSIM для путешествий за 1 минуту</p>
          <DestinationSearch />
          <div className="home-trust"><span><Check size={17} /> {catalogMode === 'demo' ? 'Для ваших путешествий' : `${countries.length} направлений`}</span><span><Check size={17} /> Безопасная оплата</span><PaymentLogos /></div>
        </div>
        <picture className="home-hero-picture"><source media="(max-width: 700px)" srcSet="/images/leto/hero-mobile.webp" /><img src="/images/leto/hero-desktop.webp" alt="Парашютист с жёлтой табличкой «Вам интернет. Распишитесь. LETO eSIM»" fetchPriority="high" width="1107" height="1421" /></picture>
      </div>
    </section>
    <section id="catalog" className="shell home-section">
      <div className="home-heading home-country-heading"><div><h2>Выберите свою eSIM</h2><p>Популярные направления для путешествий</p></div><CompatibilityButton className="leto-button pale home-desktop-compatibility">Проверить совместимость eSIM с моим телефоном</CompatibilityButton></div>
      <div className={`home-countries ${featured.length <= 8 ? "home-countries-few" : ""}`}>{featured.map((country, i) => <Link className={`home-country ${i >= 5 ? 'home-country-extra' : ''}`} data-country={country.code} key={country.code} href={`/countries/${country.code.toLowerCase()}`}>
        <CountryFlag code={country.code}/>
        <strong>{country.name}</strong><small>Смотреть тарифы</small><ArrowRight className="home-country-arrow" size={18} aria-hidden="true" />
      </Link>)}</div>
      {countries.length === 0 && <p className="empty-note">В каталоге пока нет доступных направлений.</p>}
      <div className="home-country-actions"><Link className="leto-button" href="/countries">Показать все страны<ArrowRight size={20} aria-hidden="true" /></Link></div>
    </section>
    <HomeBenefits />
    <HomeSteps />
    <Reviews />
    <section id="faq" className="shell home-section home-faq">
      <div className="home-heading"><h2>Вопросы и ответы</h2><p>Всё о покупке, установке и использовании eSIM</p></div>
      <FaqList items={faqItems} />
      <div className="home-country-actions"><Link className="leto-button" href="/help/faq">Посмотреть остальные ответы<ArrowRight size={20} aria-hidden="true" /></Link></div>
    </section>
  </main>;
}
