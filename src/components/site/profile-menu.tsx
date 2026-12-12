'use client';
import {useState} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {DropdownMenu} from 'radix-ui';
import {UserRound,Smartphone,ShoppingBag,Gift,Settings,LogOut} from 'lucide-react';
import {TierPortrait} from './tier-portrait';
import {accountHref} from '@/lib/account/navigation';
export type HeaderProfile={name:string|null;tier:string|null;points:number|null};
export function ProfileMenu({profile}:{profile:HeaderProfile}) {
 const router=useRouter(),[busy,setBusy]=useState(false),[error,setError]=useState('');
 return <DropdownMenu.Root><DropdownMenu.Trigger className="profile-trigger" aria-label="Меню профиля"><UserRound size={23} aria-hidden="true"/></DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content className="profile-dropdown" align="end" sideOffset={12} collisionPadding={16} aria-label="Личный кабинет">
  <div className="profile-summary"><strong>{profile.name||'Путешественник'}</strong><span className="profile-tier">{profile.tier&&<TierPortrait name={profile.tier} size={34}/ >}{profile.tier||'Уровень временно недоступен'}</span><span>{profile.points===null?'Баланс временно недоступен':`${profile.points.toLocaleString('ru-RU')} бонусов доступно`}</span></div>
  {([['esims','Мои eSIM',Smartphone],['orders','История покупок',ShoppingBag],['loyalty','Мои бонусы',Gift],['settings','Данные профиля',Settings]] as const).map(([section,label,Icon])=><DropdownMenu.Item asChild key={section}><Link href={accountHref(section)}><Icon size={18}/>{label}</Link></DropdownMenu.Item>)}
  <DropdownMenu.Separator className="profile-menu-separator"/>
  <DropdownMenu.Item disabled={busy} onSelect={event=>{event.preventDefault();setBusy(true);setError('');void fetch('/api/auth/logout',{method:'POST'}).then(response=>{if(!response.ok)throw Error();router.replace('/login');router.refresh();}).catch(()=>setError('Не удалось выйти. Повторите попытку.')).finally(()=>setBusy(false));}}><LogOut size={18}/>{busy?'Выходим…':'Выйти'}</DropdownMenu.Item>{error&&<p role="alert" className="profile-menu-error">{error}</p>}
 </DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>;
}
