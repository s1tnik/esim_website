import {currentUser} from '@/lib/auth/http';
import {redirect} from 'next/navigation';
import Link from 'next/link';
import {SupportInbox} from '@/components/support-inbox';
export const metadata={title:'Мои обращения',robots:{index:false,follow:false}};
export default async function SupportPage(){if(!await currentUser())redirect('/login');return <main className="shell min-h-[70vh] space-y-5 py-10"><Link className="underline" href="/account">В личный кабинет</Link><h1 className="text-3xl">Мои обращения</h1><p>Ответы появятся в переписке. Можно закрыть окно и вернуться позже.</p><SupportInbox/></main>;}
