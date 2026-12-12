import { currentUser } from '@/lib/auth/http';
import { notFound, redirect } from 'next/navigation';
import { AdminNavigation } from '@/components/admin-navigation';
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect('/login');
  if (user.role !== 'ADMIN' && user.role !== 'SUPPORT') notFound();
  return <div className="admin-layout"><AdminNavigation support={user.role === 'SUPPORT'} />{children}</div>;
}
