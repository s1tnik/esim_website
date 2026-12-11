"use client";
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Smartphone } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';

export function CompatibilityButton({ children = 'Проверить совместимость', className = 'leto-button' }: { children?: ReactNode; className?: string }) {
  return <button type="button" className={className} onClick={() => window.dispatchEvent(new Event('leto-compatibility'))}>{children}</button>;
}
export function CompatibilityDialog({ faq }: { faq: { question: string; answer: string } }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener('leto-compatibility', show);
    return () => window.removeEventListener('leto-compatibility', show);
  }, []);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogContent className="compatibility-dialog">
      <Smartphone size={30} />
      <DialogTitle>{faq.question}</DialogTitle>
      <DialogDescription className="whitespace-pre-line leading-relaxed">{faq.answer}</DialogDescription>
      <Link href="/help/compatibility" className="leto-button pale" onClick={() => setOpen(false)}>Подробная проверка устройства</Link>
    </DialogContent>
  </Dialog>;
}
