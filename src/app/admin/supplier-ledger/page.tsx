import { notFound, redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth/http';
import { SupplierLedgerAdmin } from '@/components/supplier-ledger-admin';
export const metadata = { title: 'Журнал поставщика', robots: { index: false, follow: false } };
export default async function SupplierLedgerPage() {
  const user = await currentUser(); if (!user) redirect('/login'); if (user.role !== 'ADMIN') notFound();
  return <main className="shell min-h-[70vh] space-y-6 py-10"><h1 className="text-3xl">Журнал поставщика</h1><p>Ручной учёт владельца. Пополнения и рублёвый курс, закупки, зачисленные компенсации и удержания хранятся отдельно. Запись не выполняет перевод денег и не создаёт заказ у поставщика.</p><p className="text-sm">Автоматический импорт журнала и подтверждение фактического баланса не подключены. Совпадение общего остатка не подтверждает отдельные списания или компенсации. Прибыль здесь не рассчитывается.</p><SupplierLedgerAdmin /></main>;
}
