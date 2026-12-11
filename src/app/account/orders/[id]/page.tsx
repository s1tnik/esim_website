import { SupportButton } from '@/components/site/support';
import { BuyerRefundClaimsPanel } from '@/components/buyer-refund-claims';
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { currentUser } from "@/lib/auth/http";
import { getDb } from "@/lib/db/client";
import { ownedOrder } from "@/lib/account/orders";
import { dateLabel, money, orderStatuses } from "@/lib/account/status";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
export default async function OrderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const order = await ownedOrder(getDb(), user.id, id);
  if (!order) notFound();
  return (
    <main className="shell min-h-[70vh] space-y-6 py-12">
      <Button asChild variant="outline">
        <Link href="/account">← В личный кабинет</Link>
      </Button>
      <Card>
        <CardHeader>
          <CardTitle className="text-2xl">
            Заказ {order.id.slice(0, 8)}
          </CardTitle>
          <CardDescription>{dateLabel(order.createdAt)}</CardDescription>
          <Badge variant="secondary" className="w-fit">
            {orderStatuses[order.status]}
          </Badge>
        </CardHeader>
        <CardContent>
          <Button variant="outline" asChild>
            <Link href={`/orders/${order.id}`}>Открыть страницу оплаты</Link>
          </Button>
          <div className="divide-y divide-border">
            {order.items.map((item) => (
              <article
                key={item.id}
                className="flex flex-wrap justify-between gap-4 py-4"
              >
                <div>
                  <h2 className="m-0 text-lg tracking-normal">
                    {item.planName}
                  </h2>
                  {item.esim && !item.refundedAt && <Link className="block text-sm underline" href={`/esims/${item.esim.id}`}>Открыть eSIM</Link>}
                  <p className="mb-0 text-sm text-muted-foreground">
                    {item.durationDays} дней
                    {item.isDaily ? " · ежедневный пакет" : ""}
                  </p>
                </div>
                <strong>{money(item.cashPaidMinor ?? item.unitPriceMinor, order.currency)}</strong>
              </article>
            ))}
          </div>
          <p className="mt-6 text-lg font-semibold">
            Итого: {money(order.totalMinor, order.currency)}
          </p>
        </CardContent>
      </Card>
      <SupportButton className="leto-button w-fit" orderId={id}>Вопрос по заказу</SupportButton>
      <BuyerRefundClaimsPanel orderId={id} />
    </main>
  );
}
