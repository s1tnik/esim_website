"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Headphones, MessageCircle } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
export function SupportButton({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      className={className}
      type="button"
      onClick={() => window.dispatchEvent(new Event("leto-support"))}
    >
      {children}
    </button>
  );
}
export function SupportDialog() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener("leto-support", show);
    return () => window.removeEventListener("leto-support", show);
  }, []);
  return (
    <>
      <button
        className="support-fab"
        type="button"
        aria-label="Открыть поддержку"
        onClick={() => setOpen(true)}
      >
        <Headphones size={24} />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <Headphones className="text-foreground" size={32} />
          <DialogTitle>Поддержка LETO eSIM</DialogTitle>
          <DialogDescription>
            Канал связи с оператором ещё не подключён. Пока можно посмотреть
            инструкции или найти свой заказ в личном кабинете.
          </DialogDescription>
          <div className="flex flex-wrap gap-3">
            <Button asChild onClick={() => setOpen(false)}>
              <Link href="/help/faq">Вопросы и ответы</Link>
            </Button>
            <Button asChild variant="outline" onClick={() => setOpen(false)}>
              <Link href="/login">Найти заказ</Link>
            </Button>
          </div>
          <p className="m-0 text-sm text-muted-foreground">
            <MessageCircle size={16} className="mr-2 inline" />
            Сообщения сейчас не отправляются.
          </p>
        </DialogContent>
      </Dialog>
    </>
  );
}
