import {FindEsimProvider} from "@/components/site/find-esim";
import {CookieNotice} from "@/components/site/cookie-notice";
import {getDb} from "@/lib/db/client";
import {readLoyaltyStateTx} from "@/lib/loyalty/ledger";
import {loyaltyTier} from "@/lib/pricing/quote";
import type {HeaderProfile} from "@/components/site/profile-menu";
import { currentUser } from "@/lib/auth/http";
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
import "./design.css";
import "./customer-corrections.css";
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
  const [faq, user] = await Promise.all([publicFaq(), currentUser()]);
  let profile:HeaderProfile|null=null;
  if(user){
    const db=getDb(),name=(await db.user.findUniqueOrThrow({where:{id:user.id},select:{name:true}})).name;
    profile={name,tier:null,points:null};
    try{const state=await db.$transaction(tx=>readLoyaltyStateTx(tx,user.id),{isolationLevel:'RepeatableRead'});profile={name,tier:loyaltyTier(state.lifetimeNetCashMinor).name,points:Math.max(0,state.availablePoints-state.debtPoints)};}catch{/* Keep account navigation available if the bonus summary cannot be read. */}
  }
  const compatibility = faq.items.find(item => item.id === 'compatibility')!;
  return (
    <html lang="ru" data-scroll-behavior="smooth">
      <body>
        <FindEsimProvider authenticated={Boolean(user)}>
        <div className="preview-bar">
          {process.env.CATALOG_PRICES_TEMPORARY === "true"
            ? "Предварительная витрина: цены временные, оплата отключена"
            : process.env.CATALOG_MODE === "database"
            ? "Тестовая версия: реальные списания и выдача настоящих eSIM отключены"
            : "Предварительная версия: тарифы демонстрационные, оплата отключена"}
        </div>
        <Header profile={profile} />
        {children}
        <CookieNotice /><Footer authenticated={Boolean(user)} />
        <SupportDialog faq={faq} enabled={process.env.SUPPORT_CHAT_MODE === "manual"} />
        <CompatibilityDialog faq={compatibility} />
        </FindEsimProvider>
      </body>
    </html>
  );
}
