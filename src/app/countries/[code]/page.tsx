import Link from "next/link";
import { notFound } from "next/navigation";
import { catalogData } from "@/lib/catalog/server";
import {
  destinations,
  countryName,
  flagFor,
  tariffCount,
} from "@/lib/destinations/countries";
import countryData from "@/data/countries.json";
import { rub } from "@/lib/catalog";
import { Smartphone, CalendarDays, Wifi, Info } from "lucide-react";
export const dynamic = "force-dynamic";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const valid = /^[a-zA-Z]{2}$/.test(code);
  return {
    title: valid ? `eSIM — ${countryName(code.toUpperCase())}` : "Направление",
  };
}
export default async function CountryPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code: raw } = await params;
  const code = raw.toUpperCase();
  if (!/^[A-Z]{2}$/.test(code) || !countryData.some((c) => c.code === code))
    notFound();
  const data = await catalogData();
  const country = destinations(data.items).find((c) => c.code === code);
  return (
    <main className="shell content-page">
      <Link className="back-link" href="/countries">
        Все страны
      </Link>
      <div className="country-page-heading">
        <span aria-hidden="true">{flagFor(code)}</span>
        <div>
          <span className="eyebrow">ИНТЕРНЕТ ДЛЯ ВАШЕЙ ПОЕЗДКИ</span>
          <h1>{countryName(code)}</h1>
        </div>
      </div>
      <p className="page-intro">
        {country
          ? `${tariffCount(country.plans.length)} для вашего путешествия. Выберите подходящий объём и срок.`
          : "Для этого направления пока нет доступных тарифов."}
      </p>
      <Link className="compatibility-link" href="/help/compatibility">
        <Smartphone size={17} />
        Сначала проверьте совместимость телефона
      </Link>
      {country && (
        <div className="plan-grid">
          {[...country.plans]
            .sort((a, b) => a.price - b.price)
            .map((plan) => (
              <article className="plan-card" key={plan.id}>
                <span className="plan-label">
                  {data.mode === "demo" ? "Пример тарифа" : "Тестовый тариф"}
                </span>
                <h2>
                  {plan.gb === null ? "Пакет интернета" : `${plan.gb} ГБ`}
                  {plan.isDaily ? <small> в день</small> : null}
                </h2>
                <div className="plan-specs">
                  <span>
                    <CalendarDays size={17} />
                    {plan.days} дней
                  </span>
                  <span>
                    <Wifi size={17} />
                    Интернет
                  </span>
                </div>
                <p>{plan.name ?? `${country.name} · пакет для поездки`}</p>
                <strong className="plan-price">{rub(plan.price)}</strong>
                {data.mode === "database" && plan.priceId ? (
                  <Link href={`/checkout/${plan.id}`} className="leto-button">
                    {data.checkoutEnabled
                      ? "Оформить тестовый заказ"
                      : "Посмотреть оформление"}
                  </Link>
                ) : (
                  <span className="demo-plan-note">
                    <Info size={16} />
                    Демонстрация, покупка недоступна
                  </span>
                )}
              </article>
            ))}
        </div>
      )}
      <p className="source-note">
        Сейчас сайт работает в тестовом режиме. Реальные списания и выдача eSIM
        отключены.
      </p>
    </main>
  );
}
