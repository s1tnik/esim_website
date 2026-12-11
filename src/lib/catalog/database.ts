import type { PrismaClient } from "@/generated/prisma/client";
import { publicTariffDetails } from "./details";
import type { Plan } from "@/lib/catalog";
export async function publicPlans(db: PrismaClient): Promise<Plan[]> {
  const rows = await db.plan.findMany({
    where: {
      published: true,
      supplierActive: true,
      prices: { some: { active: true, currency: "RUB" } },
    },
    select: {
      id: true,
      name: true,
      description: true,
      unlimited: true,
      networkTypes: true,
      hotspotAllowed: true,
      activationWindowDays: true,
      highSpeedDailyMb: true,
      throttledSpeedValue: true,
      throttledSpeedUnit: true,
      durationDays: true,
      dataAllowanceMb: true,
      isDaily: true,
      scheduledActivation: true,
      coverages: {
        select: {
          country: { select: { code: true, nameRu: true, region: true } },
          operators: true,
        },
        orderBy: { countryCode: "asc" },
      },
      prices: {
        where: { active: true, currency: "RUB" },
        select: { id: true, amountMinor: true },
        take: 1,
      },
    },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  return rows.map((row) => {
    const country = row.coverages[0]?.country;
    const code = country?.code ?? "";
    const flag = code
      ? String.fromCodePoint(
          ...code.split("").map((c) => 127397 + c.charCodeAt(0)),
        )
      : "🌍";
    return {
      id: row.id,
      ...publicTariffDetails(row),
      operators: [...new Set(row.coverages.flatMap(c => c.operators))],
      coverages: row.coverages.map(({ country, operators }) => ({
        operators,
        code: country.code,
        name: country.nameRu,
        region: country.region,
      })),
      name: row.name,
      country:
        row.coverages.length === 1 ? (country?.nameRu ?? row.name) : row.name,
      code,
      region: country?.region ?? "Другие",
      flag,
      gb: row.dataAllowanceMb === null ? null : Number(row.dataAllowanceMb) / 1024,
      days: row.durationDays,
      price: row.prices[0].amountMinor / 100,
      priceId: row.prices[0].id,
      isDaily: row.isDaily,
      purchasable: !row.scheduledActivation,
    };
  });
}
