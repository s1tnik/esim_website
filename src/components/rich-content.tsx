import { sanitizeContentHtml } from '@/lib/content/rich-text';

export function RichContent({ html, className }: { html: string; className?: string }) {
  return <div className={['rich-content', className].filter(Boolean).join(' ')}
    dangerouslySetInnerHTML={{ __html: sanitizeContentHtml(html) }} />;
}
