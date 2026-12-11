import { categorySchema } from '@/lib/support/input';
import { z } from 'zod';
import { devicesPayloadSchema, duplicateDeviceModels } from '@/lib/devices/schema';
export const infoKeys = ['about', 'contacts', 'seller', 'offer', 'privacy', 'payment'] as const;
export type InfoContentKey = (typeof infoKeys)[number];
export const contentKey = z.enum(['faq', 'installation', 'compatibility', ...infoKeys]);
const text = (max: number) => z.string().trim().min(1).max(max).refine(value => !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value));
const id = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
export const requiredFaqIds: readonly string[] = ['what-is-esim', 'compatibility', 'installation', 'activation', 'main-sim', 'delivery', 'payment', 'connection', 'traffic', 'hotspot', 'calls', 'delete', 'refund'];
const url = z.string().url().max(2048).refine(value => { try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password && !/[\x00-\x20\x7f]/.test(value); } catch { return false; } });
export const contentPayload = z.discriminatedUnion('kind', [
  devicesPayloadSchema,
  z.object({ kind: z.literal('faq'), title: text(160), intro: text(2000), items: z.array(z.object({ id, question: text(300), answer: text(8000), featured: z.boolean(), category: categorySchema.optional() }).strict()).min(1).max(50) }).strict(),
  z.object({ kind: z.literal('article'), title: text(160), intro: text(2000), paragraphs: z.array(text(8000)).min(1).max(30) }).strict(),
  z.object({ kind: z.literal('guide'), title: text(160), intro: text(2000), sections: z.array(z.object({ id, heading: text(200), paragraphs: z.array(text(8000)).max(15), steps: z.array(text(2000)).max(30), link: z.object({ label: text(150), url }).strict().nullable() }).strict().refine(section => section.paragraphs.length + section.steps.length > 0)).min(1).max(20) }).strict(),
]).superRefine((value, context) => {
  if (value.kind === 'devices' && duplicateDeviceModels(value.groups)) context.addIssue({ code: 'custom', message: 'Модели и ID групп должны быть уникальны.' });
  const ids = value.kind === 'faq' ? value.items.map(item => item.id) : value.kind === 'guide' ? value.sections.map(section => section.id) : [];
  if (new Set(ids).size !== ids.length) context.addIssue({ code: 'custom', message: 'ID разделов должны быть уникальны.' });
  if (value.kind === 'faq') {
    if (requiredFaqIds.some(id => !ids.includes(id))) context.addIssue({ code: 'custom', message: 'Существующие вопросы нельзя удалять или менять их ID: на них ведут ссылки сайта.' });
    const featured = value.items.filter(item => item.featured).length;
    if (!featured || featured > 20) context.addIssue({ code: 'custom', message: 'Выберите от 1 до 20 вопросов для главной.' });
  }
  if (new TextEncoder().encode(JSON.stringify(value)).length > 96000) context.addIssue({ code: 'custom', message: 'Текст страницы слишком большой.' });
});
export type ContentPayload = z.infer<typeof contentPayload>;
export type ContentKey = z.infer<typeof contentKey>;
export const contentDefinitions = {
  faq: { label: 'Вопросы и ответы', path: '/help/faq', kind: 'faq' },
  installation: { label: 'Инструкция установки', path: '/help/installation', kind: 'guide' },
  compatibility: { label: 'Совместимые устройства', path: '/help/compatibility', kind: 'devices' },
  about: { label: 'О LETO eSIM', path: '/info/about', kind: 'article' },
  contacts: { label: 'Контакты', path: '/info/contacts', kind: 'article' },
  seller: { label: 'Реквизиты продавца', path: '/info/seller', kind: 'article' },
  offer: { label: 'Договор-оферта', path: '/info/offer', kind: 'article' },
  privacy: { label: 'Политика конфиденциальности', path: '/info/privacy', kind: 'article' },
  payment: { label: 'Оплата и возврат', path: '/info/payment', kind: 'article' },
} satisfies Record<ContentKey, { label: string; path: string; kind: 'faq' | 'guide' | 'article' | 'devices' }>;
export const contentCommand = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), key: contentKey, expectedRevision: z.number().int().nonnegative(), requestKey: z.uuid(), payload: contentPayload }).strict(),
  z.object({ action: z.literal('publish'), key: contentKey, expectedRevision: z.number().int().nonnegative(), requestKey: z.uuid(), versionId: z.uuid() }).strict(),
  z.object({ action: z.literal('rollback'), key: contentKey, expectedRevision: z.number().int().nonnegative(), requestKey: z.uuid(), versionId: z.uuid() }).strict(),
]);
