"use client";
import { accountReturnTo } from "@/lib/account/navigation";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, LoaderCircle, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";

export function ConfirmForm() {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [preview, setPreview] = useState<{
    email: string;
    isNewAccount: boolean;
  } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(''), [marketing, setMarketing] = useState(false);
  useEffect(() => {
    const fromHash = new URLSearchParams(window.location.hash.slice(1)).get(
      "token",
    );
    const value = fromHash || sessionStorage.getItem("esim-login-token") || "";
    if (fromHash) {
      sessionStorage.setItem("esim-login-token", fromHash);
      history.replaceState(null, "", window.location.pathname);
    }
    setToken(value);
    if (!/^[a-f0-9]{64}$/.test(value)) {
      setError("В ссылке нет данных для входа. Запросите новое письмо.");
      return;
    }
    let active = true;
    fetch("/api/auth/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: value }),
    })
      .then(async (response) => {
        const data = await response.json();
        if (!active) return;
        if (!response.ok) {
          setError(data.message ?? "Не удалось проверить ссылку.");
          return;
        }
        setPreview(data);
      })
      .catch(() => {
        if (active)
          setError("Не удалось связаться с сервером. Обновите страницу.");
      });
    return () => {
      active = false;
    };
  }, []);
  async function confirm(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, ...(preview?.isNewAccount ? { name, marketing } : {}) }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.message ?? "Не удалось войти.");
        return;
      }
      sessionStorage.removeItem("esim-login-token");
      const next=accountReturnTo(sessionStorage.getItem("leto-login-next")??undefined);
      sessionStorage.removeItem("leto-login-next");
      router.replace(next);
      router.refresh();
    } catch {
      setError("Не удалось связаться с сервером. Попробуйте ещё раз.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <div className="mb-2 flex size-12 items-center justify-center rounded-xl bg-secondary">
          <MailCheck className="size-6 text-foreground" />
        </div>
        <CardTitle className="text-2xl">
          {preview
            ? preview.isNewAccount
              ? "Создать аккаунт"
              : "Подтвердить вход"
            : "Проверяем ссылку"}
        </CardTitle>
        <CardDescription className="leading-relaxed">
          {preview
            ? "Проверьте почту ниже и подтвердите, что хотите продолжить с этим аккаунтом."
            : "Это займёт несколько секунд."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {preview && (
          <form className="space-y-5" onSubmit={confirm}>
            <div className="space-y-2">
              <Label htmlFor="confirmed-email">Ваша почта</Label>
              <Input
                id="confirmed-email"
                value={preview.email}
                readOnly
                className="h-11 bg-muted/40"
              />
            </div>
            {preview.isNewAccount && <><div className="space-y-2"><Label htmlFor="link-name">Ваше имя (необязательно)</Label><Input id="link-name" autoComplete="given-name" maxLength={100} value={name} onChange={e => setName(e.target.value)} /></div><label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={marketing} onChange={e => setMarketing(e.target.checked)} />Соглашаюсь получать новости и специальные предложения</label><p className="text-xs text-muted-foreground">Нажимая «Создать аккаунт», принимаю <Link href="/info/offer" className="underline">Договор-оферту</Link> и <Link href="/info/privacy" className="underline">Политику конфиденциальности</Link>.</p></>}
            <p className="m-0 text-xs leading-relaxed text-muted-foreground">
              {preview.isNewAccount
                ? "Пароль не обязателен. Вы сможете добавить его в настройках после регистрации."
                : "Если это не ваша почта, не продолжайте — запросите ссылку для своего адреса."}
            </p>
            <Button pending={busy} className="h-11 w-full" disabled={busy}>
              <Check />
              {preview.isNewAccount ? "Создать аккаунт" : "Войти"}
            </Button>
          </form>
        )}
        {!preview && !error && (
          <LoaderCircle className="mx-auto my-5 animate-spin text-foreground" />
        )}
        {error && (
          <Alert variant="destructive" className="mt-4">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <Button variant="link" asChild className="mt-4 h-auto px-0">
          <Link href="/login">Использовать другую почту</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
