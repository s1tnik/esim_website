import Link from "next/link";
import { notFound } from "next/navigation";
import { SupportButton } from "@/components/site/support";
const pages: Record<string, { title: string; intro: string; body: string }> = {
  about: {
    title: "О LETO eSIM",
    intro: "Больше путешествий. Меньше забот о связи.",
    body: "Мы создаём сервис туристических eSIM, чтобы выбрать интернет для поездки можно было заранее и без замены привычной SIM-карты. На сайте будут доступны тарифы по направлениям, инструкции по установке и личный кабинет. Сейчас LETO eSIM проходит этап подготовки: каталог и оплата работают в демонстрационном и тестовом режимах.",
  },
  contacts: {
    title: "Контакты",
    intro: "Здесь будут способы связи с командой LETO eSIM.",
    body: "Контакты Telegram, электронная почта и часы работы поддержки ещё не опубликованы. До запуска продаж мы добавим проверенные каналы связи и сведения о продавце.",
  },
  seller: {
    title: "Реквизиты продавца",
    intro: "Сведения о продавце готовятся к публикации.",
    body: "Юридическое наименование, регистрационные сведения, адрес и контакты будут размещены здесь до начала реальных продаж. Сейчас сайт работает в тестовом режиме.",
  },
  offer: {
    title: "Договор-оферта",
    intro: "Документ готовится к публикации.",
    body: "Окончательная оферта с условиями приобретения, выдачи и использования eSIM будет доступна до запуска реальных продаж. Текущая страница не является офертой.",
  },
  privacy: {
    title: "Политика конфиденциальности",
    intro: "Документ готовится к публикации.",
    body: "Здесь будут сведения об операторе персональных данных, целях и сроках обработки, используемых сервисах и порядке обращения. Окончательный документ должен быть утверждён до запуска сервиса.",
  },
  payment: {
    title: "Оплата и возврат",
    intro: "Информация для покупателей LETO eSIM.",
    body: "Сейчас доступны только тестовые платежи без реального списания денег. При запуске предусмотрена оплата через ЮKassa. Доступные способы будут показаны на платёжной странице. Утверждённые условия возврата, сроки и контакты для обращения будут опубликованы до начала продаж.",
  },
};
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return { title: pages[slug]?.title ?? "Информация" };
}
export default async function InfoPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const page = pages[slug];
  if (!page) notFound();
  return (
    <main className="shell content-page reading-page">
      <span className="eyebrow">LETO eSIM</span>
      <h1>{page.title}</h1>
      <p className="page-intro">{page.intro}</p>
      <div className="reading-panel">
        <p>{page.body}</p>
      </div>
      <div className="help-links">
        <Link className="leto-button" href="/countries">
          Страны и тарифы
        </Link>
        <SupportButton className="leto-button pale">Поддержка</SupportButton>
      </div>
    </main>
  );
}
