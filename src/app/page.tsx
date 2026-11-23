import { Storefront } from "@/components/storefront";
import { catalogData } from "@/lib/catalog/server";
export const dynamic = "force-dynamic";
export default async function Home() {
  const data = await catalogData();
  return (
    <Storefront
      initialPlans={data.items}
      catalogMode={data.mode}
      checkoutEnabled={data.checkoutEnabled}
    />
  );
}
