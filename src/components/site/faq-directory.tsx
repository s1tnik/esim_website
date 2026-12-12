'use client';
import {useEffect,useState} from 'react';
import {FaqLink} from './faq-link';
import {CompatibilityButton} from './compatibility-dialog';
import {Plus} from 'lucide-react';
import {FaqList} from './faq-list';
import {supportCategories,defaultFaqCategory,type SupportCategory} from '@/lib/support/constants';
import type {ContentPayload} from '@/lib/content/schema';
type Items=Extract<ContentPayload,{kind:'faq'}>['items'];
export function FaqDirectory({items}:{items:Items}) {
 const [category,setCategory]=useState<SupportCategory>('ABOUT');
 useEffect(()=>{const follow=(event?:Event)=>{try{const id=(event as CustomEvent<{id?:string}>|undefined)?.detail?.id??decodeURIComponent(location.hash.slice(1));const item=items.find(item=>item.id===id);if(item)setCategory(item.category??defaultFaqCategory(item.id));}catch{/* Ignore malformed anchors. */}};follow();window.addEventListener('hashchange',follow);window.addEventListener('leto-faq-open',follow);return()=>{window.removeEventListener('hashchange',follow);window.removeEventListener('leto-faq-open',follow);};},[items]);
 const popularIds=['compatibility','activation','installation','delivery','connection','main-sim'];
 const popularItems=popularIds.map(id=>items.find(item=>item.id===id)).filter((item):item is Items[number]=>Boolean(item));
 const visible=items.filter(item=>(item.category??defaultFaqCategory(item.id))===category);
 return <><aside className="faq-popular"><h2>Популярные вопросы</h2><div className="faq-popular-grid">{popularItems.map(item=><FaqLink key={item.id} questionId={item.id}>{item.question}<Plus size={18} aria-hidden="true"/></FaqLink>)}</div></aside><div className="faq-compatibility"><CompatibilityButton className="leto-button">Проверить совместимость eSIM с моим телефоном</CompatibilityButton></div><h2 className="faq-directory-title">Выберите раздел</h2><nav className="faq-categories" aria-label="Разделы вопросов">{Object.entries(supportCategories).map(([key,title])=><button type="button" key={key} aria-pressed={category===key} onClick={()=>setCategory(key as SupportCategory)}>{title}<span>{items.filter(item=>(item.category??defaultFaqCategory(item.id))===key).length}</span></button>)}</nav><section aria-label={supportCategories[category]}><h2>{supportCategories[category]}</h2><FaqList key={category} items={visible}/>{visible.length===0&&<p>В этом разделе пока нет опубликованных вопросов.</p>}</section></>;
}
