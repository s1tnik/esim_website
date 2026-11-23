import Link from "next/link";
import { Send, Mail } from "lucide-react";
import { Logo } from "./logo";
import { SupportButton } from "./support";
const columns = [
  {
    title: "eSIM",
    links: [
      ["Что такое eSIM?", "/help/faq#what-is-esim"],
      ["Совместимость телефона", "/help/compatibility"],
      ["Выбрать страну", "/countries"],
    ],
  },
  {
    title: "Помощь",
    links: [
      ["Как установить eSIM", "/help/installation"],
      ["Вопросы и ответы", "/help/faq"],
      ["Проблемы с подключением", "/help/faq#connection"],
      ["Найти купленную eSIM", "/login"],
    ],
  },
  {
    title: "Компания",
    links: [
      ["О нас", "/info/about"],
      ["Контакты", "/info/contacts"],
      ["Реквизиты продавца", "/info/seller"],
    ],
  },
  {
    title: "Информация",
    links: [
      ["Договор-оферта", "/info/offer"],
      ["Конфиденциальность", "/info/privacy"],
      ["Оплата и возврат", "/info/payment"],
    ],
  },
];
export function Footer() {
  return (
    <footer className="site-footer">
      <div className="shell">
        <div className="footer-columns">
          <div className="footer-brand">
            <Logo />
            <b>eSIM — просто и удобно.</b>
            <p>
              Открывайте новые места.
              <br />
              Оставайтесь на связи.
            </p>
          </div>
          {columns.map((col) => (
            <div key={col.title}>
              <h3>{col.title}</h3>
              {col.links.map(([text, href]) => (
                <Link key={href} href={href}>
                  {text}
                </Link>
              ))}
            </div>
          ))}
        </div>
        <div className="footer-services">
          <div>
            <span>Способы оплаты</span>
            <span className="payment-word">МИР</span>
            <span className="payment-word sbp">СБП</span>
          </div>
          <div>
            <span>Поддержка</span>
            <SupportButton className="contact-pill">
              <Send size={17} />
              Telegram
            </SupportButton>
            <SupportButton className="contact-pill">
              <Mail size={17} />
              Электронная почта
            </SupportButton>
          </div>
        </div>
        <div className="footer-bottom">
          <span>© 2026 LETO eSIM. Все права защищены.</span>
          <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">
            Геоданные: GeoNames · CC BY 4.0
          </a>
        </div>
      </div>
    </footer>
  );
}
