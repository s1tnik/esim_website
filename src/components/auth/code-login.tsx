"use client";
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { accountReturnTo } from '@/lib/account/navigation';
import { CodeInput } from './code-input';
export function CodeLogin({ defaultEmail = '', next }: { defaultEmail?: string; next?: string }) {
  const router = useRouter();
  const [email, setEmail] = useState(defaultEmail), [challenge, setChallenge] = useState(''), [proof, setProof] = useState('');
  const [name, setName] = useState(''), [marketing, setMarketing] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  async function send() {
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/auth/code/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, purpose: 'LOGIN' }) });
      const data = await response.json();
      if (!response.ok) { setMessage(data.message); return false; }
      setChallenge(data.challengeId); return true;
    } catch { setMessage('Не удалось отправить код. Попробуйте позже.'); return false; }
    finally { setBusy(false); }
  }
  async function verify(code: string) {
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/auth/code/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ challengeId: challenge, code, purpose: 'LOGIN' }) });
      const data = await response.json();
      if (!response.ok) { setMessage(data.message); return; }
      if (data.requiresRegistration || data.requiresName) { setProof(data.proof); setEmail(data.email); }
      else { router.replace(accountReturnTo(next)); router.refresh(); }
    } catch { setMessage('Не удалось проверить код. Попробуйте ещё раз.'); }
    finally { setBusy(false); }
  }
  async function register() {
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/auth/code/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ proof, name, marketing }) });
      const data = await response.json();
      if (!response.ok) { setMessage(data.message); return; }
      router.replace(accountReturnTo(next)); router.refresh();
    } catch { setMessage('Не удалось завершить регистрацию.'); }
    finally { setBusy(false); }
  }
  return <div>{proof ? <form className="space-y-4" onSubmit={e => { e.preventDefault(); void register(); }}>
    <p className="text-sm text-muted-foreground">Почта подтверждена: <strong className="break-all">{email}</strong></p>
    <div className="space-y-2"><Label htmlFor="registration-name">Ваше имя (необязательно)</Label><Input id="registration-name" autoComplete="given-name" maxLength={100} value={name} onChange={e => setName(e.target.value)} /></div>
    <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={marketing} onChange={e => setMarketing(e.target.checked)} className="mt-1" />Соглашаюсь получать новости и специальные предложения</label>
    <Button pending={busy} disabled={busy} className="w-full">Создать аккаунт</Button>
    <p className="text-xs leading-relaxed text-muted-foreground">Нажимая «Создать аккаунт», принимаю <Link href="/info/offer" className="underline">Договор-оферту</Link> и <Link href="/info/privacy" className="underline">Политику конфиденциальности</Link>.</p>
  </form> : challenge ? <CodeInput email={email} busy={busy} onVerify={code => void verify(code)} onResend={send} onBack={() => { setChallenge(''); setMessage(''); }} /> : <form className="space-y-4" onSubmit={e => { e.preventDefault(); void send(); }}>
    <div className="space-y-2"><Label htmlFor="code-email">Электронная почта</Label><Input id="code-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={e => setEmail(e.target.value)} className="h-11" /></div>
    <Button pending={busy} className="w-full" disabled={busy}>Получить код</Button>
    <p className="text-sm leading-relaxed text-muted-foreground">Если аккаунта ещё нет, после подтверждения почты создадим его; имя можно не указывать. Пароль необязателен.</p>
  </form>}{message && <Alert variant="destructive" className="mt-4"><AlertDescription role="status">{message}</AlertDescription></Alert>}</div>;
}
