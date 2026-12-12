import { publicFaq } from '@/lib/content/public';
import { Storefront } from "@/components/storefront";
import { catalogData } from "@/lib/catalog/server";
export const dynamic = "force-dynamic";
export default async function Home() {
  const [data, faq] = await Promise.all([catalogData(), publicFaq()]);
  return (
    <Storefront
      faqItems={faq.items.filter(item => item.featured||item.id==='choose-plan')}
      initialPlans={data.items}
      catalogMode={data.mode}
      checkoutEnabled={data.checkoutEnabled}
    />
  );
}
