import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SupportButton } from '@/components/site/support';
import { ContentBody } from '@/components/content-body';
import { RichContent } from '@/components/rich-content';
import { publicContent } from '@/lib/content/public';
import { infoKeys, type InfoContentKey } from '@/lib/content/schema';
function infoKey(slug: string): InfoContentKey | null { return infoKeys.find(key => key === slug) ?? null; }
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const key = infoKey((await params).slug); return { title: key ? (await publicContent(key)).title : 'Информация' };
}
export default async function InfoPage({ params }: { params: Promise<{ slug: string }> }) {
  const key = infoKey((await params).slug); if (!key) notFound(); const page = await publicContent(key);
  return <main className="shell content-page reading-page"><span className="eyebrow">LETO eSIM</span><h1>{page.title}</h1>{page.introHtml ? <RichContent html={page.introHtml} className="page-intro" /> : page.intro && <p className="page-intro whitespace-pre-line">{page.intro}</p>}<ContentBody content={page} />{(key==='contacts'||key==='seller')&&<a href="mailto:info@esimleto.ru" className="leto-button pale mt-5">Написать на info@esimleto.ru</a>}<div className="help-links"><Link className="leto-button" href="/countries">Страны и тарифы</Link><SupportButton className="leto-button pale">Поддержка</SupportButton></div></main>;
}
