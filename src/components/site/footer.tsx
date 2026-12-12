import {FaqLink} from './faq-link';
import {FooterGroup} from "./footer-group";
import {FindEsimLink} from "./find-esim";
import Link from 'next/link';
import { Headphones, Mail, ChevronDown } from 'lucide-react';
import { Logo } from './logo';
import { SupportButton } from './support';
import { PaymentLogos } from './payment-logos';
const columns = [
  { title: 'eSIM', links: [['Что такое eSIM?', '/help/faq#what-is-esim'], ['Совместимость телефона', '/help/compatibility'], ['Выбрать страну', '/countries']] },
  { title: 'Помощь', links: [['Как установить eSIM', '/help/installation'], ['Вопросы и ответы', '/help/faq'], ['Проблемы с подключением', '/help/faq#connection'], ['Найти купленную eSIM', '/login']] },
  { title: 'Информация', links: [['Договор-оферта', '/info/offer'], ['Политика конфиденциальности', '/info/privacy'], ['Реквизиты и контакты продавца', '/info/seller']] },
];
export function Footer({authenticated=false}:{authenticated?:boolean}) {
  return <footer className="site-footer home-footer"><div className="shell">
    <div className="home-footer-grid"><div className="home-footer-brand"><Logo /><p>eSIM — просто и удобно.<br />Оставайтесь на связи в путешествиях.</p></div>
      {columns.map(col => <FooterGroup title={col.title} key={col.title}>{col.links.map(([text,href])=>text==='Найти купленную eSIM'?<FindEsimLink authenticated={authenticated} key={href}>{text}</FindEsimLink>:href.startsWith('/help/faq#')?<FaqLink key={href} questionId={href.split('#')[1]}>{text}</FaqLink>:href==='/help/compatibility'?<FaqLink key={href} questionId="compatibility">{text}</FaqLink>:href==='/help/faq'?<FaqLink key={href}>{text}</FaqLink>:<Link key={href} href={href}>{text}</Link>)}</FooterGroup>)}
    </div>
    <div className="home-footer-services"><div><h3>Способы оплаты</h3><PaymentLogos /></div><div><h3>Поддержка</h3><div className="home-footer-contacts"><SupportButton className="header-icon"><Headphones size={23} /><span className="sr-only">Чат поддержки</span></SupportButton><a className="header-icon" href="mailto:info@esimleto.ru" aria-label="Электронная почта поддержки"><Mail size={23} /></a></div></div></div>
    <div className="footer-bottom"><span className="footer-legal-copyright">© 2026 LETO eSIM. Все права защищены.<a href="https://www.geonames.org/" target="_blank" rel="noreferrer">Геоданные: GeoNames · CC BY 4.0</a><a href="https://github.com/jdecked/twemoji/blob/v15.1.0/LICENSE-GRAPHICS" target="_blank" rel="noreferrer">Флаги: Twemoji · CC BY 4.0</a></span><span className="footer-legal-seller">ИП Салихова Светлана Раисовна · ИНН 165002437854</span></div>
  </div></footer>;
}
