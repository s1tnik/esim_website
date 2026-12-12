"use client";
import { useEffect, useState, type ReactNode } from 'react';
import {FaqLink} from './faq-link';
import { Smartphone } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';

export function CompatibilityButton({ children = 'Проверить совместимость', className = 'leto-button', modal=false }: { children?: ReactNode; className?: string; modal?:boolean }) {
  if(!modal)return <FaqLink questionId="compatibility" className={className}>{children}</FaqLink>;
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
      <FaqLink questionId="compatibility" fullPage className="leto-button pale" onNavigate={()=>setOpen(false)}>Открыть полный ответ</FaqLink>
    </DialogContent>
  </Dialog>;
}
