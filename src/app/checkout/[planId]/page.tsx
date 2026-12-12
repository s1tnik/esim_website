import {checkoutAccount} from "@/lib/account/checkout-summary";
import Link from "next/link";
import { notFound } from "next/navigation";
import { catalogData } from "@/lib/catalog/server";
import { currentUser } from "@/lib/auth/http";
import { TariffDetails } from "@/components/site/tariff-details";
import { rub } from "@/lib/catalog";
import { CheckoutForm } from "@/components/checkout/checkout-form";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  CardDescription,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
export const metadata = {
  title: "Оформление заказа",
  robots: { index: false, follow: false },
};
export default async function CheckoutPage({
  params,
  searchParams,
}: {
  params: Promise<{ planId: string }>;
  searchParams: Promise<{ country?: string | string[] }>;
}) {
  const { planId } = await params;
  const [catalog, user] = await Promise.all([catalogData(), currentUser()]);
  const plan = catalog.items.find((p) => p.id === planId);
  if (catalog.mode !== "database" || !plan?.priceId || !plan.purchasable)
    notFound();
  const account=user?await checkoutAccount(user.id):undefined;
  const query = await searchParams;
  const requestedCountry = typeof query.country === 'string' ? query.country.toUpperCase() : '';
  const returnCountry = plan.coverages?.some(c => c.code === requestedCountry) || plan.code === requestedCountry ? requestedCountry : plan.code;
  const returnUrl = /^[A-Z]{2}$/.test(returnCountry) ? `/countries/${returnCountry.toLowerCase()}?plan=${encodeURIComponent(plan.id)}` : '/countries';
  return (
    <main className="shell min-h-[70vh] py-12">
      <Button asChild variant="link" className="px-0">
        <Link href={returnUrl}>К выбору тарифа</Link>
      </Button>
      <h1 className="my-5 text-3xl tracking-tight md:text-4xl">
        Оформление заказа
      </h1>
      <div className="grid items-start gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-2xl">
              {plan.flag} {plan.country}
            </CardTitle>
            <CardDescription>{plan.name}</CardDescription>
          </CardHeader>
          <CardContent>
            <TariffDetails plan={plan} />
            <p className="text-3xl font-semibold">{rub(plan.price)}</p>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Итоговая сумма будет сохранена в заказе. Следующий шаг — страница
              заказа и переход к оплате.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Контактные данные</CardTitle>
          </CardHeader>
          <CardContent>
            <CheckoutForm
              planId={plan.id}
              priceId={plan.priceId}
              email={user?.email}
              enabled={catalog.checkoutEnabled}
              priceMinor={Math.round(plan.price*100)}
              account={account}
            />
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
