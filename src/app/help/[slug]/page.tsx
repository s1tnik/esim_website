import Link from 'next/link';
import { notFound } from 'next/navigation';
import {FaqDirectory} from '@/components/site/faq-directory';
import { CompatibilityCheck } from '@/components/site/compatibility-check';
import { SupportButton } from '@/components/site/support';
import { ContentBody } from '@/components/content-body';
import { RichContent } from '@/components/rich-content';
import { publicContent } from '@/lib/content/public';
const titles: Record<string, string> = { faq: 'Вопросы и ответы', compatibility: 'Совместим ли ваш телефон с eSIM?', installation: 'Как установить eSIM' };
async function pageContent(slug: string) { return slug === 'faq' || slug === 'installation' || slug === 'compatibility' ? publicContent(slug) : null; }
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) { const { slug } = await params; const content = await pageContent(slug); return { title: content?.title ?? titles[slug] ?? 'Помощь' }; }
export default async function HelpPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params; if (!titles[slug]) notFound(); const content = await pageContent(slug);
  return <main className={`shell content-page help-page help-page-${slug}${slug==='compatibility'?' reading-page':''}`}><header className="help-page-heading"><h1>{slug==='faq'&&content?.title==='Вопросы и ответы'?'Помощь и ответы на вопросы':content?.title ?? titles[slug]}</h1>{content?.introHtml ? <RichContent html={content.introHtml} className="page-intro" /> : content?.intro && <p className="page-intro whitespace-pre-line">{content.intro}</p>}</header>{content ? <>{content.kind==='faq'?<FaqDirectory items={content.items}/>:<ContentBody content={content} />}{slug === 'compatibility' && <CompatibilityCheck />}{slug === 'installation' && <Link href="/help/faq#activation">Когда активируется тариф?</Link>}</> : null}
  <section className="help-contact-card help-page-contact"><div><h2>{slug==='installation'?'Нужна помощь?':'Не нашли ответ на свой вопрос?'}</h2><p>Напишите нам — поможем разобраться.</p></div><SupportButton className="leto-button">Открыть поддержку</SupportButton></section></main>;
}
