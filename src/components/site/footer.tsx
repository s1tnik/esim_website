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
export function Footer() {
  return <footer className="site-footer home-footer"><div className="shell">
    <div className="home-footer-grid"><div className="home-footer-brand"><Logo /><p>eSIM — просто и удобно.<br />Оставайтесь на связи в путешествиях.</p></div>
      {columns.map(col => <details className="home-footer-group" key={col.title}><summary>{col.title}<ChevronDown size={18} /></summary><div>{col.links.map(([text, href]) => <Link key={href} href={href}>{text}</Link>)}</div></details>)}
    </div>
    <div className="home-footer-services"><div><h3>Способы оплаты</h3><PaymentLogos /></div><div><h3>Поддержка</h3><div className="home-footer-contacts"><SupportButton className="header-icon"><Headphones size={23} /><span className="sr-only">Чат поддержки</span></SupportButton><a className="header-icon" href="mailto:info@esimleto.ru" aria-label="Электронная почта поддержки"><Mail size={23} /></a></div></div></div>
    <div className="footer-bottom"><span>ИП Салихова Светлана Раисовна · ИНН 165002437854<br />© 2026 LETO eSIM. Все права защищены.</span><a href="https://www.geonames.org/" target="_blank" rel="noreferrer">Геоданные: GeoNames · CC BY 4.0</a></div>
  </div></footer>;
}
