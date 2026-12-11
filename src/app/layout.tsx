import { publicFaq } from '@/lib/content/public';
import type { Metadata } from "next";
import { Header } from "@/components/site/header";
import { Footer } from "@/components/site/footer";
import { SupportDialog } from "@/components/site/support";
import "@fontsource-variable/noto-sans";
import { CompatibilityDialog } from "@/components/site/compatibility-dialog";
import "./globals.css";
import "./home.css";
import "./tariff.css";
export const metadata: Metadata = {
  title: {
    default: "LETO eSIM — интернет для путешествий",
    template: "%s | LETO eSIM",
  },
  description:
    "Выберите направление и тариф eSIM для путешествия. Установка, совместимость и помощь в одном месте.",
};
export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const faq = await publicFaq();
  const compatibility = faq.items.find(item => item.id === 'compatibility')!;
  return (
    <html lang="ru" data-scroll-behavior="smooth">
      <body>
        <div className="preview-bar">
          {process.env.CATALOG_MODE === "database"
            ? "Тестовая версия: реальные списания и выдача настоящих eSIM отключены"
            : "Предварительная версия: тарифы демонстрационные, оплата отключена"}
        </div>
        <Header />
        {children}
        <Footer />
        <SupportDialog faq={faq} enabled={process.env.SUPPORT_CHAT_MODE === "manual"} />
        <CompatibilityDialog faq={compatibility} />
      </body>
    </html>
  );
}
