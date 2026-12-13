import {trafficLabel} from "@/lib/fulfillment/presentation";
import {AccountTabs} from "@/components/account-tabs";
import {accountSection,accountHref} from "@/lib/account/navigation";
import { loyaltyAccount } from "@/lib/loyalty/account";
import { LoyaltyPanel } from "@/components/loyalty-panel";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Smartphone, ShoppingBag, Settings, ArrowUpRight } from "lucide-react";
import { getDb } from "@/lib/db/client";
import { SESSION_COOKIE } from "@/lib/auth/http";
import { sessionInfo } from "@/lib/auth/service";
import { ownedEsims } from "@/lib/fulfillment/access";
import { ownedOrders } from "@/lib/account/orders";
import { dateLabel, money, orderChannels, orderStatuses } from "@/lib/account/status";
import { LogoutButton } from "@/components/auth/logout-button";
import { ProfileForm } from "@/components/auth/profile-form";
import { PasswordForm } from "@/components/auth/password-form";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TableBody,
  TableCell,
} from "@/components/ui/table";

export default async function Account({searchParams}:{searchParams:Promise<{tab?:string}>}) {
  const params=await searchParams, section=accountSection(params.tab);
  const db = getDb();
  const session = await sessionInfo(
    db,
    (await cookies()).get(SESSION_COOKIE)?.value,
  );
  if (!session) redirect(params.tab?`/login?next=${encodeURIComponent(accountHref(section))}`:"/login");
  const [orders, credentials, esims, loyalty] = await Promise.all([
    ownedOrders(db, session.user.id),
    db.user.findUniqueOrThrow({
      where: { id: session.user.id },
      select: { passwordHash: true, name: true, marketingSubscribed: true },
    }),
    ownedEsims(db, session.user.id),
    loyaltyAccount(db, session.user.id),
  ]);
  return (
    <main className="shell min-h-[70vh] py-10 md:py-14">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-5">
        <div>
          <span className="eyebrow">ЛИЧНЫЙ КАБИНЕТ</span>
          <h1 className="my-3 text-3xl tracking-tight md:text-4xl">
            Ваши путешествия, ваша связь.
          </h1>
          <p className="m-0 break-all text-sm text-muted-foreground">
            {session.user.email}
          </p>
        </div>
        <div className="flex flex-wrap gap-3"><Button asChild variant="outline"><Link href="/account/support">Мои обращения</Link></Button><LogoutButton /></div>
      </div>
      <AccountTabs section={section}>
        <TabsList className="h-auto max-w-full flex-wrap">
          <TabsTrigger value="esims">
            <Smartphone />
            Мои eSIM
          </TabsTrigger>
          <TabsTrigger value="orders">
            <ShoppingBag />
            Заказы
          </TabsTrigger>
          <TabsTrigger value="loyalty">Бонусы</TabsTrigger>
          <TabsTrigger value="settings">
            <Settings />
            Настройки
          </TabsTrigger>
        </TabsList>
        <TabsContent value="esims">
          <Card>
            <CardHeader>
              <CardTitle className="text-xl">Мои eSIM</CardTitle>
              <CardDescription>
                Ваши подключения для будущих путешествий.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {esims.length > 0 ? <div className="space-y-8">{[false,true].map(completed=>{const group=esims.filter(esim=>esim.state.completed===completed);return group.length>0&&<section key={String(completed)} aria-label={completed?'Завершённые eSIM':'Мои подключения'}><h2 className="mb-4 text-xl font-semibold">{completed?'Завершённые eSIM':'Мои подключения'}</h2><div className="grid gap-4 md:grid-cols-2">{group.map(esim=><article key={esim.id} className="space-y-3 rounded-xl border p-5"><Badge variant="secondary">{esim.state.label}</Badge><h3 className="text-lg font-semibold">{esim.name}</h3><p className="text-sm">{esim.country} · {esim.days} дней</p>{esim.activatedAt&&!esim.traffic.daily&&!esim.traffic.unlimited&&<p>Осталось: {trafficLabel(esim.traffic.remainingMb)}</p>}{esim.expiresAt&&<p className="text-sm">Действует до: {dateLabel(esim.expiresAt)}</p>}{esim.usageUpdatedAt&&<p className="text-xs text-muted-foreground">Обновлено: {dateLabel(esim.usageUpdatedAt)}</p>}<Button asChild variant={completed?'outline':'default'}><Link href={esim.canOpen?`/esims/${esim.id}`:`/account/orders/${esim.orderId}`}>{esim.canOpen?(completed?'Открыть eSIM':esim.activatedAt?'Посмотреть остаток':'Установить eSIM'):'Открыть заказ'}</Link></Button></article>)}</div></section>})}</div> : <div className="flex flex-col items-center rounded-xl bg-muted/40 px-5 py-12 text-center">
                <Smartphone className="mb-4 size-10 text-foreground" />
                <h2 className="m-0 text-xl tracking-tight">
                  {orders.length
                    ? "Ваши покупки — в разделе заказов"
                    : "Пока нет подключений"}
                </h2>
                <p className="mb-6 max-w-md text-sm leading-relaxed text-muted-foreground">
                  {orders.length
                    ? "Профиль появится после обработки оплаченного заказа. При задержке сохраните страницу заказа."
                    : "Выберите направление для следующей поездки. После запуска оплаты купленные eSIM появятся здесь."}
                </p>
                <Button asChild>
                  <Link href="/#catalog">
                    Выбрать направление <ArrowUpRight />
                  </Link>
                </Button>
              </div>}
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="orders">
          <Card>
            <CardHeader>
              <CardTitle className="text-xl">История покупок</CardTitle>
              <CardDescription>
                Последние 50 заказов вашего аккаунта.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {orders.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Заказ</TableHead>
                      <TableHead>Дата</TableHead>
                      <TableHead>Место покупки</TableHead>
                      <TableHead>Статус</TableHead>
                      <TableHead className="text-right">Сумма</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {orders.map((order) => (
                      <TableRow key={order.id}>
                        <TableCell>
                          <Link
                            href={`/account/orders/${order.id}`}
                            className="font-medium text-foreground underline-offset-4 hover:underline"
                          >
                            № {order.number}
                          </Link>
                          {order.items.length > 0 && <p className="mb-0 mt-1 text-sm text-muted-foreground">
                            {order.items.map((item) => item.planName).join(", ")}
                          </p>}
                        </TableCell>
                        <TableCell>{dateLabel(order.purchaseDate)}</TableCell>
                        <TableCell>{orderChannels[order.channel]}</TableCell>
                        <TableCell>
                          <Badge variant="secondary">
                            {orderStatuses[order.status]}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {money(order.totalMinor, order.currency)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="py-6 text-sm text-muted-foreground">
                  У вас пока нет заказов. Новые покупки появятся здесь.
                </p>
              )}
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="loyalty"><LoyaltyPanel data={loyalty} /></TabsContent>
        <TabsContent value="settings">
          <Card className="mb-6"><CardHeader><CardTitle>Данные профиля</CardTitle></CardHeader><CardContent><ProfileForm initialName={credentials.name} initialEmail={session.user.email} initialMarketing={credentials.marketingSubscribed} /></CardContent></Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-xl">Вход и безопасность</CardTitle>
              <CardDescription>
                Почта подтверждена: {session.user.email}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <PasswordForm
                hasPassword={Boolean(credentials.passwordHash)}
                recentEmailVerification={Boolean(
                  session.emailVerifiedAt &&
                  session.emailVerifiedAt.getTime() > Date.now() - 15 * 60_000,
                )}
              />
            </CardContent>
          </Card>
        </TabsContent>
      </AccountTabs>
    </main>
  );
}
