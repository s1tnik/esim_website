import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { currentUser } from '@/lib/auth/http';
import { getDb } from '@/lib/db/client';
import { CatalogAdmin } from '@/components/catalog-admin';
export const metadata = { title: 'Прайс LETO', robots: { index: false, follow: false } };
export default async function CatalogPage() {
  const user = await currentUser();
  if (!user) redirect('/login');
  if (user.role !== 'ADMIN') notFound();
  const versions = await getDb().catalogVersion.findMany({ orderBy: { createdAt: 'desc' }, take: 30, select: { id: true, status: true, createdAt: true, rows: true } });
  return <main className="shell py-10"><Link href="/admin" className="text-sm underline">Управление</Link><h1 className="my-5 text-3xl font-semibold">Прайс LETO eSIM</h1><p className="mb-6 text-muted-foreground">Проверьте файл перед публикацией. Цена и условия уже оформленных заказов сохраняются.</p><CatalogAdmin versions={versions.map(v => ({ id: v.id, status: v.status, createdAt: v.createdAt.toISOString(), count: Array.isArray(v.rows) ? v.rows.length : 0 }))} /></main>;
}
