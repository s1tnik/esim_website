'use client';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
export function FaqLink({questionId,children,className,onNavigate,fullPage=false}:{questionId?:string;children:React.ReactNode;className?:string;onNavigate?:()=>void;fullPage?:boolean}){
 const pathname=usePathname(),target=questionId&&!fullPage&&pathname==='/'?'/':'/help/faq';
 const href=target+(questionId?`#${questionId}`:'');
 return <Link href={href} className={className} onClick={event=>{onNavigate?.();if(pathname!==target)return;event.preventDefault();history.pushState(null,'',href);window.dispatchEvent(new CustomEvent('leto-faq-open',{detail:{id:questionId??''}}));}}>{children}</Link>;
}
