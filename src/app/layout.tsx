import type { Metadata } from "next";
import Script from "next/script";
import { Header } from "@/components/site/header";
import { Footer } from "@/components/site/footer";
import { SupportDialog } from "@/components/site/support";
import "@fontsource-variable/manrope";
import "./globals.css";
export const metadata: Metadata = {
  title: {
    default: "LETO eSIM — интернет для путешествий",
    template: "%s | LETO eSIM",
  },
  description:
    "Выберите направление и тариф eSIM для путешествия. Установка, совместимость и помощь в одном месте.",
};
const themeScript =
  "try{var t=localStorage.getItem('leto-theme');var d=t==='dark'||(!t&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);document.documentElement.style.colorScheme=d?'dark':'light'}catch(e){}";
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ru" data-scroll-behavior="smooth" suppressHydrationWarning>
      <body>
        <div className="preview-bar">
          {process.env.CATALOG_MODE === "database"
            ? "Тестовая версия: реальные списания и выдача eSIM отключены"
            : "Предварительная версия: тарифы демонстрационные, оплата отключена"}
        </div>
        <Header />
        {children}
        <Footer />
        <SupportDialog />
        <Script
          id="leto-theme"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: themeScript }}
        />
      </body>
    </html>
  );
}
