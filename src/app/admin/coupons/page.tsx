import { notFound, redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth/http';
import { getDb } from '@/lib/db/client';
import { CouponAdmin, CouponToggle } from '@/components/coupon-admin';
export const metadata = { title: 'Промокоды', robots: { index: false, follow: false } };
export default async function Coupons() {
  const user = await currentUser(); if (!user) redirect('/login'); if (user.role !== 'ADMIN') notFound();
  const db = getDb();
  const [plans, coupons, counts] = await Promise.all([
    db.plan.findMany({ select: { id: true, name: true, letoCode: true }, orderBy: { name: 'asc' }, take: 1000 }),
    db.coupon.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }),
    db.couponUse.groupBy({ by: ['couponId', 'status'], _count: true }),
  ]);
  return <main className="shell min-h-[70vh] space-y-6 py-10"><h1 className="text-3xl">Промокоды</h1><p className="text-sm text-muted-foreground">Зарезервированные применения удерживают лимит до оплаты или подтверждённой отмены. Новый код не меняет уже оформленные заказы.</p><CouponAdmin plans={plans} /><div className="grid gap-4 sm:grid-cols-2">{coupons.map(coupon => <article key={coupon.id} className="space-y-2 rounded-2xl border p-5"><h2 className="break-all text-lg font-semibold">{coupon.code}</h2><p>{coupon.type === 'PERCENT' ? `${coupon.value}%` : `${(coupon.value / 100).toLocaleString('ru-RU')} ₽`} · {coupon.enabled ? 'Включён' : 'Выключен'}</p><p className="text-sm">{coupon.firstPurchase ? 'Первая покупка' : 'Любая покупка'} · от {(coupon.minSubtotalMinor / 100).toLocaleString('ru-RU')} ₽ · лимит на покупателя: {coupon.perBuyerLimit}</p><p className="text-sm">Резерв: {counts.find(row => row.couponId === coupon.id && row.status === 'RESERVED')?._count ?? 0} · Использовано: {counts.find(row => row.couponId === coupon.id && row.status === 'CONSUMED')?._count ?? 0} · Общий лимит: {coupon.maxUses ?? 'без лимита'}</p><p className="text-sm">До: {coupon.endsAt.toLocaleString('ru-RU', { timeZone: 'UTC' })} UTC</p><CouponToggle id={coupon.id} enabled={coupon.enabled} /></article>)}</div></main>;
}
