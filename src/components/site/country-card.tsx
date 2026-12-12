import {CountryFlag} from './country-flag';
import Link from "next/link";
import { Layers } from "lucide-react";
import { rub } from "@/lib/catalog";
import { tariffCount, type Destination } from "@/lib/destinations/countries";
export function CountryCard({ country }: { country: Destination }) {
  return (
    <Link
      className="country-card"
      href={`/countries/${country.code.toLowerCase()}`}
    >
      <span className="country-count">
        <Layers size={12} />
        {tariffCount(country.plans.length)}
      </span>
      <h3>{country.name}</h3>
      <span className="country-flag" aria-hidden="true">
        <CountryFlag code={country.code}/>
      </span>
      <span className="country-price">
        от <b>{rub(country.minPrice)}</b>
      </span>
    </Link>
  );
}
