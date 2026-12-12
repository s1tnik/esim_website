"use client";
import { accountReturnTo } from "@/lib/account/navigation";
import { CodeLogin } from "./code-login";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Mail, LockKeyhole } from "lucide-react";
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
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Alert, AlertDescription } from "@/components/ui/alert";

export function LoginForm({ defaultEmail = "", next }: { defaultEmail?: string; next?: string }) {
  const router = useRouter();
  const [email, setEmail] = useState(defaultEmail);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  async function submit(event: React.FormEvent, method: "link" | "password") {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    setError(false);
    try {
      const response = await fetch(
        method === "link" ? "/api/auth/request" : "/api/auth/password/login",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            method === "link" ? { email } : { email, password },
          ),
        },
      );
      const data = await response.json();
      if (!response.ok) {
        setError(true);
        setMessage(data.message ?? "Не удалось войти. Попробуйте позже.");
        return;
      }
      if (method === "link") sessionStorage.setItem("leto-login-next",accountReturnTo(next));
      if (method === "password") {
        router.replace(accountReturnTo(next));
        router.refresh();
      } else
        setMessage(
          "Письмо отправлено. Откройте ссылку и подтвердите вход. Она действует 10 минут.",
        );
    } catch {
      setError(true);
      setMessage("Не удалось связаться с сервером. Попробуйте ещё раз.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <div className="mb-2 flex size-12 items-center justify-center rounded-xl bg-secondary">
          <Mail className="size-6 text-foreground" />
        </div>
        <CardTitle className="text-2xl">Войти в LETO eSIM</CardTitle>
        <CardDescription className="leading-relaxed">
          Ваши eSIM, заказы и настройки — в одном месте.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Tabs
          defaultValue="code"
          onValueChange={() => {
            setMessage("");
            setPassword("");
          }}
        >
          <TabsList className="mb-5 grid w-full grid-cols-3">
            <TabsTrigger value="code">По коду</TabsTrigger>
            <TabsTrigger value="link">По ссылке</TabsTrigger>
            <TabsTrigger value="password">С паролем</TabsTrigger>
          </TabsList>
          <TabsContent value="code"><CodeLogin defaultEmail={defaultEmail} next={next} /></TabsContent>
          <TabsContent value="link">
            <form className="space-y-5" onSubmit={(e) => submit(e, "link")}>
              <div className="space-y-2">
                <Label htmlFor="link-email">Электронная почта</Label>
                <Input
                  id="link-email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  required
                  maxLength={254}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-11"
                />
              </div>
              <Button pending={busy} className="h-11 w-full" disabled={busy}>
                <Mail />
                Получить ссылку
              </Button>
              <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                Если аккаунта ещё нет, создадим его после подтверждения почты.
                Пароль можно добавить позже.
              </p>
            </form>
          </TabsContent>
          <TabsContent value="password">
            <form className="space-y-5" onSubmit={(e) => submit(e, "password")}>
              <div className="space-y-2">
                <Label htmlFor="password-email">Электронная почта</Label>
                <Input
                  id="password-email"
                  type="email"
                  autoComplete="username"
                  required
                  maxLength={254}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-11"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="login-password">Пароль</Label>
                <Input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  maxLength={128}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-11"
                />
              </div>
              <Button pending={busy} className="h-11 w-full" disabled={busy}>
                <LockKeyhole />
                Войти <ArrowRight />
              </Button>
              <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                Забыли пароль? Перейдите во вкладку «По ссылке». После
                подтверждения почты сможете задать новый.
              </p>
            </form>
          </TabsContent>
        </Tabs>
        {message && (
          <Alert className="mt-5" variant={error ? "destructive" : "default"}>
            <AlertDescription role="status">{message}</AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}
