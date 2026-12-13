import { SupportButton } from "@/components/site/support";
import { BuyerRefundClaimsPanel } from "@/components/buyer-refund-claims";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { currentUser } from "@/lib/auth/http";
import { getDb } from "@/lib/db/client";
import { ownedPurchaseDetails } from "@/lib/account/orders";
import { accountHref } from "@/lib/account/navigation";
import { dateLabel, money, orderChannels, orderStatuses } from "@/lib/account/status";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const order = await ownedPurchaseDetails(getDb(), user.id, id);
  if (!order) notFound();
  const website = order.channel === "WEBSITE";
  const price = (minor: number) => money(minor, order.currency);

  return (
    <main className="shell min-h-[70vh] space-y-6 py-12">
      <Button asChild variant="outline">
        <Link href={accountHref("orders")}>← История покупок</Link>
      </Button>
      <Card>
        <CardHeader>
          <CardTitle className="break-all text-2xl">Заказ {order.number}</CardTitle>
          <CardDescription>{dateLabel(order.date)} · {orderChannels[order.channel]}</CardDescription>
          <Badge variant="secondary" className="w-fit">{orderStatuses[order.status]}</Badge>
        </CardHeader>
        <CardContent className="space-y-5">
          {website ? (
            <>
              {order.pricing?.tier && (
                <p className="m-0 text-sm">
                  Уровень {order.paid ? "на момент покупки" : "при оформлении"}: {order.pricing.tier.name}
                  {" · "}Ставка начисления: {order.pricing.tier.cashbackPercent}%
                </p>
              )}
              {order.pricing?.couponCode && <p className="m-0 break-words text-sm">Промокод: {order.pricing.couponCode}</p>}
              <Button variant="outline" asChild><Link href={`/orders/${order.id}`}>Открыть страницу оплаты</Link></Button>
            </>
          ) : <p className="m-0 text-sm">Бонусы начисляются за покупки на сайте LETO eSIM.</p>}
          <div className="divide-y divide-border border-y">
            {order.items.map((item) => (
              <article key={item.id} className="space-y-3 py-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="m-0 min-w-0 break-words text-lg tracking-normal">{item.name}</h2>
                  {item.refund && <Badge variant="secondary">eSIM возвращена</Badge>}
                </div>
                {item.esimId && <Link className="text-sm underline" href={`/esims/${item.esimId}`}>Открыть eSIM</Link>}
                <p className="m-0 text-sm text-muted-foreground">
                  {item.durationDays} дней{item.isDaily ? " · ежедневный пакет" : ""}
                </p>
                <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 text-sm [&_dd]:text-right">
                  <dt>Цена тарифа</dt><dd>{price(item.unitPriceMinor)}</dd>
                  {website && <>
                    <dt>Скидка по промокоду</dt><dd>{price(item.couponDiscountMinor)}</dd>
                    <dt>{order.paid ? "Списано бонусов" : "Бонусы к списанию"}</dt><dd>{item.bonusSpentPoints}</dd>
                    <dt>{order.paid ? "Оплачено деньгами" : "К оплате деньгами"}</dt><dd>{price(item.cashMinor)}</dd>
                  </>}
                </dl>
                {website && item.bonus && item.bonus.status !== "canceled" && (
                  <p className="m-0 text-sm">
                    {item.bonus.status === "frozen" ? `Ожидает подтверждения: ${item.bonus.points} бон.`
                      : item.bonus.status === "expired" ? `Начислено: ${item.bonus.points} бон. · Срок действия истёк`
                      : item.bonus.status === "pending" ? `Ожидаемое начисление: ${item.bonus.points} бон. · Доступны с ${dateLabel(item.bonus.availableAt)}`
                      : `Начислено: ${item.bonus.points} бон. · Доступны с ${dateLabel(item.bonus.availableAt)}`}
                  </p>
                )}
                {item.refund && (
                  <div className="space-y-2 rounded-xl bg-muted/40 p-3 text-sm">
                    <p className="m-0 font-medium">Возврат · {dateLabel(item.refund.at)}</p>
                    <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 [&_dd]:text-right">
                      <dt>Возвращено деньгами</dt>
                      <dd>{item.refund.cashMinor === null ? "Нет данных" : price(item.refund.cashMinor)}</dd>
                      {website && <>
                        <dt>Восстановлено бонусов</dt><dd>{item.refund.restoredPoints}</dd>
                        <dt>Аннулировано бонусов</dt><dd>{item.refund.annulledPoints}</dd>
                      </>}
                    </dl>
                    {website && item.refund.expiredRestoredPoints > 0 && (
                      <p className="m-0 text-muted-foreground">
                        К дате возврата срок действия истёк у {item.refund.expiredRestoredPoints} из восстановленных бонусов.
                      </p>
                    )}
                  </div>
                )}
              </article>
            ))}
          </div>
          <p className="text-lg font-semibold">{order.paid ? "Оплачено за заказ:" : "Сумма заказа:"} {price(order.totalMinor)}</p>
        </CardContent>
      </Card>
      <SupportButton className="leto-button w-fit" orderId={id}>Вопрос по заказу</SupportButton>
      <BuyerRefundClaimsPanel orderId={id} />
    </main>
  );
}
