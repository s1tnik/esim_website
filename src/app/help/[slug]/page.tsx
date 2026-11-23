import Link from "next/link";
import { notFound } from "next/navigation";
import { FaqList } from "@/components/site/faq-list";
import { mainFaq, extraFaq } from "@/lib/site-content";
import { CompatibilityCheck } from "@/components/site/compatibility-check";
import { SupportButton } from "@/components/site/support";
const titles: Record<string, string> = {
  faq: "Вопросы и ответы",
  compatibility: "Совместим ли ваш телефон с eSIM?",
  installation: "Как установить eSIM",
};
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return { title: titles[slug] ?? "Помощь" };
}
export default async function HelpPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!titles[slug]) notFound();
  return (
    <main className="shell content-page reading-page">
      <span className="eyebrow">ПОМОЩЬ LETO eSIM</span>
      <h1>{titles[slug]}</h1>
      {slug === "faq" ? (
        <>
          <p className="page-intro">
            Ответы об установке, подключении и использовании eSIM.
          </p>
          <nav className="region-tabs" aria-label="Темы вопросов">
            <Link className="leto-button pale" href="#what-is-esim">
              Об eSIM
            </Link>
            <Link className="leto-button pale" href="#payment">
              Оплата
            </Link>
            <Link className="leto-button pale" href="#installation">
              Установка
            </Link>
            <Link className="leto-button pale" href="#traffic">
              Использование
            </Link>
            <Link className="leto-button pale" href="#refund">
              Возврат
            </Link>
          </nav>
          <FaqList items={[...mainFaq, ...extraFaq]} />
        </>
      ) : slug === "compatibility" ? (
        <>
          <p className="page-intro">
            Проверьте поддержку eSIM до выбора тарифа. Даже у одинаковых моделей
            возможности могут отличаться по регионам выпуска.
          </p>
          <CompatibilityCheck />
          <div className="reading-panel">
            <h2>Уточните у производителя</h2>
            <p>
              Apple указывает поддержку eSIM начиная с iPhone XS, XS Max и XR,
              при этом есть региональные исключения. Для Android список зависит
              от производителя и точной модели.
            </p>
            <div className="help-links">
              <a
                className="leto-button pale"
                href="https://support.apple.com/en-us/118669"
                target="_blank"
                rel="noreferrer"
              >
                Проверить iPhone у Apple
              </a>
              <a
                className="leto-button pale"
                href="https://support.google.com/pixelphone/answer/7086887?hl=ru"
                target="_blank"
                rel="noreferrer"
              >
                Проверить Google Pixel
              </a>
            </div>
            <p>
              Если устройство куплено у оператора, дополнительно проверьте,
              разрешено ли использование SIM других сетей.
            </p>
          </div>
        </>
      ) : (
        <>
          <p className="page-intro">
            Установите профиль при стабильном подключении к Wi-Fi. Условия
            начала действия пакета проверьте в выбранном тарифе.
          </p>
          <div className="guide-grid">
            <article className="reading-panel">
              <h2>На iPhone</h2>
              <ol>
                <li>Откройте «Настройки» → «Сотовая связь».</li>
                <li>Выберите «Добавить eSIM» → установку по QR-коду.</li>
                <li>
                  Отсканируйте код из вашего заказа или введите данные вручную.
                </li>
                <li>
                  Назначьте eSIM для сотовых данных и выполните инструкцию
                  тарифа.
                </li>
              </ol>
              <a
                href="https://support.apple.com/en-us/118669"
                target="_blank"
                rel="noreferrer"
              >
                Инструкция Apple
              </a>
            </article>
            <article className="reading-panel">
              <h2>На Android</h2>
              <ol>
                <li>
                  Откройте настройки сети и SIM-карт. Название раздела зависит
                  от телефона.
                </li>
                <li>Выберите добавление SIM или eSIM.</li>
                <li>Отсканируйте QR-код из заказа и подтвердите установку.</li>
                <li>
                  Выберите eSIM для мобильного интернета и выполните инструкцию
                  тарифа.
                </li>
              </ol>
              <a
                href="https://support.google.com/pixelphone/answer/7086887?hl=ru"
                target="_blank"
                rel="noreferrer"
              >
                Пример для Google Pixel
              </a>
            </article>
          </div>
          <div className="reading-panel">
            <h2>Перед подключением</h2>
            <p>
              Если QR-код открыт на этом же телефоне, используйте доступную
              ссылку установки или данные ручного ввода из заказа. Не удаляйте
              профиль без необходимости: повторная установка может не
              поддерживаться.
            </p>
            <Link href="/help/faq#activation">Когда активируется тариф?</Link>
          </div>
        </>
      )}
      <div className="help-links">
        <Link className="leto-button" href="/countries">
          Выбрать направление
        </Link>
        <SupportButton className="leto-button pale">
          Связаться с поддержкой
        </SupportButton>
      </div>
    </main>
  );
}
