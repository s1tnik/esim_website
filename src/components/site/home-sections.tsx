import Image from 'next/image';
import Link from 'next/link';
import { Check, Signal, Smartphone, Globe2, CreditCard, Headphones, Zap, Wifi, CircleDollarSign } from 'lucide-react';
import { Carousel } from './carousel';
import { CompatibilityButton } from './compatibility-dialog';
import {CountryFlag} from './country-flag';
import { PaymentLogos } from './payment-logos';
const benefitIcons = [CreditCard, Signal, CircleDollarSign, Headphones, Zap, Wifi];
const benefits = [
  ['Оплата', 'Оплачивайте eSIM российскими банковскими картами и через СБП.'],
  ['Стабильный и быстрый интернет', 'Широкое покрытие благодаря сетям крупнейших мобильных операторов.'],
  ['До 10 раз дешевле роуминга', 'Платите в разы меньше, чем за мобильный роуминг у домашнего оператора.'],
  ['Поможем подключиться', 'Понятные инструкции в разделе «Вопросы и ответы» и отзывчивая поддержка.'],
  ['Установка за 1 минуту', 'Быстрая автоматическая установка одним нажатием.'],
  ['Доступна раздача интернета', 'Используйте режим модема и подключайте к интернету другие устройства.'],
];
export function HomeBenefits() {
  return <section className="shell home-section" id="benefits">
    <div className="home-heading centered"><h2 className="benefits-title">Почему выбирают LETO eSIM<svg className="benefits-rays" width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 10 3 3M11 12l5-8M14 18l8-2" stroke="#ffd83d" strokeWidth="3" strokeLinecap="round"/></svg></h2><p>Есть всё необходимое для связи в путешествии:</p></div>
    <Carousel label="Преимущества" className="home-benefits">
      {[0, 1, 2].map(page => <div className="home-benefit-pair" key={page}>
        {benefits.slice(page * 2, page * 2 + 2).map(([title, text], row) => {
          const i = page * 2 + row, Icon = benefitIcons[i];
          return <article className={`home-benefit home-benefit-${i}`} key={title}>
            <div className="home-benefit-scene"><Image src={`/images/leto/benefit-${i}.webp`} alt="" unoptimized width={1254} height={1254} sizes="(max-width: 700px) 90vw, 33vw" /></div>
            <div className="home-benefit-copy"><h3><span className="home-benefit-icon"><Icon size={24} /></span>{title}{i === 0 && <PaymentLogos />}</h3><p>{text}</p></div>
          </article>;
        })}
      </div>)}
    </Carousel>
  </section>;
}
export function HomeSteps() {
  return <section id="how" className="shell home-section">
    <div className="home-heading"><h2>Как установить eSIM</h2><p>Всего 3 простых шага для подключения</p></div>
    <Carousel label="Установка" className="home-steps">
      <article className="home-step"><h3>1. Проверьте совместимость</h3><p>Убедитесь, что ваш смартфон поддерживает eSIM.</p><CompatibilityButton />
        <div className="home-step-art"><div className="home-phone"><i /><strong>*#06#</strong><div className="home-dialpad">{'123456789*0#'.split('').map((n, i) => <span key={i}>{n}</span>)}</div></div></div>
      </article>
      <article className="home-step"><h3>2. Выберите страну и тариф</h3><p>Выберите страну из списка, затем объём интернета и срок поездки.</p><Link className="leto-button" href="/countries">Все страны</Link>
        <div className="home-step-art" role="img" aria-label="Пример выбора страны: выбрана Турция"><div className="home-phone"><i/><div className="home-phone-countries">{[['EG','Египет'],['TR','Турция'],['CN','Китай'],['TH','Таиланд'],['AE','ОАЭ']].map(([code,name])=><div key={code} className={code==='TR'?'is-current':''}><CountryFlag code={code}/><span>{name}</span>{code==='TR'&&<b>✓</b>}</div>)}</div></div></div>
      </article>
      <article className="home-step"><h3>3. Установите eSIM</h3><p>Установите eSIM до поездки одним нажатием или вручную и следите за остатком трафика.</p><Link className="leto-button" href="/help/installation">Инструкция по установке</Link>
        <div className="home-step-art" role="img" aria-label="Иллюстрация: Турция, eSIM активна, осталось 100 процентов трафика, 30 ГБ из 30 ГБ на 30 дней"><div className="home-phone"><i/><div className="home-phone-esim"><div className="home-phone-esim-title"><CountryFlag code="TR"/><strong>Турция</strong></div><small className="home-phone-status">✓ eSIM активна</small><div className="home-phone-traffic">Осталось 100% трафика<div className="home-phone-progress"/><div><strong>30 ГБ из 30 ГБ</strong><span>На 30 дней</span></div></div></div></div></div>
      </article>
    </Carousel>
  </section>;
}
