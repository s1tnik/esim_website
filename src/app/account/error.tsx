"use client";
import { Button } from "@/components/ui/button";
export default function AccountError({ reset }: { reset: () => void }) {
  return (
    <main className="shell min-h-[60vh] py-14">
      <h1 className="text-3xl tracking-tight">Не удалось загрузить кабинет</h1>
      <p className="text-muted-foreground">
        Проверьте подключение и попробуйте ещё раз.
      </p>
      <Button onClick={reset}>Повторить</Button>
    </main>
  );
}
