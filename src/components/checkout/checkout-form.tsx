"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
export function CheckoutForm({
  planId,
  priceId,
  email,
  enabled,
}: {
  planId: string;
  priceId: string;
  email?: string;
  enabled: boolean;
}) {
  const router = useRouter();
  const [value, setValue] = useState(email ?? "");
  const [compatible, setCompatible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const preparation = await fetch("/api/v1/checkout/session", {
        method: "POST",
      });
      if (!preparation.ok) {
        setMessage((await preparation.json()).message);
        return;
      }
      const storageKey = `esim-checkout:${planId}`;
      const normalized = value.trim().toLowerCase();
      let stored: { key: string; email: string } | null = null;
      try {
        stored = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
      } catch {
        /* replace malformed storage */
      }
      const key =
        stored?.email === normalized ? stored.key : crypto.randomUUID();
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({ key, email: normalized }),
      );
      const response = await fetch("/api/v1/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId,
          priceId,
          email: normalized,
          key,
          compatible,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setMessage(data.message ?? "Не удалось оформить заказ.");
        return;
      }
      sessionStorage.removeItem(storageKey);
      router.push(data.orderUrl);
    } catch {
      setMessage(
        "Не удалось связаться с сервером. Повторите попытку — заказ не продублируется.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <div className="space-y-2">
        <Label htmlFor="buyer-email">Email для заказа</Label>
        <Input
          id="buyer-email"
          type="email"
          autoComplete="email"
          required
          maxLength={254}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          readOnly={Boolean(email)}
          className="h-11"
        />
        <p className="m-0 text-xs leading-relaxed text-muted-foreground">
          Регистрация перед покупкой не нужна. После подтверждения этой почты
          заказ появится в личном кабинете.
        </p>
      </div>
      <label className="flex items-start gap-3 text-sm leading-relaxed">
        <input
          className="mt-1 size-4 shrink-0 accent-primary"
          type="checkbox"
          required
          checked={compatible}
          onChange={(e) => setCompatible(e.target.checked)}
        />
        Я проверил, что мой телефон поддерживает eSIM и не заблокирован
        оператором.
      </label>
      <Alert>
        <AlertDescription>
          Это тестовое оформление. Реальные деньги не списываются, профиль eSIM
          пока не выдаётся.
        </AlertDescription>
      </Alert>
      <Button size="lg" className="w-full" disabled={!enabled || busy}>
        {busy ? "Создаём заказ…" : "Оформить тестовый заказ"}
      </Button>
      {!enabled && (
        <p className="m-0 text-sm text-muted-foreground">
          Оплата временно недоступна.
        </p>
      )}
      {message && (
        <Alert variant="destructive">
          <AlertDescription role="status">{message}</AlertDescription>
        </Alert>
      )}
    </form>
  );
}
