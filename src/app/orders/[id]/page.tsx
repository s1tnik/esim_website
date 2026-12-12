import {Check,Plane,TriangleAlert,ArrowRight,CircleHelp,Smartphone} from 'lucide-react';
import { SupportButton } from '@/components/site/support';
import { BuyerRefundClaimsPanel } from '@/components/buyer-refund-claims';
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { buyerAccess } from "@/lib/checkout/http";
import { getDb } from "@/lib/db/client";
import { receiptOrder } from "@/lib/checkout/receipt";
import { paymentsAvailable } from "@/lib/payments/runtime";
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
    <main className="shell receipt-page">
      <header className={`receipt-heading ${order.status==='DELIVERED'?'is-ready':''}`}>
        {order.status==='DELIVERED'&&<span className="receipt-success-icon"><Check size={32}/></span>}
        <div><h1>{order.status==='DELIVERED'?'Спасибо за покупку!':`Заказ ${order.id.slice(0,8)}`}</h1>
        <p>{order.status==='DELIVERED'?'Данные установки доступны в вашем заказе.':'Состояние оплаты и выдачи обновляется на этой странице.'}</p>
        {user&&<Link href="/account?tab=esims">Мои eSIM</Link>}</div>
        <Badge variant="secondary">{orderStatuses[order.status]}</Badge>
      </header>
      <div className="receipt-layout">
      <section className="receipt-preparation"><h2><Plane size={24}/>Перед поездкой</h2>
        <ol><li>Откройте данные вашей eSIM в заказе и инструкцию по установке.</li><li>Установите eSIM до поездки, пока есть Wi-Fi. Условия начала действия проверьте в своей покупке.</li><li>По прилёте выберите туристическую eSIM для мобильного интернета и включите роуминг данных именно на ней.</li></ol>
        <p className="receipt-warning"><TriangleAlert size={22}/>Не удаляйте установленную eSIM до окончания поездки.</p>
        <Link href="/help/installation" className="leto-button pale">Инструкция по установке</Link>
      </section>
      <Card className="receipt-order-card">
        <CardHeader>
          <CardTitle className="text-xl">
            Ваш заказ
          </CardTitle>
          <CardDescription>
            № {order.id.slice(0, 8)} · {dateLabel(order.createdAt)}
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
                  {(item.couponDiscountMinor > 0 || item.bonusSpentPoints > 0) && <small className="block">Цена {money(item.unitPriceMinor, order.currency)} · скидка {money(item.couponDiscountMinor, order.currency)} · бонусами {item.bonusSpentPoints}</small>}
                  {item.refundStatus && <small className="block">{item.refundStatus === 'SUCCEEDED' ? 'Возврат подтверждён' : 'Возврат обрабатывается'}</small>}
                  {item.bonusEarnedPoints > 0 && <small className="block">Начислим {item.bonusEarnedPoints} бонусов после оплаты, доступны через 15 дней</small>}
                </span>
                <strong className="whitespace-nowrap">
                  {money(item.cashPaidMinor ?? item.unitPriceMinor, order.currency)}
                </strong>
              </div>
            ))}
          </div>
          <p className="m-0 text-xl font-semibold">
            Итого: {money(order.totalMinor, order.currency)}
          </p>
          <Alert>
            <AlertDescription>
              {order.status === 'DELIVERED' ? 'Тестовый профиль готов. Данные установки доступны по кнопке ниже.' : order.status === 'NEEDS_REVIEW' ? 'Выдача требует проверки. Сохраните страницу заказа.' : ['PAID', 'FULFILLING'].includes(order.status) ? 'Тестовая оплата подтверждена. Готовим тестовый профиль eSIM. Настоящие деньги не списаны.' : 'Тестовый заказ: настоящие деньги не списываются.'}
            </AlertDescription>
          </Alert>
          {order.items.map(item => item.esim && !item.refundedAt ? <Button key={item.id} asChild><Link href={`/esims/${item.esim.id}`}>Открыть eSIM · {item.planName}</Link></Button> : null)}
          <ReceiptActions
            id={id}
            status={order.status}
            canCancel={order.canCancel}
            enabled={paymentsAvailable()}
          />
        </CardContent>
      </Card>
      </div>
      <nav className="receipt-links" aria-label="После покупки"><Link href="/help/faq"><CircleHelp size={22}/>Вопросы и ответы<ArrowRight size={22}/></Link><Link href="/countries"><Smartphone size={22}/>Купить ещё eSIM<ArrowRight size={22}/></Link></nav>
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
      <SupportButton className="leto-button w-fit" orderId={id}>Вопрос по заказу</SupportButton>
      <BuyerRefundClaimsPanel orderId={id} />
    </main>
  );
}
