import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { buyerAccess } from "@/lib/checkout/http";
import { getDb } from "@/lib/db/client";
import { receiptOrder } from "@/lib/checkout/receipt";
import { paymentsAvailable } from "@/lib/payments/config";
import { dateLabel, money, orderStatuses } from "@/lib/account/status";
import { ReceiptActions } from "@/components/checkout/receipt-actions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
export const metadata = {
  title: "Ваш заказ",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};
export default async function ReceiptPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { access, user } = await buyerAccess();
  const order = await receiptOrder(getDb(), access, id);
  if (!order) notFound();
  return (
    <main className="shell flex min-h-[70vh] flex-col gap-6 py-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 text-3xl tracking-tight">
          Заказ {order.id.slice(0, 8)}
        </h1>
        <Badge variant="secondary">{orderStatuses[order.status]}</Badge>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">
            {order.items[0]?.planName ?? "Ваш заказ"}
          </CardTitle>
          <CardDescription>
            {dateLabel(order.createdAt)}
            {order.buyerEmail ? ` · ${order.buyerEmail}` : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <div>
            {order.items.map((item) => (
              <div
                key={item.id}
                className="flex justify-between gap-4 border-b border-border py-3"
              >
                <span>
                  {item.planName} · {item.durationDays} дней
                </span>
                <strong className="whitespace-nowrap">
                  {money(item.unitPriceMinor, order.currency)}
                </strong>
              </div>
            ))}
          </div>
          <p className="m-0 text-xl font-semibold">
            Итого: {money(order.totalMinor, order.currency)}
          </p>
          <Alert>
            <AlertDescription>
              {order.status === "PAID"
                ? "Тестовая оплата подтверждена. Деньги не списаны. Выдача eSIM появится на следующем этапе."
                : "Тестовый заказ: реального списания и выдачи eSIM не будет."}
            </AlertDescription>
          </Alert>
          <ReceiptActions
            id={id}
            status={order.status}
            enabled={paymentsAvailable()}
          />
        </CardContent>
      </Card>
      {!user && (
        <p className="m-0 text-sm leading-relaxed text-muted-foreground">
          Эта страница доступна в браузере оформления. Чтобы видеть заказ на
          других устройствах,{" "}
          <Link href="/login" className="text-foreground underline">
            подтвердите почту и войдите в кабинет
          </Link>
          .
        </p>
      )}
      <Button variant="outline" asChild className="w-fit">
        <Link href={user ? "/account" : "/#catalog"}>
          {user ? "В личный кабинет" : "К тарифам"}
        </Link>
      </Button>
    </main>
  );
}
