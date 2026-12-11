import {notFound,redirect} from 'next/navigation';
import {z} from 'zod';
import Link from 'next/link';
import {currentUser} from '@/lib/auth/http';
import {SupportAdmin} from '@/components/support-admin';
export const metadata={title:'Очередь поддержки',robots:{index:false,follow:false}};
export default async function SupportPage({searchParams}:{searchParams:Promise<{thread?:string}>}){const user=await currentUser();if(!user)redirect('/login');if(!['ADMIN','SUPPORT'].includes(user.role))notFound();const params=await searchParams;return <main className="shell min-h-[70vh] space-y-5 py-10"><Link href="/admin" className="underline">Управление</Link><h1 className="text-3xl">Очередь поддержки</h1><SupportAdmin initialId={z.uuid().safeParse(params.thread).success?params.thread:undefined}/></main>;}
