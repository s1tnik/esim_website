import type { Plan } from "@/lib/catalog";
export type Destination = {
  code: string;
  name: string;
  region: string;
  flag: string;
  plans: Plan[];
  minPrice: number;
};
export const flagFor = (code: string) =>
  /^[A-Z]{2}$/.test(code)
    ? String.fromCodePoint(
        ...code.split("").map((c) => 127397 + c.charCodeAt(0)),
      )
    : "🌍";
const names = new Intl.DisplayNames(["ru"], { type: "region" });
const shortNames: Record<string, string> = {
  AE: "ОАЭ",
  US: "США",
  GB: "Великобритания",
};
export const countryName = (code: string) =>
  shortNames[code] ?? names.of(code) ?? code;
export function destinations(plans: Plan[]): Destination[] {
  const map = new Map<string, Destination>();
  for (const plan of plans) {
    if (plan.purchasable === false) continue;
    const covered = plan.coverages?.length
      ? plan.coverages
      : [{ code: plan.code, name: plan.country, region: plan.region }];
    for (const entry of covered) {
      if (!/^[A-Z]{2}$/.test(entry.code)) continue;
      const existing = map.get(entry.code) ?? {
        code: entry.code,
        name: countryName(entry.code),
        region: entry.region,
        flag: flagFor(entry.code),
        plans: [],
        minPrice: plan.price,
      };
      if (!existing.plans.some((p) => p.id === plan.id))
        existing.plans.push(plan);
      existing.minPrice = Math.min(existing.minPrice, plan.price);
      map.set(entry.code, existing);
    }
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "ru"));
}
export function tariffCount(count: number) {
  const n = count % 100,
    k = count % 10;
  return `${count} ${n >= 11 && n <= 14 ? "тарифов" : k === 1 ? "тариф" : k >= 2 && k <= 4 ? "тарифа" : "тарифов"}`;
}
