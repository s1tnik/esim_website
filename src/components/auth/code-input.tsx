"use client";
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
export function CodeInput({ email, busy, onVerify, onResend, onBack }: { email: string; busy: boolean; onVerify: (code: string) => void; onResend: () => Promise<boolean>; onBack: () => void }) {
  const [code, setCode] = useState(''), [remaining, setRemaining] = useState(60);
  useEffect(() => { const timer = setInterval(() => setRemaining(n => Math.max(0, n - 1)), 1000); return () => clearInterval(timer); }, []);
  return <form className="space-y-4" onSubmit={e => { e.preventDefault(); onVerify(code); }}>
    <p className="text-sm leading-relaxed text-muted-foreground">Введите код из письма на <strong className="break-all">{email}</strong>. Код действует 10 минут.</p>
    <div className="space-y-2"><Label htmlFor="email-code">Код из письма</Label><Input id="email-code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} className="h-12 text-center text-xl tracking-widest" /></div>
    <Button pending={busy} className="w-full" disabled={busy || code.length !== 6}>{busy ? 'Проверяем…' : 'Подтвердить код'}</Button>
    <Button pending={busy} type="button" className="w-full" variant="outline" disabled={busy || remaining > 0} onClick={async () => { if (await onResend()) { setRemaining(60); setCode(''); } }}>{remaining > 0 ? `Отправить повторно через ${remaining} с` : 'Отправить код повторно'}</Button>
    <Button pending={busy} type="button" variant="link" onClick={onBack} disabled={busy}>Изменить почту</Button>
  </form>;
}
