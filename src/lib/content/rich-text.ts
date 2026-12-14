import sanitizeHtml from 'sanitize-html';
import { z } from 'zod';

export function isContentLink(href: string) {
  if (!href || /[\s\x00-\x1f\x7f\\]/.test(href)) return false;
  if (href.startsWith('#') || (href.startsWith('/') && !href.startsWith('//'))) return true;
  const url = URL.parse(href);
  return Boolean(url && (url.protocol === 'https:' || url.protocol === 'mailto:' || url.protocol === 'tel:') &&
    !url.username && !url.password);
}

export function sanitizeContentHtml(html: string) {
  return sanitizeHtml(html, {
    allowedTags: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote', 'a', 'code'],
    allowedAttributes: { a: ['href'], ol: ['start'] },
    allowedSchemes: ['https', 'mailto', 'tel'],
    allowProtocolRelative: false,
    transformTags: {
      a: (tagName, attributes) => {
        const attribs: Record<string, string> = {};
        if (isContentLink(attributes.href)) attribs.href = attributes.href;
        return { tagName, attribs };
      },
    },
  });
}

export const richTextSchema = z.string().transform(sanitizeContentHtml).optional();

export function plainTextHtml(text: string) {
  const escaped = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return escaped.split(/\r?\n\r?\n/).map(paragraph => `<p>${paragraph.replace(/\r?\n/g, '<br>')}</p>`).join('');
}
