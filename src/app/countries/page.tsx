import { catalogData } from "@/lib/catalog/server";
import { destinations } from "@/lib/destinations/countries";
import { CountryCatalog } from "@/components/site/country-catalog";
import { DestinationSearch } from "@/components/site/destination-search";
export const dynamic = "force-dynamic";
export const metadata = { title: "Страны и тарифы" };
export default async function Countries() {
  const data = await catalogData();
  return (
    <main className="shell content-page">
      <span className="eyebrow">ВЕСЬ МИР НА СВЯЗИ</span>
      <h1>Страны и тарифы</h1>
      <p className="page-intro">
        Найдите своё направление. Или введите город — мы подскажем страну.
      </p>
      <div className="catalog-search">
        <DestinationSearch />
      </div>
      <CountryCatalog countries={destinations(data.items)} />
      <p className="source-note">
        Географический справочник:{" "}
        <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">
          GeoNames
        </a>
        , CC BY 4.0. Доступность тарифов определяется каталогом магазина.
      </p>
    </main>
  );
}
