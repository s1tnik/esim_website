"use client";
import { CodeInput } from "@/components/auth/code-input";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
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
  const [challenge, setChallenge] = useState('');
  const [codeOpen, setCodeOpen] = useState(false);
  const [verifiedEmail, setVerifiedEmail] = useState('');
  const [coupon, setCoupon] = useState(''), [points, setPoints] = useState('0');
  const [quote, setQuote] = useState<{ cashMinor: number; grossMinor: number; couponMinor: number; spentPoints: number; earnedPoints: number } | null>(null);
  const [codeAction, setCodeAction] = useState<'order' | 'quote'>('order');
  const hasPromotion = Boolean(coupon.trim() || Number(points));
  const amount = (minor: number) => (minor / 100).toLocaleString('ru-RU', { style: 'currency', currency: 'RUB' });
  async function applyPromotion() {
    const response = await fetch('/api/v1/checkout/quote', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ planId, priceId, email: value.trim(), couponCode: coupon.trim(), bonusPoints: Number(points) }) });
    const data = await response.json();
    if (!response.ok) { setQuote(null); setMessage(data.message); return; }
    setQuote(data.quote); setMessage('Расчёт обновлён. Проверьте сумму перед оформлением.');
  }
  async function sendCode() {
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/auth/code/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: value.trim(), purpose: 'CHECKOUT' }) });
      const data = await response.json();
      if (!response.ok) { setMessage(data.message); return false; }
      setChallenge(data.challengeId); setCodeOpen(true); return true;
    } catch { setMessage('Не удалось отправить код. Попробуйте позже.'); return false; }
    finally { setBusy(false); }
  }
  async function verifyCode(code: string) {
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/auth/code/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ challengeId: challenge, code, purpose: 'CHECKOUT' }) });
      const data = await response.json();
      if (!response.ok) { setMessage(data.message); return; }
      setVerifiedEmail(data.email); setCodeOpen(false);
      if (codeAction === 'quote') await applyPromotion(); else await createOrder();
    } catch { setMessage('Не удалось проверить код. Попробуйте ещё раз.'); }
    finally { setBusy(false); }
  }
  async function createOrder() {
    setBusy(true); setMessage('');
    try {
      const storageKey = `esim-checkout:${planId}`;
      const normalized = value.trim().toLowerCase();
      const fingerprint = JSON.stringify([normalized, priceId, coupon.trim().toUpperCase(), Number(points), quote?.cashMinor ?? null]);
      let stored: { key: string; fingerprint: string } | null = null;
      try {
        stored = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
      } catch {
        /* replace malformed storage */
      }
      const key =
        stored?.fingerprint === fingerprint ? stored.key : crypto.randomUUID();
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({ key, fingerprint }),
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
          bonusPoints: Number(points), couponCode: coupon.trim(),
          ...(quote ? { expectedTotalMinor: quote.cashMinor } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (['PRICE_CHANGED', 'PROMOTION_INVALID'].includes(data.code)) setQuote(null);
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
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      const preparation = await fetch('/api/v1/checkout/session', { method: 'POST' });
      const info = await preparation.json();
      if (!preparation.ok) { setMessage(info.message); return; }
      const normalized = value.trim().toLowerCase();
      const next = hasPromotion && !quote ? 'quote' : 'order';
      if (!email && verifiedEmail !== normalized && info.verifiedEmail !== normalized) { setCodeAction(next); await sendCode(); return; }
      if (next === 'quote') await applyPromotion(); else await createOrder();
    } catch { setMessage('Не удалось начать оформление. Повторите попытку.'); }
    finally { setBusy(false); }
  }
  return (
    <><form onSubmit={submit} className="flex flex-col gap-5">
      <div className="space-y-2">
        <Label htmlFor="buyer-email">Email для заказа</Label>
        <Input
          id="buyer-email"
          type="email"
          autoComplete="email"
          required
          maxLength={254}
          value={value}
          onChange={(e) => { setValue(e.target.value); setQuote(null); }}
          readOnly={Boolean(email) || busy || codeOpen}
          className="h-11"
        />
        <p className="m-0 text-xs leading-relaxed text-muted-foreground">
          Подтвердите почту кодом перед оплатой. Регистрация для покупки не нужна.
        </p>
      </div>
      <div className="space-y-2"><Label htmlFor="checkout-coupon">Промокод</Label><Input id="checkout-coupon" value={coupon} maxLength={64} disabled={busy || codeOpen} onChange={event => { setCoupon(event.target.value); setQuote(null); }} placeholder="Если есть" /></div>
      {email && <div className="space-y-2"><Label htmlFor="checkout-bonus">Списать бонусы</Label><Input id="checkout-bonus" type="number" min="0" max="20000000" step="1" value={points} required disabled={busy || codeOpen} onChange={event => { setPoints(event.target.value); setQuote(null); }} /><p className="text-xs text-muted-foreground">1 бонус = 1 ₽. Доступную сумму и лимит проверим при расчёте.</p></div>}
      {quote && <div className="space-y-2 rounded-xl bg-muted p-4" aria-label="Расчёт заказа"><p>Цена: {amount(quote.grossMinor)}</p><p>Промокод: −{amount(quote.couponMinor)}</p><p>Бонусами: {quote.spentPoints}</p><p className="font-semibold">К оплате: {amount(quote.cashMinor)}</p><p className="text-sm">После оплаты начислим: {quote.earnedPoints} бонусов. Доступны через 15 дней.</p></div>}
      <label className="flex items-start gap-3 text-sm leading-relaxed">
        <input
          className="mt-1 size-4 shrink-0 accent-primary"
          type="checkbox"
          required
          checked={compatible}
          disabled={busy || codeOpen}
          onChange={(e) => setCompatible(e.target.checked)}
        />
        Я проверил, что мой телефон поддерживает eSIM и не заблокирован
        оператором.
      </label>
      <Alert>
        <AlertDescription>
          Это тестовое оформление. Реальные деньги не списываются. Тестовый
          профиль нельзя использовать для связи.
        </AlertDescription>
      </Alert>
      <Button pending={busy} size="lg" className="w-full" disabled={!enabled || busy}>
        {busy ? "Проверяем…" : hasPromotion && !quote ? "Рассчитать скидку" : "Оформить тестовый заказ"}
      </Button>
      {!enabled && (
        <p className="m-0 text-sm text-muted-foreground">
          Оплата временно недоступна.
        </p>
      )}
      {message && !codeOpen && (
        <Alert>
          <AlertDescription role="status">{message}</AlertDescription>
        </Alert>
      )}
    </form><Dialog open={codeOpen} onOpenChange={setCodeOpen}><DialogContent><DialogTitle>Подтвердите почту</DialogTitle><DialogDescription>На эту почту отправим код, а после оплаты — вашу eSIM.</DialogDescription><CodeInput key={challenge} email={value.trim()} busy={busy} onVerify={code => void verifyCode(code)} onResend={sendCode} onBack={() => { setCodeOpen(false); setVerifiedEmail(''); }} />{message && <p role="status" className="text-sm text-destructive">{message}</p>}</DialogContent></Dialog></>
  );
}
