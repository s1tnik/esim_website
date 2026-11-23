import Link from "next/link";
import { notFound } from "next/navigation";
import { catalogData } from "@/lib/catalog/server";
import { currentUser } from "@/lib/auth/http";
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
}: {
  params: Promise<{ planId: string }>;
}) {
  const { planId } = await params;
  const [catalog, user] = await Promise.all([catalogData(), currentUser()]);
  const plan = catalog.items.find((p) => p.id === planId);
  if (catalog.mode !== "database" || !plan?.priceId || !plan.purchasable)
    notFound();
  return (
    <main className="shell min-h-[70vh] py-12">
      <Button asChild variant="link" className="px-0">
        <Link href="/#catalog">← К тарифам</Link>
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
            <p className="text-muted-foreground">
              {plan.gb !== null
                ? `${plan.gb} ГБ${plan.isDaily ? " в день" : ""}`
                : "Объём по условиям тарифа"}{" "}
              · {plan.days} дней
            </p>
            <p className="text-3xl font-semibold">{rub(plan.price)}</p>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Итоговая сумма будет сохранена в заказе. Следующий шаг — страница
              заказа и переход к тестовой оплате ЮKassa.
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
            />
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
