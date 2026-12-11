import 'server-only';
import { cache } from 'react';
import { connection } from 'next/server';
import { getDb } from '@/lib/db/client';
import { defaultContent } from './defaults';
import { publishedContent } from './service';
import type { ContentKey } from './schema';
export const publicContent = cache(async (key: ContentKey) => {
  await connection();
  // Without a configured database the bundled texts remain usable. A configured DB failure is not a silent rollback.
  return process.env.DATABASE_URL ? publishedContent(getDb(), key) : defaultContent(key);
});
export async function publicFaq() { const content = await publicContent('faq'); if (content.kind !== 'faq') throw new Error('INVALID_PUBLISHED_FAQ'); return content; }
