'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
export function AdminNavigation({ support = false }: { support?: boolean }) {
  const pathname = usePathname();
  const home = support ? '/admin/support' : '/admin';
  if (pathname === home || pathname === '/admin') return null;
  return <nav className="shell admin-section-nav" aria-label="Навигация админки"><Link href={home} className="admin-back-link"><ArrowLeft size={18} aria-hidden="true" />{support ? 'Назад к поддержке' : 'Назад к разделам админки'}</Link></nav>;
}
