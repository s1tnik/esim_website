import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth/http';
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
  return <main className="shell min-h-[70vh] py-10"><h1 className="text-3xl tracking-tight">Администрирование</h1><p className="text-muted-foreground">Выберите раздел для работы.</p><nav className="admin-sections-grid" aria-label="Разделы админки">{sections.map(([href,title,description]) => <Link className="admin-section-card" href={href} key={href}><span className="admin-section-title">{title}<ArrowUpRight size={19} aria-hidden="true" /></span><span className="admin-section-description">{description}</span></Link>)}</nav></main>;
}
