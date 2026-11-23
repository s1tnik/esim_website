import Link from "next/link";
import { currentUser } from "@/lib/auth/http";
import { LoginForm } from "@/components/auth/login-form";
import { Button } from "@/components/ui/button";
export const metadata = {
  title: "Вход",
  robots: { index: false, follow: false },
};
export default async function Login() {
  const user = await currentUser();
  return (
    <main className="shell flex min-h-[70vh] flex-col items-center justify-center gap-6 py-12">
      <span className="eyebrow">ВАШ ЛИЧНЫЙ КАБИНЕТ</span>
      <LoginForm defaultEmail={user?.email} />
      {user && (
        <Button asChild variant="link">
          <Link href="/account">Вернуться в кабинет</Link>
        </Button>
      )}
    </main>
  );
}
