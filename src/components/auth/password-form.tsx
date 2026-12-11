"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
export function PasswordForm({
  hasPassword,
  recentEmailVerification,
}: {
  hasPassword: boolean;
  recentEmailVerification: boolean;
}) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [current, setCurrent] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(false);
    setMessage("");
    if (password !== confirmation) {
      setError(true);
      setMessage("Новые пароли не совпадают.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          password,
          currentPassword: current || undefined,
        }),
      });
      const data = await response.json();
      setError(!response.ok);
      setMessage(data.message);
      if (response.ok) {
        setPassword("");
        setConfirmation("");
        setCurrent("");
        router.refresh();
      }
    } catch {
      setError(true);
      setMessage("Не удалось связаться с сервером.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="flex max-w-md flex-col gap-5" onSubmit={submit}>
      <p className="m-0 text-sm leading-relaxed text-muted-foreground">
        {hasPassword
          ? "Пароль уже настроен. При его смене остальные сеансы будут завершены."
          : "Пароль необязателен. Добавьте его, если хотите входить без письма."}
      </p>
      {!recentEmailVerification && hasPassword && (
        <div className="space-y-2">
          <Label htmlFor="current-password">Текущий пароль</Label>
          <Input
            id="current-password"
            type="password"
            autoComplete="current-password"
            maxLength={128}
            required
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
        </div>
      )}
      {!recentEmailVerification && !hasPassword ? (
        <Alert>
          <AlertDescription>
            Для установки пароля сначала{" "}
            <Link href="/login" className="underline">
              войдите по новой ссылке из письма
            </Link>
            .
          </AlertDescription>
        </Alert>
      ) : (
        <>
          <div className="space-y-2">
            <Label htmlFor="new-password">Новый пароль</Label>
            <Input
              id="new-password"
              type="password"
              autoComplete="new-password"
              minLength={15}
              maxLength={128}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <p className="m-0 text-xs text-muted-foreground">
              От 15 до 128 символов. Можно использовать длинную фразу.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirm-password">Повторите пароль</Label>
            <Input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              minLength={15}
              maxLength={128}
              required
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
            />
          </div>
          <Button pending={busy} disabled={busy}>
            {busy
              ? "Сохраняем…"
              : hasPassword
                ? "Сменить пароль"
                : "Добавить пароль"}
          </Button>
        </>
      )}
      {message && (
        <Alert variant={error ? "destructive" : "default"}>
          <AlertDescription role="status">{message}</AlertDescription>
        </Alert>
      )}
    </form>
  );
}
