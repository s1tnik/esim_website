import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/auth/http";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
export const metadata = {
  title: "Управление",
  robots: { index: false, follow: false },
};
export default async function Admin() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role !== "ADMIN" && user.role !== "SUPPORT") notFound();
  if (user.role === "SUPPORT") redirect("/admin/support");
  return (
    <main className="shell min-h-[70vh] py-12">
      <h1 className="text-3xl tracking-tight">Администрирование</h1>
      <Link href="/admin/support" className="leto-button my-5">Очередь поддержки</Link>
      <Link href="/admin/orders" className="leto-button my-5">Очередь заказов</Link>
      <Link href="/admin/refund-claims" className="leto-button my-5">Заявки на возврат</Link>
      {user.role === "ADMIN" && <Link href="/admin/refunds" className="leto-button my-5">Возвраты покупателям</Link>}
      {user.role === "ADMIN" && <Link href="/admin/coupons" className="leto-button my-5">Промокоды</Link>}
      {user.role === "ADMIN" && <Link href="/admin/catalog" className="leto-button my-5">Прайс: импорт, публикация и версии</Link>}
      {user.role === "ADMIN" && <Link href="/admin/marketplaces" className="leto-button my-5">Маркетплейсы: привязки тарифов</Link>}
      {user.role === "ADMIN" && <Link href="/admin/finance" className="leto-button my-5">Финансы сайта</Link>}
      {user.role === "ADMIN" && <Link href="/admin/content" className="leto-button my-5">Редактор страниц сайта</Link>}
      {user.role === "ADMIN" && <Link href="/admin/supplier-ledger" className="leto-button my-5">Журнал поставщика</Link>}
      <Card>
        <CardHeader>
          <CardTitle>Доступ подтверждён</CardTitle>
          <CardDescription>
            Очередь заказов разделяет статусы оплаты, закупки, выдачи и писем. Сверка закупки не создаёт повторный заказ у поставщика.
          </CardDescription>
        </CardHeader>
      </Card>
    </main>
  );
}
