export const metadata = { title: 'Личный кабинет', robots: { index: false, follow: false } };
// Each page and its data endpoints check ownership. The page handles redirects so
// it can preserve its requested section; layouts do not receive searchParams.
export default function AccountLayout({children}:{children:React.ReactNode}) {return children;}
