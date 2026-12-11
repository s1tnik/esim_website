import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CompatibilityCheck } from '@/components/site/compatibility-check';
import { SupportButton } from '@/components/site/support';
import { ContentBody } from '@/components/content-body';
import { publicContent } from '@/lib/content/public';
const titles: Record<string, string> = { faq: 'Вопросы и ответы', compatibility: 'Совместим ли ваш телефон с eSIM?', installation: 'Как установить eSIM' };
async function pageContent(slug: string) { return slug === 'faq' || slug === 'installation' || slug === 'compatibility' ? publicContent(slug) : null; }
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) { const { slug } = await params; const content = await pageContent(slug); return { title: content?.title ?? titles[slug] ?? 'Помощь' }; }
export default async function HelpPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params; if (!titles[slug]) notFound(); const content = await pageContent(slug);
  return <main className="shell content-page reading-page"><span className="eyebrow">ПОМОЩЬ LETO eSIM</span><h1>{content?.title ?? titles[slug]}</h1>{content ? <><p className="page-intro whitespace-pre-line">{content.intro}</p>{slug === 'faq' && <nav className="region-tabs" aria-label="Темы вопросов"><Link className="leto-button pale" href="#what-is-esim">Об eSIM</Link><Link className="leto-button pale" href="#payment">Оплата</Link><Link className="leto-button pale" href="#installation">Установка</Link><Link className="leto-button pale" href="#traffic">Использование</Link><Link className="leto-button pale" href="#refund">Возврат</Link></nav>}<ContentBody content={content} />{slug === 'compatibility' && <CompatibilityCheck />}{slug === 'installation' && <Link href="/help/faq#activation">Когда активируется тариф?</Link>}</> : null}
  <div className="help-links"><Link className="leto-button" href="/countries">Выбрать направление</Link><SupportButton className="leto-button pale">Связаться с поддержкой</SupportButton></div></main>;
}
