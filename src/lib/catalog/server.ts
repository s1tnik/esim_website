import "server-only";
import { plans } from "@/lib/catalog";
import { getDb } from "@/lib/db/client";
import { publicPlans } from "./database";
import { paymentsAvailable } from "@/lib/payments/runtime";
export async function catalogData() {
  const mode: "demo" | "database" = process.env.CATALOG_MODE === "database" ? "database" : "demo";
  return {
    mode,
    items: mode === "demo" ? plans : await publicPlans(getDb()),
    checkoutEnabled: mode === "database" && paymentsAvailable(),
  };
}
