"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
export function ReceiptActions({
  id,
  status,
  enabled,
}: {
  id: string;
  status: string;
  enabled: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  // Returning from the payment page never marks the order paid. Only a server reconciliation can.
  useEffect(() => {
    if (!enabled || status !== "PENDING_PAYMENT") return;
    let active = true,
      inFlight = false;
    async function check() {
      if (inFlight) return;
      inFlight = true;
      try {
        await fetch(`/api/v1/orders/${id}/reconcile`, { method: "POST" });
        if (active) router.refresh();
      } catch {
        /* manual check remains available */
      } finally {
        inFlight = false;
      }
    }
    void check();
    const interval = setInterval(check, 10_000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [enabled, status, id, router]);
  async function perform(action: "payment" | "reconcile") {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/v1/orders/${id}/${action}`, {
        method: "POST",
      });
      const data = await response.json();
      if (!response.ok) {
        setMessage(data.message ?? "Не удалось проверить оплату.");
        return;
      }
      if (action === "payment" && data.confirmationUrl) {
        window.location.assign(data.confirmationUrl);
        return;
      }
      setMessage(
        action === "reconcile"
          ? "Статус оплаты проверен."
          : "Платёж обработан.",
      );
      router.refresh();
    } catch {
      setMessage(
        "Не удалось связаться с сервером. Повторная проверка не создаст новый платёж.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col gap-4">
      {status === "PENDING_PAYMENT" && (
        <div className="flex flex-wrap gap-3">
          <Button
            disabled={busy || !enabled}
            onClick={() => perform("payment")}
          >
            {busy ? "Проверяем…" : "Перейти к тестовой оплате"}
          </Button>
          <Button
            variant="outline"
            disabled={busy || !enabled}
            onClick={() => perform("reconcile")}
          >
            Проверить оплату
          </Button>
        </div>
      )}
      {message && (
        <Alert>
          <AlertDescription role="status">{message}</AlertDescription>
        </Alert>
      )}
      {!enabled && status === "PENDING_PAYMENT" && (
        <p className="text-sm text-muted-foreground">
          Оплата временно недоступна. Заказ сохранён.
        </p>
      )}
    </div>
  );
}
