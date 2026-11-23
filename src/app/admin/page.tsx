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
  if (user.role !== "ADMIN") notFound();
  return (
    <main className="shell min-h-[70vh] py-12">
      <h1 className="text-3xl tracking-tight">Администрирование</h1>
      <Card>
        <CardHeader>
          <CardTitle>Доступ подтверждён</CardTitle>
          <CardDescription>
            Управление заказами, тарифами и интеграциями будет добавлено на
            следующем этапе.
          </CardDescription>
        </CardHeader>
      </Card>
    </main>
  );
}
