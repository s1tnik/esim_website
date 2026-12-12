'use client';
import {useEffect,useState} from 'react';
import {ChevronDown} from 'lucide-react';
export function FooterGroup({title,children}:{title:string;children:React.ReactNode}){
 const[desktop,setDesktop]=useState(true),[open,setOpen]=useState(true);
 useEffect(()=>{const media=matchMedia('(min-width:701px)'),update=()=>{setDesktop(media.matches);setOpen(media.matches);};update();media.addEventListener('change',update);return()=>media.removeEventListener('change',update);},[]);
 return <details className="home-footer-group" open={desktop||open} onToggle={event=>{if(!desktop)setOpen(event.currentTarget.open);}}><summary tabIndex={desktop?-1:0} onClick={event=>{if(desktop)event.preventDefault();}}>{title}<ChevronDown size={18}/></summary><div>{children}</div></details>;
}
