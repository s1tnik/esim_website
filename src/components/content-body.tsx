import {InstallationGuide} from '@/components/site/installation-guide';
import {installationDevices} from '@/lib/content/installation';
import type { ContentPayload } from '@/lib/content/schema';
import { DeviceSearch } from '@/components/site/device-search';
import { FaqList } from '@/components/site/faq-list';
export function ContentBody({ content }: { content: ContentPayload }) {
  if (content.kind === 'devices') return <DeviceSearch content={content} />;
  if (content.kind === 'article') return <div className="reading-panel space-y-4 break-words">{content.paragraphs.map((text, index) => <p key={index} className="whitespace-pre-line">{text}</p>)}</div>;
  if (content.kind === 'faq') return <FaqList items={content.items} />;
  if(content.sections.length&&content.sections.every(section=>installationDevices.some(id=>id===section.id)))return <InstallationGuide sections={content.sections}/>;
  return <div className="guide-grid">{content.sections.map((section, index) => <section style={index >= 2 ? { gridColumn: '1 / -1' } : undefined} key={section.id} id={section.id} className="reading-panel break-words"><h2>{section.heading}</h2>{section.paragraphs.map((text, index) => <p className="whitespace-pre-line" key={index}>{text}</p>)}{section.steps.length > 0 && <ol>{section.steps.map((text, index) => <li className="whitespace-pre-line" key={index}>{text}</li>)}</ol>}{section.link && <a className="break-words" href={section.link.url} target="_blank" rel="noopener noreferrer">{section.link.label}</a>}</section>)}</div>;
}
