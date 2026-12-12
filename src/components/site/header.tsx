'use client';
import {useEffect,useState} from 'react';
import {usePathname} from 'next/navigation';
import Link from 'next/link';
import {Search,UserRound,Menu,ChevronDown,ChevronRight,Headphones} from 'lucide-react';
import {FindEsimLink} from './find-esim';
import {FaqLink} from './faq-link';
import {ProfileMenu,type HeaderProfile} from './profile-menu';
import {Logo} from './logo';
import {DestinationSearch} from './destination-search';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {SupportButton} from './support';
const how=[['Что такое eSIM?','what-is-esim'],['Проверить совместимость телефона','compatibility'],['Какой тариф выбрать?','choose-plan']] as const;
export function Header({profile=null}:{profile?:HeaderProfile|null}){
 const pathname=usePathname(),authenticated=Boolean(profile),[search,setSearch]=useState(false),[menu,setMenu]=useState(false),[hidden,setHidden]=useState(false);
 useEffect(()=>{
  let previous=scrollY,frame=0;
  const scroll=()=>{if(frame)return;frame=requestAnimationFrame(()=>{const current=Math.max(0,scrollY),delta=current-previous;if(current<80||delta<0)setHidden(false);else if(delta>2&&current>100)setHidden(true);previous=current;frame=0;});};
  window.addEventListener('scroll',scroll,{passive:true});return()=>{window.removeEventListener('scroll',scroll);cancelAnimationFrame(frame);};
 },[]);
 useEffect(()=>{const close=(event:PointerEvent)=>document.querySelectorAll<HTMLDetailsElement>('header details[open]').forEach(detail=>{if(!detail.contains(event.target as Node))detail.open=false;});document.addEventListener('pointerdown',close);return()=>document.removeEventListener('pointerdown',close);},[]);
 const installHref=pathname==='/'?'/#how':'/help/installation';
 const closeMenu=()=>setMenu(false);
 function howLinks(mobile=false){return <>{how.map(([label,id])=><FaqLink key={id} questionId={id} onNavigate={mobile?closeMenu:undefined}>{label}</FaqLink>)}<Link href={installHref} onClick={mobile?closeMenu:undefined}>Как установить eSIM?</Link></>;}
 function helpLinks(mobile=false){return <><FaqLink onNavigate={mobile?closeMenu:undefined}>Помощь и ответы на вопросы</FaqLink><FaqLink questionId="connection" onNavigate={mobile?closeMenu:undefined}>Проблемы с подключением</FaqLink><FindEsimLink authenticated={authenticated} onNavigate={mobile?closeMenu:undefined}>Найти купленную eSIM</FindEsimLink></>;}
 return <><header className={`site-header${hidden&&!menu&&!search?' is-scroll-hidden':''}`}><div className="shell header-inner"><Logo/><nav className="desktop-nav" aria-label="Основная навигация"><Link href="/countries">Страны и тарифы</Link><details><summary>Как это работает <ChevronDown size={14}/></summary><div className="nav-dropdown" onClick={event=>event.currentTarget.closest('details')?.removeAttribute('open')}>{howLinks()}</div></details><details><summary>Помощь <ChevronDown size={14}/></summary><div className="nav-dropdown" onClick={event=>event.currentTarget.closest('details')?.removeAttribute('open')}>{helpLinks()}<SupportButton>Связаться с поддержкой</SupportButton></div></details></nav><div className="header-actions"><button className="header-icon" aria-label="Поиск направлений" onClick={()=>setSearch(true)}><Search size={19}/></button><SupportButton className="header-icon header-telegram"><span className="sr-only">Чат поддержки</span><Headphones size={20}/></SupportButton><Link href="/countries" className="choose-link">Выбрать тариф</Link>{profile?<ProfileMenu profile={profile}/>:<Link href="/login" className="login-link"><UserRound size={17}/><span>Войти</span></Link>}<button className="header-icon mobile-menu-button" aria-label="Открыть меню" onClick={()=>setMenu(true)}><Menu size={22}/></button></div></div></header>
 <Dialog open={search} onOpenChange={setSearch}><DialogContent className="overflow-visible sm:max-w-xl"><DialogTitle>Куда отправляетесь?</DialogTitle><DialogDescription>Найдите страну или город для вашей поездки.</DialogDescription><DestinationSearch compact onSelect={()=>setSearch(false)}/></DialogContent></Dialog>
 <Dialog open={menu} onOpenChange={setMenu}><DialogContent className="mobile-menu-sheet"><DialogTitle>Меню</DialogTitle><DialogDescription className="sr-only">Навигация LETO eSIM</DialogDescription><nav className="mobile-nav" aria-label="Мобильная навигация"><Link className="mobile-menu-account" href={authenticated?'/account':'/login'} onClick={closeMenu}><span><UserRound size={22}/>{authenticated?'Личный кабинет':'Войти'}</span><ChevronRight size={20}/></Link><Link className="mobile-menu-country" href="/countries" onClick={closeMenu}>Страны и тарифы<ChevronRight size={20}/></Link><details className="mobile-menu-group"><summary>Как это работает<ChevronDown size={19}/></summary><div>{howLinks(true)}</div></details><details className="mobile-menu-group"><summary>Помощь<ChevronDown size={19}/></summary><div>{helpLinks(true)}</div></details><Link className="leto-button mobile-menu-cta" href="/countries" onClick={closeMenu}>Выбрать страну и тариф</Link></nav></DialogContent></Dialog></>;
}
