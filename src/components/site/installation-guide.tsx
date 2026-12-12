'use client';
import {useEffect,useState} from 'react';
import {ArrowLeft,ChevronRight,ZoomIn,Smartphone} from 'lucide-react';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {instructionParts,type InstructionPart} from '@/lib/content/installation';
import type {ContentPayload} from '@/lib/content/schema';
type Section=Extract<ContentPayload,{kind:'guide'}>['sections'][number];
export function InstallationGuide({sections,quickInstallVerified=false}:{sections:Section[];quickInstallVerified?:boolean}) {
 const [device,setDevice]=useState(''),[method,setMethod]=useState('qr'),[photo,setPhoto]=useState<{src:string;alt:string}|null>(null);
 useEffect(()=>{const follow=()=>{try{const id=decodeURIComponent(location.hash.slice(1));if(sections.some(section=>section.id===id))setDevice(id);}catch{}};follow();window.addEventListener('hashchange',follow);return()=>window.removeEventListener('hashchange',follow);},[sections]);
 const selected=sections.find(section=>section.id===device),parts=selected?instructionParts(selected.paragraphs.join('\n')):[];
 function choose(id:string){setDevice(id);setMethod('qr');history.replaceState(null,'',`#${id}`);}
 function renderLine(line:string,index:number) {const picture=line.match(/^Фото\s*№\s*(\d+)/);if(picture){if(!['iphone','samsung'].includes(device))return null;const number=picture[1].padStart(2,'0'),image={src:`/images/instructions/${device}/${number}.webp`,alt:`${selected?.heading}: иллюстрация ${Number(number)}`};return <figure key={index}><button type="button" className="instruction-photo" onClick={()=>setPhoto(image)} aria-label={`Увеличить: ${image.alt}`}><img src={image.src} alt={image.alt} loading="lazy" width={360} height={780}/><span><ZoomIn size={16}/>Увеличить</span></button>{((device==='iphone'&&['06','07','08'].includes(number))||(device==='samsung'&&['07','09'].includes(number)))&&<figcaption>Данные на иллюстрации — пример. Используйте QR-код и код из своей покупки.</figcaption>}</figure>;}return <p key={index} className={/^(Важно|Не удаляйте|Перед включением)/.test(line)?'instruction-warning':undefined}>{line}</p>;}
 function body(part:InstructionPart) {
  const groups:{number:string|null;lines:string[]}[]=[];
  for(const line of part.lines){const numbered=line.match(/^(\d+)\.\s*(.*)$/);if(numbered)groups.push({number:numbered[1],lines:[numbered[2]]});else if(groups.length)groups.at(-1)!.lines.push(line);else groups.push({number:null,lines:[line]});}
  const numbered=groups.some(group=>group.number);
  return <section className={`installation-part installation-part-${part.key}${numbered?' has-steps':''}`} key={part.key}><h3>{part.title}</h3>{numbered?groups.map((group,index)=><div className={group.number?'installation-step':'installation-step-note'} key={index}>{group.number&&<span className="installation-step-number">{group.number}</span>}<div className="installation-step-copy">{group.lines.map(renderLine)}</div></div>):part.lines.map(renderLine)}</section>;
 }

 return <div className="installation-guide"><nav className="installation-devices" aria-label="Выберите устройство">{sections.map(section=><button type="button" key={section.id} aria-pressed={device===section.id} onClick={()=>choose(section.id)}><span className="installation-device-icon"><Smartphone size={28}/></span><span>{section.heading}</span><ChevronRight className="installation-device-arrow" size={18} aria-hidden="true"/></button>)}</nav>
  {!selected?<p className="installation-prompt">Выберите устройство, чтобы открыть пошаговую инструкцию.</p>:<article className="installation-article"><div className="installation-heading"><h1>Как установить eSIM: {selected.heading}</h1><button type="button" onClick={()=>{setDevice('');history.replaceState(null,'',location.pathname);}}><ArrowLeft size={16}/>Выбрать другое устройство</button></div>{parts.length===0&&selected.paragraphs.map((text,index)=><p key={index}>{text}</p>)}{parts.filter(part=>part.key==='before').map(body)}
   <div className="installation-methods" role="group" aria-label="Способ установки">{parts.filter(part=>['qr','manual',...(quickInstallVerified?['button']:[])].includes(part.key)).map(part=><button type="button" key={part.key} aria-pressed={method===part.key} onClick={()=>setMethod(part.key)}>{part.title}</button>)}</div>
   {parts.filter(part=>part.key===method).map(body)}{parts.filter(part=>['finish','after','arrival'].includes(part.key)).map(body)}
   <p className="instruction-warning">Условия начала действия и срок на активацию проверьте в своей покупке. Названия настроек могут отличаться в зависимости от версии системы.</p>
  </article>}
  <Dialog open={Boolean(photo)} onOpenChange={open=>{if(!open)setPhoto(null);}}><DialogContent className="instruction-lightbox sm:max-w-3xl"><DialogTitle>{photo?.alt??'Иллюстрация'}</DialogTitle><DialogDescription>Изображение из пошаговой инструкции. Для установки используйте данные своей покупки.</DialogDescription>{photo&&<img src={photo.src} alt={photo.alt}/>}</DialogContent></Dialog>
 </div>;
}
