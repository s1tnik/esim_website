'use client';
import {createContext,useContext,useEffect,useState} from 'react';
import {usePathname} from 'next/navigation';
import Link from 'next/link';
import {LoginForm} from '@/components/auth/login-form';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';
const FindEsimContext=createContext<(()=>void)|null>(null);
export function FindEsimLink({authenticated,children,className,onNavigate}:{authenticated:boolean;children:React.ReactNode;className?:string;onNavigate?:()=>void}){
 const pathname=usePathname();
 const show=useContext(FindEsimContext);
 if(!authenticated&&pathname==='/login')return <Link href="/login?next=%2Faccount" className={className} onClick={onNavigate}>{children}</Link>;
 if(authenticated)return <a href="/account" className={className} onClick={onNavigate}>{children}</a>;
 return <a href="/login?next=%2Faccount" className={className} onClick={event=>{if(!show)return;event.preventDefault();onNavigate?.();show();}}>{children}</a>;
}
export function FindEsimProvider({authenticated,children}:{authenticated:boolean;children:React.ReactNode}){
 const[open,setOpen]=useState(false);
 useEffect(()=>{if(authenticated)setOpen(false);},[authenticated]);
 return <FindEsimContext.Provider value={()=>setOpen(true)}>{children}<Dialog open={open} onOpenChange={setOpen}><DialogContent className="login-dialog max-h-[88dvh] overflow-y-auto sm:max-w-md"><DialogTitle>Найти купленную eSIM</DialogTitle><DialogDescription>Войдите с почтой, на которую оформлена покупка.</DialogDescription><LoginForm next="/account"/></DialogContent></Dialog></FindEsimContext.Provider>;
}
