"use client";
import { useState } from "react";
import { CountryCard } from "./country-card";
import type { Destination } from "@/lib/destinations/countries";
export function CountryCatalog({ countries }: { countries: Destination[] }) {
  const [region, setRegion] = useState("Все страны");
  const regions = ["Все страны", ...new Set(countries.map((c) => c.region))];
  const visible = countries.filter(
    (c) => region === "Все страны" || c.region === region,
  );
  return (
    <>
      <div className="region-tabs" aria-label="Континенты">
        {regions.map((r) => (
          <button
            key={r}
            className={r === region ? "active" : ""}
            type="button"
            aria-pressed={r === region}
            onClick={() => setRegion(r)}
          >
            {r}
          </button>
        ))}
      </div>
      <p className="quiet-label">По алфавиту · {visible.length} {new Intl.PluralRules("ru").select(visible.length)==="one"?"направление":new Intl.PluralRules("ru").select(visible.length)==="few"?"направления":"направлений"}</p>
      <div className="country-grid country-grid-small">
        {visible.map((country) => (
          <CountryCard key={country.code} country={country} />
        ))}
      </div>
      {visible.length === 0 && (
        <p className="empty-note">
          Для этого региона пока нет доступных тарифов.
        </p>
      )}
    </>
  );
}
