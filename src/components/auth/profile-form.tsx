"use client";
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CodeInput } from './code-input';
export function ProfileForm({ initialName, initialEmail, initialMarketing }: { initialName: string | null; initialEmail: string; initialMarketing: boolean }) {
  const router = useRouter();
  const [name, setName] = useState(initialName ?? ''), [email, setEmail] = useState(initialEmail), [marketing, setMarketing] = useState(initialMarketing);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [stage, setStage] = useState<'idle' | 'old' | 'new' | 'new-code'>('idle');
  const [challenge, setChallenge] = useState(''), [oldProof, setOldProof] = useState(''), [newEmail, setNewEmail] = useState('');
  async function requestCode(purpose: 'EMAIL_OLD' | 'EMAIL_NEW') {
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/auth/code/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose, email: purpose === 'EMAIL_OLD' ? email : newEmail, ...(purpose === 'EMAIL_NEW' ? { oldProof } : {}) }) });
      const data = await response.json();
      if (!response.ok) { setMessage(data.message); return false; }
      setChallenge(data.challengeId); setStage(purpose === 'EMAIL_OLD' ? 'old' : 'new-code'); return true;
    } catch { setMessage('Не удалось отправить код.'); return false; }
    finally { setBusy(false); }
  }
  async function verify(code: string) {
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/auth/code/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ challengeId: challenge, code, purpose: stage === 'old' ? 'EMAIL_OLD' : 'EMAIL_NEW' }) });
      const data = await response.json();
      if (!response.ok) { setMessage(data.message); return; }
      if (stage === 'old') { setOldProof(data.proof); setStage('new'); }
      else { setEmail(data.email); setStage('idle'); setMessage('Почта изменена. Остальные сеансы завершены.'); router.refresh(); }
    } catch { setMessage('Не удалось проверить код.'); }
    finally { setBusy(false); }
  }
  return <div className="space-y-6"><form className="space-y-4" onSubmit={async e => {
    e.preventDefault(); setBusy(true); setMessage('');
    try { const response = await fetch('/api/v1/profile', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, marketing }) }); const data = await response.json(); setMessage(response.ok ? 'Данные профиля сохранены.' : data.message); if (response.ok) router.refresh(); }
    catch { setMessage('Не удалось сохранить профиль.'); } finally { setBusy(false); }
  }}>
    <div className="space-y-2"><Label htmlFor="profile-name">Имя</Label><Input id="profile-name" maxLength={100} autoComplete="given-name" required value={name} onChange={e => setName(e.target.value)} /></div>
    <div className="space-y-2"><Label htmlFor="profile-email">Почта профиля</Label><Input id="profile-email" value={email} readOnly /></div>
    <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1" checked={marketing} onChange={e => setMarketing(e.target.checked)} />Получать новости и специальные предложения</label>
    <Button pending={busy} disabled={busy}>Сохранить профиль</Button>
  </form>
  {stage === 'idle' ? <Button pending={busy} type="button" variant="outline" disabled={busy} onClick={() => void requestCode('EMAIL_OLD')}>Изменить почту профиля</Button> : stage === 'new' ? <form className="space-y-3" onSubmit={e => { e.preventDefault(); void requestCode('EMAIL_NEW'); }}><Label htmlFor="new-email">Новая почта</Label><Input id="new-email" type="email" required value={newEmail} onChange={e => setNewEmail(e.target.value)} maxLength={254} /><Button pending={busy} disabled={busy}>Получить код на новый адрес</Button></form> : <CodeInput key={stage} email={stage === 'old' ? email : newEmail} busy={busy} onVerify={code => void verify(code)} onResend={() => requestCode(stage === 'old' ? 'EMAIL_OLD' : 'EMAIL_NEW')} onBack={() => { setStage(stage === 'old' ? 'idle' : 'new'); setMessage(''); }} />}
  {stage !== 'idle' && <p className="text-sm text-muted-foreground">Сначала подтвердите прежнюю почту, затем новую. Если доступа к прежней почте нет, обратитесь в поддержку.</p>}
  {message && <p role="status" className="text-sm leading-relaxed">{message}</p>}
  </div>;
}
