'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {Button} from '@/components/ui/button';
const key='leto-cookie-preference-v1';
export function CookieNotice(){
 const [visible,setVisible]=useState(false);
 useEffect(()=>{try{const choice=JSON.parse(localStorage.getItem(key)??'null');setVisible(!choice||choice.version!==1||typeof choice.analytics!=='boolean');}catch{setVisible(true);}},[]);
 function choose(analytics:boolean){try{localStorage.setItem(key,JSON.stringify({version:1,analytics,chosenAt:new Date().toISOString()}));}catch{/* The choice remains effective for the current page if storage is unavailable. */}window.dispatchEvent(new CustomEvent('leto-cookie-preference',{detail:{analytics}}));setVisible(false);}
 if(!visible)return null;
 return <section className="cookie-notice" aria-label="Настройки куки"><div><p>Используем <Link href="/info/privacy">куки</Link>, это делает удобнее вашу работу с сайтом.</p><small>Нажимая «Хорошо», вы разрешаете аналитику посещений и действий на сайте. </small></div><div className="cookie-actions"><Button variant="outline" onClick={()=>choose(false)}>Только необходимые</Button><Button onClick={()=>choose(true)}>Хорошо</Button></div></section>;
}
