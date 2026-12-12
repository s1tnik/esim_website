import Fuse from "fuse.js";
import cities from "@/data/cities.json";
import countries from "@/data/countries.json";
import { countryName, flagFor } from "./countries";
const en = new Intl.DisplayNames(["en"], { type: "region" });
const aliases: Record<string, string[]> = {
  TR: ["Турцыя", "Туркие", "Turkey", "Turkiye", "Türkiye"],
  TH: ["Тайланд", "Thailand", "Thailland"],
  AE: ["ОАЭ", "UAE", "Emirates", "Эмираты", "United Arab Emirates"],
  US: ["США", "USA", "United States", "Америка"],
  GB: ["UK", "Britain", "Англия"],
  KR: ["Южная Корея", "Korea"],
};
const labels: Record<string, string> = {
  "524901": "Москва",
  "745044": "Стамбул",
  "292223": "Дубай",
  "2988507": "Париж",
  "361291": "Хургада",
  "1151254": "Пхукет",
  "1609350": "Бангкок",
  "1850147": "Токио",
  "5128581": "Нью-Йорк",
};
export const normalizeSearch = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll("ё", "е")
    .trim()
    .replace(/\s+/g, " ");
type Entry = {
  id: string;
  code: string;
  name: string;
  kind: "country" | "city";
  population: number;
  terms: string[];
};
const entries: Entry[] = [
  ...countries
    .filter((c) => /^[A-Z]{2}$/.test(c.code))
    .map((c) => ({
      id: `country:${c.code}`,
      code: c.code,
      name: countryName(c.code),
      kind: "country" as const,
      population: 0,
      terms: [
        c.code,
        countryName(c.code),
        c.nameEn,
        en.of(c.code) ?? c.nameEn,
        ...(aliases[c.code] ?? []),
      ].map(normalizeSearch),
    })),
  ...cities.map((c) => ({
    id: `city:${c.id}`,
    code: c.country,
    name:
      labels[c.id] ??
      c.aliases.find((s) => /^[А-ЯЁа-яё\s-]+$/.test(s)) ??
      c.name,
    kind: "city" as const,
    population: c.population,
    terms: c.aliases.map(normalizeSearch),
  })),
];
const exactIndex = new Map<string, Entry[]>();
for (const entry of entries) {
  for (const term of new Set(entry.terms)) {
    const rows = exactIndex.get(term) ?? [];
    rows.push(entry);
    exactIndex.set(term, rows);
  }
}
const queryCache = new Map<string, Entry[]>();
const fuse = new Fuse(entries, {
  keys: ["terms"],
  threshold: 0.32,
  ignoreLocation: true,
  includeScore: true,
  minMatchCharLength: 2,
});
export type SearchResult = {
  id: string;
  code: string;
  name: string;
  country: string;
  flag: string;
  kind: "country" | "city";
  available: boolean;
};
export function searchDirections(
  query: string,
  availableCodes: Set<string>,
): SearchResult[] {
  const q = normalizeSearch(query).slice(0, 80);
  if (q.length < 2) return [];
  let found = queryCache.get(q);
  if (!found) {
    found = exactIndex.get(q);
    // An exact country name takes precedence over unrelated city aliases.
    if(found?.some(entry=>entry.kind==="country"))found=found.filter(entry=>entry.kind==="country");
    if (!found?.length)
      found = entries.filter((e) => e.terms.some((t) => t.startsWith(q)));
    // Treat an adjacent transposition as one typo before the broader fuzzy fallback.
    if (!found.length) {
      const swapped = new Map<string, Entry>();
      for (let i = 0; i < q.length - 1; i++) {
        const candidate = q.slice(0, i) + q[i + 1] + q[i] + q.slice(i + 2);
        for (const entry of exactIndex.get(candidate) ?? []) swapped.set(entry.id, entry);
      }
      found = [...swapped.values()];
    }
    if (!found.length) found = fuse.search(q, { limit: 40 }).map((r) => r.item);
    else
      found = [...found].sort(
        (a, b) =>
          (a.kind === "country" ? 0 : 1) - (b.kind === "country" ? 0 : 1) ||
          b.population - a.population,
      );
    if (queryCache.size >= 100)
      queryCache.delete(queryCache.keys().next().value!);
    queryCache.set(q, found);
  }
  const matches = found.map((e) => ({ e }));
  return matches
    .slice(0, 8)
    .map(({ e }) => ({
      id: e.id,
      code: e.code,
      name: e.name,
      country: countryName(e.code),
      flag: flagFor(e.code),
      kind: e.kind,
      available: availableCodes.has(e.code),
    }));
}
