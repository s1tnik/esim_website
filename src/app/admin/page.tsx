import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth/http';
import { getDb } from '@/lib/db/client';
import { staffOrders } from '@/lib/admin/orders';
import { OrderAttention } from '@/components/admin-order-view';
import { ArrowUpRight } from 'lucide-react';
export const metadata = { title: 'Управление', robots: { index: false, follow: false } };
const sections = [
  ['/admin/feedback', 'Обратная связь', 'Внутренние отзывы покупателей о купленных eSIM.'],
  ['/admin/orders', 'Заказы', 'Оплата, выдача eSIM и доставка писем.'],
  ['/admin/support', 'Поддержка', 'Обращения покупателей и переписка.'],
  ['/admin/catalog', 'Каталог и прайс', 'Тарифы, Excel, закупочные цены и версии.'],
  ['/admin/content', 'Редактор страниц сайта', 'Тексты, FAQ, инструкции и совместимость устройств.'],
  ['/admin/refund-claims', 'Заявки на возврат', 'Обращения, сроки и решения по возвратам.'],
  ['/admin/refunds', 'Возвраты покупателям', 'Операции возврата и проверка их результата.'],
  ['/admin/coupons', 'Промокоды', 'Скидки, сроки и ограничения акций.'],
  ['/admin/finance', 'Финансы сайта', 'Поступления, возвраты и отчёты Excel.'],
  ['/admin/supplier-ledger', 'Журнал поставщика', 'Пополнения, закупки и компенсации.'],
  ['/admin/marketplaces', 'Маркетплейсы', 'Привязки товаров к тарифам LETO.'],
];
export default async function Admin() {
  const user = await currentUser();
  if (!user) redirect('/login');
  if (user.role !== 'ADMIN' && user.role !== 'SUPPORT') notFound();
  if (user.role === 'SUPPORT') redirect('/admin/support');
  const orders = await staffOrders(getDb(), user.role);
  return <main className="shell min-h-[70vh] py-10"><h1 className="text-3xl tracking-tight">Требует внимания</h1>
    <nav className="my-4 flex flex-wrap gap-3" aria-label="Быстрые действия">
      <Link className="leto-button" href="/admin/orders">Найти заказ</Link>
      <Link className="leto-button" href="/admin/support">Открыть поддержку</Link>
      <Link className="leto-button" href="/admin/catalog">Загрузить прайс</Link>
      <Link className="leto-button" href="/admin/content">Изменить сайт</Link>
    </nav>
    <OrderAttention orders={orders} />
    <h2 className="mb-4 mt-8 text-xl">Администрирование</h2><nav className="admin-sections-grid" aria-label="Разделы админки">{sections.map(([href,title,description]) => <Link className="admin-section-card" href={href} key={href}><span className="admin-section-title">{title}<ArrowUpRight size={19} aria-hidden="true" /></span><span className="admin-section-description">{description}</span></Link>)}</nav></main>;
}
