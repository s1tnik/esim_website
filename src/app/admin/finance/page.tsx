import { notFound, redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth/http';
import { financeFilters } from '@/lib/finance/filters';
import { FinanceAdmin } from '@/components/finance-admin';
export const metadata = { title: 'Финансовый отчёт', robots: { index: false, follow: false } };
export default async function Finance() {
  const user = await currentUser(); if (!user) redirect('/login'); if (user.role !== 'ADMIN') notFound();
  const initial = financeFilters({});
  return <main className="shell min-h-[70vh] space-y-6 py-10"><h1 className="text-3xl">Финансы сайта</h1><p>Поступления и подтверждённые возвраты по дате операции. Валюты и провайдеры показаны отдельно. Это движение денег по данным приложения; банковская выписка ещё не подключена.</p><FinanceAdmin initialFrom={initial.from} initialTo={initial.to} /></main>;
}
