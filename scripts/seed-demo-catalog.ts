import { config } from "dotenv";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
config({ path: [".env.local", ".env"], quiet: true });
async function main() {
  if (process.env.NODE_ENV === "production" || !process.env.DATABASE_URL)
    throw new Error("Development database required.");
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
    log: [],
  });
  try {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(814372903)`;
      await tx.country.upsert({
        where: { code: "TR" },
        create: { code: "TR", nameRu: "Турция", region: "Европа" },
        update: {},
      });
      const plan = await tx.plan.upsert({
        where: {
          supplier_supplierPlanId: {
            supplier: "demo",
            supplierPlanId: "demo-turkey-1gb-7days",
          },
        },
        create: {
          supplier: "demo",
          supplierPlanId: "demo-turkey-1gb-7days",
          name: "Тестовый тариф: Турция, 1 ГБ",
          durationDays: 7,
          dataAllowanceMb: 1024,
          costAmount: 1,
          costCurrency: "USD",
          published: true,
          supplierActive: true,
          coverages: { create: { countryCode: "TR", operators: [] } },
        },
        update: {},
      });
      if (
        !(await tx.price.findFirst({
          where: { planId: plan.id, currency: "RUB", active: true },
        }))
      )
        await tx.price.create({
          data: {
            planId: plan.id,
            amountMinor: 59123,
            currency: "RUB",
            active: true,
          },
        });
    });
    console.log(
      "Demo tariff added to the development database. No supplier request or payment was made.",
    );
  } finally {
    await db.$disconnect();
  }
}
main().catch(() => {
  console.error("Demo seeding failed. Check the local database configuration.");
  process.exitCode = 1;
});
