'use client';
import { RichContent } from '@/components/rich-content';
import {useEffect,useRef} from 'react';
import Link from 'next/link';
import {ChevronDown,Plus} from 'lucide-react';
function Answer({text}:{text:string}){
 const lines=text.split(/\n+/).map(line=>line.trim()).filter(Boolean);
 const blocks:React.ReactNode[]=[];let list:{text:string;ordered:boolean}[]=[];
 const flush=()=>{if(!list.length)return;const Tag=list[0].ordered?'ol':'ul';blocks.push(<Tag key={`list-${blocks.length}`}>{list.map((line,i)=><li key={i}>{line.text}</li>)}</Tag>);list=[];};
 for(const line of lines){const match=line.match(/^(?:(\d+)[.)]\s+|[-•]\s+)(.+)$/);if(match){const ordered=Boolean(match[1]);if(list.length&&list[0].ordered!==ordered)flush();list.push({text:match[2],ordered});}else{flush();blocks.push(<p key={`p-${blocks.length}`}>{/^(Важно|Не удаляйте|Перед включением)[!:]/.test(line)?<strong>{line}</strong>:line}</p>);}}flush();
 return <div className="faq-answer">{blocks}</div>;
}
export function FaqList({items}:{items:{id:string;question:string;answer:string;answerHtml?:string}[]}){
 const root=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  let frame=0;
  function open(event?:Event){frame=requestAnimationFrame(()=>{let id='';try{id=(event as CustomEvent<{id?:string}>|undefined)?.detail?.id??decodeURIComponent(location.hash.slice(1));}catch{return;}if(!id){if(location.pathname==='/help/faq')document.querySelector('main')?.scrollIntoView({block:'start'});return;}const target=root.current?.querySelector<HTMLDetailsElement>(`details[id="${CSS.escape(id)}"]`);if(!target)return;root.current?.querySelectorAll('details[open]').forEach(row=>{if(row!==target)row.removeAttribute('open');});target.open=true;target.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});});}
  open();window.addEventListener('hashchange',open);window.addEventListener('leto-faq-open',open);return()=>{cancelAnimationFrame(frame);window.removeEventListener('hashchange',open);window.removeEventListener('leto-faq-open',open);};
 },[]);
 return <div className="faq-list" ref={root}>{items.map(item=><details id={item.id} key={item.id} onToggle={event=>{if(event.currentTarget.open)root.current?.querySelectorAll('details[open]').forEach(row=>{if(row!==event.currentTarget)row.removeAttribute('open');});}}><summary><span>{item.question}</span><ChevronDown className="faq-chevron" size={19}/><Plus className="faq-plus" size={19} aria-hidden="true"/></summary>{item.answerHtml ? <RichContent className="faq-answer" html={item.answerHtml} /> : <Answer text={item.answer}/>}{['installation','single-device','arrival','qr-error'].includes(item.id)&&<Link className="faq-guide-link" href="/help/installation">Подробная инструкция →</Link>}</details>)}</div>;
}
