import { notFound, redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth/http';
import { MarketplaceSimulation } from '@/components/marketplace-simulation';
import { MarketplaceAdmin } from '@/components/marketplace-admin';
export const metadata = { title: 'Маркетплейсы', robots: { index: false, follow: false } };
export default async function Marketplaces() {
  const user = await currentUser(); if (!user) redirect('/login'); if (user.role !== 'ADMIN') notFound();
  return <main className="shell min-h-[70vh] space-y-6 py-10"><h1 className="text-3xl">Маркетплейсы</h1><p>Свяжите артикул магазина с тарифом LETO. Привязка сохраняется как черновик: продажи, закупка eSIM и отправка кодов ещё не включены.</p><p className="text-sm text-muted-foreground">Для Яндекс Маркета укажите campaignId магазина. Для WB Цифровой требуется отдельный подтверждённый контракт API. Ключи доступа хранятся на сервере и здесь не вводятся.</p><MarketplaceAdmin /><MarketplaceSimulation /></main>;
}
