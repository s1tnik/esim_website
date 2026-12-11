import Image from 'next/image';
import Link from 'next/link';
import { Check, Signal, Smartphone, Globe2 } from 'lucide-react';
import { Carousel } from './carousel';
import { CompatibilityButton } from './compatibility-dialog';
import { PaymentLogos } from './payment-logos';
const benefits = [
  ['Оплата', 'Оплачивайте eSIM российскими банковскими картами и через СБП.'],
  ['Стабильный и быстрый интернет', 'Широкое покрытие благодаря сетям местных мобильных операторов.'],
  ['Без дорогого роуминга', 'Подберите пакет с понятной стоимостью под свою поездку.'],
  ['Поможем подключиться', 'Понятные инструкции и помощь с настройкой eSIM.'],
  ['Установка за 1 минуту', 'Установите профиль по кнопке или QR-коду на совместимом устройстве.'],
  ['Раздача интернета', 'Подключайте другие устройства, если это разрешено выбранным тарифом.'],
];
export function HomeBenefits() {
  return <section className="shell home-section" id="benefits">
    <div className="home-heading centered"><h2>Почему выбирают LETO eSIM</h2><p>Всё необходимое для связи в путешествии — без лишних сложностей.</p></div>
    <Carousel label="Преимущества" className="home-benefits">
      {[0, 1, 2].map(page => <div className="home-benefit-pair" key={page}>
        {benefits.slice(page * 2, page * 2 + 2).map(([title, text], row) => {
          const i = page * 2 + row;
          return <article className={`home-benefit home-benefit-${i}`} key={title}>
            <Image src={`/images/leto/benefit-${i}.webp`} alt="" fill sizes="(max-width: 700px) 90vw, 33vw" />
            <div className="home-benefit-copy"><h3>{title}{i === 0 && <PaymentLogos />}</h3><p>{text}</p></div>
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
      <article className="home-step"><h3>2. Выберите страну и тариф</h3><p>Выберите направление, объём интернета и срок поездки.</p><Link className="leto-button" href="/countries">Выбрать тариф</Link>
        <div className="home-step-art"><div className="home-phone"><i /><Globe2 size={26} /><strong>Куда отправимся?</strong><span>Турция</span><span>Египет</span><span>Таиланд</span></div></div>
      </article>
      <article className="home-step"><h3>3. Установите eSIM</h3><p>Получите данные установки после оплаты и подготовки профиля.</p><Link className="leto-button" href="/help/installation">Подробная инструкция</Link>
        <div className="home-step-art"><div className="home-phone"><i /><Smartphone size={29} /><strong>Ваша eSIM</strong><span className="home-phone-status"><Check size={16} /> Готова к установке</span><Signal size={30} /></div></div>
      </article>
    </Carousel>
  </section>;
}
