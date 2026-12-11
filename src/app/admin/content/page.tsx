import { notFound, redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth/http';
import { ContentAdmin } from '@/components/content-admin';
export const metadata = { title: 'Редактор страниц сайта', robots: { index: false, follow: false } };
export default async function ContentPage() {
  const user = await currentUser(); if (!user) redirect('/login'); if (user.role !== 'ADMIN') notFound();
  return <main className="shell min-h-[70vh] space-y-6 py-10"><h1 className="text-3xl">Редактор страниц сайта</h1><p>Сохранение создаёт черновик. Посетители увидят изменения после публикации. Предыдущие опубликованные редакции можно восстановить; история сохраняется.</p><p className="text-sm">Редактор поддерживает обычный текст, абзацы, шаги и ссылки HTTPS. HTML не выполняется.</p><ContentAdmin /></main>;
}
