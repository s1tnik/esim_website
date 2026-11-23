import Image from "next/image";
import Link from "next/link";
import {
  Check,
  Globe2,
  CreditCard,
  Signal,
  Wallet,
  Headphones,
  Zap,
  Wifi,
  Smartphone,
  MapPin,
  ScanLine,
  Sun,
} from "lucide-react";
import type { Plan } from "@/lib/catalog";
import { destinations } from "@/lib/destinations/countries";
import { DestinationSearch } from "@/components/site/destination-search";
import { CountryCard } from "@/components/site/country-card";
import { FaqList } from "@/components/site/faq-list";
import { Reviews } from "@/components/site/reviews";
import { mainFaq } from "@/lib/site-content";
const benefits = [
  {
    icon: CreditCard,
    title: "Оплата российскими картами",
    text: "Привычные способы оплаты через ЮKassa. Сейчас — в тестовом режиме.",
    tone: "yellow",
  },
  {
    icon: Signal,
    title: "Сети местных операторов",
    text: "Покрытие и доступные сети — в условиях выбранного тарифа.",
    tone: "blue",
  },
  {
    icon: Wallet,
    title: "Стоимость известна заранее",
    text: "Выбирайте объём и срок поездки. Цена сохраняется в вашем заказе.",
    tone: "plain",
  },
  {
    icon: Headphones,
    title: "Помощь с подключением",
    text: "Понятные инструкции для установки и настройки вашей eSIM.",
    tone: "blue",
  },
  {
    icon: Zap,
    title: "Профиль без пластиковой SIM",
    text: "Установка по QR-коду или данным из заказа — на совместимое устройство.",
    tone: "yellow",
  },
  {
    icon: Wifi,
    title: "Интернет для ваших планов",
    text: "Карты, мессенджеры, работа. Условия раздачи смотрите в тарифе.",
    tone: "plain",
  },
];
export function Storefront({
  initialPlans,
  catalogMode,
}: {
  initialPlans: Plan[];
  catalogMode: string;
  checkoutEnabled: boolean;
}) {
  const countries = destinations(initialPlans);
  const popular = [
    "TR",
    "TH",
    "CN",
    "AE",
    "EG",
    "VN",
    "JP",
    "IT",
    "ID",
    "FR",
    "US",
    "KR",
    "ES",
    "DE",
  ];
  const featured = [...countries]
    .sort(
      (a, b) =>
        (popular.indexOf(a.code) < 0 ? 999 : popular.indexOf(a.code)) -
        (popular.indexOf(b.code) < 0 ? 999 : popular.indexOf(b.code)),
    )
    .slice(0, 14);
  return (
    <main>
      <section className="leto-hero">
        <div className="hero-image">
          <Image
            src="/images/leto-coast.webp"
            alt="Путешественница с телефоном на солнечном морском побережье"
            fill
            sizes="(max-width: 700px) 100vw, 70vw"
            preload
          />
        </div>
        <div className="hero-shade" />
        <div className="shell hero-inner">
          <div className="hero-copy">
            <span className="hero-kicker">
              <Sun size={16} />
              Больше впечатлений. Меньше забот.
            </span>
            <h1>
              Интернет для
              <br />
              путешествий
              <br />
              <span>без роуминга</span>
            </h1>
            <p className="hero-subtitle">
              Подключайте eSIM до поездки
              <br />и открывайте мир на связи.
            </p>
            <DestinationSearch />
            <ul className="hero-perks">
              <li>
                <Check size={17} />
                {catalogMode === "demo"
                  ? "Направления для ваших путешествий"
                  : `${countries.length} направлений в каталоге`}
              </li>
              <li>
                <Check size={17} />
                Простая установка по инструкции
              </li>
              <li>
                <Check size={17} />
                Оплата через ЮKassa <span className="mini-payment">МИР</span>
                <span className="mini-payment">СБП</span>
              </li>
            </ul>
          </div>
        </div>
      </section>
      <section id="catalog" className="shell section-space">
        <div className="section-heading">
          <div>
            <span className="eyebrow">ВАШЕ СЛЕДУЮЩЕЕ ПУТЕШЕСТВИЕ</span>
            <h2>Выберите свою eSIM</h2>
          </div>
          <span className="quiet-label">
            {catalogMode === "demo"
              ? "Демонстрационные тарифы"
              : "Тестовый каталог"}
          </span>
        </div>
        <div className="catalog-tools">
          <span className="catalog-tab">
            <MapPin size={16} />
            Страны
          </span>
          <Link className="compatibility-link" href="/help/compatibility">
            <Smartphone size={17} />
            Проверить совместимость с моим устройством
          </Link>
        </div>
        <div
          className={`country-grid ${featured.length <= 8 ? "country-grid-small" : ""}`}
        >
          {featured.map((country) => (
            <CountryCard country={country} key={country.code} />
          ))}
        </div>
        {countries.length === 0 && (
          <p className="empty-note">
            В каталоге пока нет доступных направлений.
          </p>
        )}
        <div className="catalog-more">
          <span />
          <Link className="leto-button" href="/countries">
            <Globe2 size={17} />
            Показать все страны
          </Link>
          <span />
        </div>
      </section>
      <section className="shell section-space benefits-section">
        <div className="section-heading centered">
          <h2>
            Почему путешественники выбирают
            <br className="desktop-break" />{" "}
            <span className="underlined">LETO eSIM</span>
          </h2>
        </div>
        <div className="benefit-grid">
          {benefits.map(({ icon: Icon, title, text, tone }) => (
            <article className={`benefit-card tone-${tone}`} key={title}>
              <span className="benefit-icon">
                <Icon size={24} />
              </span>
              <div>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            </article>
          ))}
        </div>
      </section>
      <section id="how" className="shell section-space">
        <div className="installation-panel">
          <h2>Как установить eSIM</h2>
          <p className="section-intro">
            Всего три простых шага — и вы готовы к поездке.
          </p>
          <div className="install-steps">
            {[
              {
                icon: Smartphone,
                title: "Проверьте совместимость",
                text: "Убедитесь, что ваш телефон поддерживает eSIM.",
              },
              {
                icon: Globe2,
                title: "Выберите страну и тариф",
                text: "Подберите подходящий пакет под ваши планы.",
              },
              {
                icon: ScanLine,
                title: "Установите eSIM",
                text: "Используйте QR-код и инструкцию из вашего заказа.",
              },
            ].map(({ icon: Icon, title, text }, i) => (
              <article key={title}>
                <span className="step-number">{i + 1}</span>
                <div>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </div>
                <Icon className="step-icon" size={34} />
              </article>
            ))}
          </div>
          <div className="installation-actions">
            <Link className="leto-button" href="/help/installation">
              Подробная инструкция
            </Link>
            <Link className="leto-button pale" href="/help/compatibility">
              <Smartphone size={17} />
              Проверить совместимость
            </Link>
          </div>
        </div>
      </section>
      <Reviews />
      <section id="faq" className="shell section-space faq-section">
        <div className="section-heading">
          <div>
            <h2>Вопросы и ответы</h2>
            <p>Самое важное — перед вашей первой поездкой с eSIM.</p>
          </div>
        </div>
        <FaqList items={mainFaq} />
        <div className="center-action">
          <Link className="leto-button pale" href="/help/faq">
            Остальные вопросы
          </Link>
        </div>
      </section>
    </main>
  );
}
