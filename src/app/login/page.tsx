import {accountReturnTo} from "@/lib/account/navigation";
import {redirect} from "next/navigation";
import Link from "next/link";
import { currentUser } from "@/lib/auth/http";
import { LoginForm } from "@/components/auth/login-form";
import { Button } from "@/components/ui/button";
export const metadata = {
  title: "Вход",
  robots: { index: false, follow: false },
};
export default async function Login({searchParams}:{searchParams:Promise<{next?:string}>}) {
  const next=accountReturnTo((await searchParams).next);
  const user = await currentUser();
  if(user) redirect(next);
  return (
    <main className="shell flex min-h-[70vh] flex-col items-center justify-center gap-6 py-12">
      <span className="eyebrow">ВАШ ЛИЧНЫЙ КАБИНЕТ</span>
      <LoginForm next={next} />
      {user && (
        <Button asChild variant="link">
          <Link href="/account">Вернуться в кабинет</Link>
        </Button>
      )}
    </main>
  );
}
