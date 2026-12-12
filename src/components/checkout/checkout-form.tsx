"use client";
import { CodeInput } from "@/components/auth/code-input";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import Link from "next/link";
import {createPortal} from "react-dom";
import {CreditCard,Mail} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
export function CheckoutForm({
  planId,
  priceId,
  email,
  enabled, priceMinor = 0, account, onTotalChange, onPendingChange, emailContainerId,
}: {
  planId: string;
  priceId: string;
  email?: string;
  enabled: boolean;
  emailContainerId?:string;
  priceMinor?:number;
  account?:{availablePoints:number;cashbackPercent:number;spendingPercent:number};
  onTotalChange?:(minor:number)=>void;
  onPendingChange?:(pending:boolean)=>void;
}) {
  const router = useRouter();
  const formId=useId();
  const [emailContainer,setEmailContainer]=useState<HTMLElement|null>(null);
  useEffect(()=>{setEmailContainer(emailContainerId?document.getElementById(emailContainerId):null);},[emailContainerId]);
  const emailInput=useRef<HTMLInputElement>(null);
  const [emailError,setEmailError]=useState(''),[paymentMethod,setPaymentMethod]=useState<'card'|'sbp'>('sbp'),[marketing,setMarketing]=useState(false);
  const [value, setValue] = useState(email ?? "");
  const [compatible, setCompatible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [challenge, setChallenge] = useState('');
  const [codeOpen, setCodeOpen] = useState(false);
  const [verifiedEmail, setVerifiedEmail] = useState('');
  const [coupon, setCoupon] = useState(''), [points, setPoints] = useState('0');
  const [quote, setQuote] = useState<{ cashMinor: number; grossMinor: number; couponMinor: number; spentPoints: number; earnedPoints: number } | null>(null);
  const [appliedCode,setAppliedCode]=useState(''),[quotePending,setQuotePending]=useState(false);
  const quoteSequence=useRef(0),lastQuoted=useRef(''),currentContext=useRef('');
  const quoteContext=JSON.stringify([planId,priceId,value.trim().toLowerCase(),coupon.trim().toUpperCase(),Number(points)]);currentContext.current=quoteContext;
  const [codeAction, setCodeAction] = useState<'order' | 'quote'>('order');
  useEffect(()=>{setQuote(null);},[planId,priceId]);
  useEffect(()=>{onPendingChange?.(busy||codeOpen);},[busy,codeOpen,onPendingChange]);
  useEffect(()=>{onTotalChange?.(quote?.cashMinor??priceMinor);},[quote,priceMinor,onTotalChange]);
  useEffect(()=>{
    if(!enabled||(!email&&verifiedEmail!==value.trim().toLowerCase())||(!Number(points)&&!appliedCode)||(coupon.trim().toUpperCase()!==appliedCode)||lastQuoted.current===quoteContext)return;
    const controller=new AbortController(),sequence=++quoteSequence.current;
    const timer=setTimeout(()=>{setQuotePending(true);void fetch('/api/v1/checkout/quote',{method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,body:JSON.stringify({planId,priceId,email:value.trim(),couponCode:appliedCode,bonusPoints:Number(points)})}).then(async response=>{const data=await response.json();if(sequence!==quoteSequence.current||currentContext.current!==quoteContext)return;if(!response.ok){setQuote(null);setMessage(data.message);return;}lastQuoted.current=quoteContext;setPoints(String(data.quote.spentPoints));setQuote(data.quote);}).catch(()=>{if(!controller.signal.aborted&&sequence===quoteSequence.current)setMessage('Не удалось пересчитать заказ. Повторите проверку перед оплатой.');}).finally(()=>{if(!controller.signal.aborted)setQuotePending(false);});},400);
    return()=>{clearTimeout(timer);controller.abort();setQuotePending(false);};
  },[enabled,email,verifiedEmail,quoteContext,appliedCode]);
  const maxPoints=Math.min(account?.availablePoints??0,Math.floor(((quote?quote.grossMinor-quote.couponMinor:priceMinor)/100)*(account?.spendingPercent??10)/100));
  function validEmail(){const normalized=value.trim();if(!/^[^@\s]+@[^@\s.]+(?:\.[^@\s.]+)+$/.test(normalized)){const error=normalized?'Проверьте адрес электронной почты':'Введите почту для отправки eSIM';setEmailError(error);if(codeOpen){setMessage(error);document.getElementById('confirm-order-email')?.focus();}else emailInput.current?.focus();return false;}setEmailError('');setValue(normalized);return true;}
  const hasPromotion = Boolean(coupon.trim() || Number(points));
  const amount = (minor: number) => (minor / 100).toLocaleString('ru-RU', { style: 'currency', currency: 'RUB' });
  async function applyPromotion() {
    const context=currentContext.current,sequence=++quoteSequence.current;
    const response = await fetch('/api/v1/checkout/quote', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ planId, priceId, email: value.trim(), couponCode: coupon.trim(), bonusPoints: Number(points) }) });
    const data = await response.json();
    if(sequence!==quoteSequence.current||context!==currentContext.current)return null;
    if (!response.ok) { setQuote(null); setMessage(data.message); return null; }
    lastQuoted.current=context;setAppliedCode(coupon.trim().toUpperCase());setPoints(String(data.quote.spentPoints));setQuote(data.quote); setMessage('Расчёт обновлён. Проверьте сумму перед оформлением.');return data.quote as NonNullable<typeof quote>;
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
      const previous=quote;const actual=await applyPromotion();if(!actual)return;
      if(codeAction==='quote')return;
      const previousCash=previous?.cashMinor??priceMinor,previousEarned=previous?.earnedPoints??Math.floor(priceMinor/100*(account?.cashbackPercent??5)/100);
      if(actual.cashMinor!==previousCash||actual.earnedPoints!==previousEarned||actual.spentPoints!==Number(points)){setMessage('Расчёт изменился после подтверждения почты. Проверьте итог и подтвердите оформление.');return;}
      await createOrder(actual);
    } catch { setMessage('Не удалось проверить код. Попробуйте ещё раз.'); }
    finally { setBusy(false); }
  }
  async function createOrder(confirmedQuote=quote) {
    setBusy(true); setMessage('');
    try {
      const storageKey = `esim-checkout:${planId}`;
      const normalized = value.trim().toLowerCase();
      const fingerprint = JSON.stringify([normalized, priceId, coupon.trim().toUpperCase(), Number(points), confirmedQuote?.cashMinor ?? priceMinor, paymentMethod, marketing]);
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
          compatible, paymentMethod, marketing,
          bonusPoints: Number(points), couponCode: coupon.trim(),
          ...((confirmedQuote||priceMinor) ? { expectedTotalMinor: confirmedQuote?.cashMinor??priceMinor } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (['PRICE_CHANGED', 'PROMOTION_INVALID'].includes(data.code)) setQuote(null);
        if(data.code==='PRICE_CHANGED')router.refresh();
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
    event.preventDefault();if(!validEmail())return;if(!compatible){setMessage('Подтвердите совместимость телефона с eSIM.');return;}setBusy(true); setMessage('');
    try {
      const preparation = await fetch('/api/v1/checkout/session', { method: 'POST' });
      const info = await preparation.json();
      if (!preparation.ok) { setMessage(info.message); return; }
      const normalized = value.trim().toLowerCase();
      const next = hasPromotion && !quote ? 'quote' : 'order';
      if (!email && verifiedEmail !== normalized && info.verifiedEmail !== normalized) { setCodeAction(next); setCodeOpen(true); return; }
      const actual=await applyPromotion();if(!actual||next==='quote')return;
      const previousCash=quote?.cashMinor??priceMinor,previousEarned=quote?.earnedPoints??Math.floor(priceMinor/100*(account?.cashbackPercent??5)/100);
      if(actual.cashMinor!==previousCash||actual.earnedPoints!==previousEarned||actual.spentPoints!==Number(points)){setMessage('Расчёт изменился. Проверьте итог и подтвердите оформление.');return;}
      await createOrder(actual);
    } catch { setMessage('Не удалось начать оформление. Повторите попытку.'); }
    finally { setBusy(false); }
  }
  const emailField=(<>
      <div className="checkout-email space-y-2">
        <Label htmlFor="buyer-email">Email для заказа</Label>
        <div className="checkout-email-input"><Mail size={21} aria-hidden="true"/><Input
          ref={emailInput}
          id="buyer-email"
          form={formId}
          aria-invalid={Boolean(emailError)}
          aria-describedby={emailError?'buyer-email-error':undefined}
          placeholder="Введите ваш email"
          type="email"
          autoComplete="email"
          required
          maxLength={254}
          value={value}
          onChange={(e) => { setValue(e.target.value); setEmailError(''); setQuote(null); setChallenge(''); setVerifiedEmail(''); }}
          readOnly={Boolean(email) || busy || codeOpen}
          className="h-11"
        /></div>
        {emailError&&<p id="buyer-email-error" className="text-sm text-destructive">{emailError}</p>}
        <p className="m-0 text-xs leading-relaxed text-muted-foreground">
          {email?'Адрес подтверждён в вашем профиле.':'Подтвердите почту кодом перед оплатой. Регистрация для покупки не нужна.'}
        </p>
      </div>
  </>);
  return (
    <><form id={formId} noValidate onSubmit={submit} className="checkout-form flex flex-col gap-5">
      {emailContainer?createPortal(emailField,emailContainer):!emailContainerId?emailField:null}
      <fieldset disabled={busy||codeOpen} className="checkout-methods space-y-3"><legend className="mb-2 text-sm font-medium">Способ оплаты</legend><div className="flex flex-wrap gap-3">{(['sbp','card'] as const).map(method=><label key={method} className={`checkout-method ${paymentMethod===method?'is-selected':''} flex items-center gap-2 rounded-xl border p-3 text-sm`}><input type="radio" name="payment-method" value={method} checked={paymentMethod===method} onChange={()=>setPaymentMethod(method)}/>{method==='sbp'?<img src="/images/leto/sbp.webp" alt="" width={30} height={24}/>:<CreditCard size={22} aria-hidden="true"/>}{method==='sbp'?'СБП':'Банковская карта'}</label>)}</div></fieldset>
      <div className="checkout-coupon space-y-2" aria-describedby={!enabled?'checkout-coupon-disabled':undefined}><Label htmlFor="checkout-coupon">Промокод</Label><Input id="checkout-coupon" value={coupon} maxLength={64} disabled={busy || codeOpen} onChange={event => { setCoupon(event.target.value); setQuote(null); }} placeholder="Промокод" /><div className="flex gap-2"><Button variant="outline" type="button" disabled={busy||codeOpen||!coupon.trim()||!enabled} onClick={()=>{if(!validEmail())return;setBusy(true);setMessage('');void fetch('/api/v1/checkout/session',{method:'POST'}).then(async response=>{const data=await response.json();if(!response.ok)throw Error(data.message);if(!email&&verifiedEmail!==value.trim().toLowerCase()&&data.verifiedEmail!==value.trim().toLowerCase()){setCodeAction('quote');setCodeOpen(true);}else await applyPromotion();}).catch(error=>setMessage(error.message)).finally(()=>setBusy(false));}}>Применить</Button>{coupon&&<Button variant="ghost" type="button" disabled={busy||codeOpen} onClick={()=>{setCoupon('');setAppliedCode('');setQuote(null);}}>Убрать</Button>}</div></div>
      {!enabled&&<p id="checkout-coupon-disabled" className="checkout-coupon-disabled">Промокоды станут доступны после подключения оплаты.</p>}
      {email && <div className="space-y-2"><Label htmlFor="checkout-bonus">Списать бонусы</Label><Input id="checkout-bonus" type="number" min="0" max={account?maxPoints:20000000} step="1" value={points} required disabled={busy || codeOpen} onChange={event => { setPoints(event.target.value); setQuote(null); }} /><p className="text-xs text-muted-foreground">{account?`Можно списать до ${maxPoints} бонусов. Доступно: ${account.availablePoints}.`:'1 бонус = 1 ₽. Доступную сумму и лимит проверим при расчёте.'}</p></div>}
      {quote && <div className="checkout-quote space-y-2 rounded-xl bg-muted p-4" aria-label="Расчёт заказа"><p>Цена: {amount(quote.grossMinor)}</p><p>Промокод: −{amount(quote.couponMinor)}</p><p>Бонусами: {quote.spentPoints}</p><p className="font-semibold">К оплате: {amount(quote.cashMinor)}</p><p className="text-sm">После оплаты начислим: {quote.earnedPoints} бонусов. Доступны через 15 дней.</p></div>}
      {!quote&&priceMinor>0&&<div className="checkout-total space-y-2 rounded-xl bg-muted p-4" aria-label="Предварительный расчёт"><p className="checkout-total-line"><span>Итого</span><strong>{amount(priceMinor)}</strong></p><p className="text-sm">Начислим {Math.floor(priceMinor/100*(account?.cashbackPercent??5)/100)} бонусов через 15 дней.</p></div>}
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
      <Button pending={busy} size="lg" className="w-full" disabled={!enabled || busy || quotePending}>
        {busy ? "Проверяем…" : hasPromotion && !quote ? "Рассчитать скидку" : enabled ? "Купить" : "Оплата пока недоступна"}
      </Button>
      <label className="flex items-start gap-3 text-sm"><input className="mt-1" type="checkbox" checked={marketing} disabled={busy||codeOpen} onChange={event=>setMarketing(event.target.checked)}/>Соглашаюсь получать новости и специальные предложения</label>
      <p className="text-xs leading-relaxed text-muted-foreground">Нажимая кнопку оформления, принимаю <Link href="/info/offer" className="underline">Договор-оферту</Link> и <Link href="/info/privacy" className="underline">Политику конфиденциальности</Link>.</p>
      {quotePending&&<p role="status" className="text-sm">Пересчитываем заказ…</p>}
      {message && !codeOpen && !quotePending && (
        <Alert>
          <AlertDescription role="status">{message}</AlertDescription>
        </Alert>
      )}
    </form><Dialog open={codeOpen} onOpenChange={setCodeOpen}><DialogContent className="checkout-email-dialog"><DialogTitle>Подтвердите почту</DialogTitle><DialogDescription>На эту почту отправим код, а после оплаты — вашу eSIM.</DialogDescription>{!challenge?<form noValidate className="space-y-4" onSubmit={event=>{event.preventDefault();if(validEmail())void sendCode();}}><Label htmlFor="confirm-order-email">Электронная почта</Label><Input id="confirm-order-email" type="email" value={value} onChange={event=>{setValue(event.target.value);setQuote(null);setVerifiedEmail('');setEmailError('');setMessage('');}} disabled={busy}/><Button pending={busy} disabled={busy}>Получить код</Button></form>:<CodeInput key={challenge} email={value.trim()} busy={busy} onVerify={code => void verifyCode(code)} onResend={sendCode} onBack={() => { setChallenge(''); setVerifiedEmail(''); }} />}{message && <p role="status" className="text-sm text-destructive">{message}</p>}</DialogContent></Dialog></>
  );
}
