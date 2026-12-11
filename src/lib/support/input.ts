import { z } from 'zod';
export const categorySchema = z.enum(['ABOUT','PAYMENT','INSTALLATION','USAGE','TROUBLE','REFUND']);
const text = z.string().trim().min(1).max(2000).refine(value => !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value));
export const createSupportInput = z.object({ category: categorySchema, text: text.optional(), faqId: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/).optional(), orderId: z.uuid().optional(), orderItemId: z.uuid().optional(), requestKey: z.uuid() }).strict().refine(value => Boolean(value.text) !== Boolean(value.faqId) && (!value.orderItemId || Boolean(value.orderId)));
export const buyerSupportInput = z.discriminatedUnion('action', [
  z.object({action:z.literal('faq'),faqId:z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),requestKey:z.uuid()}).strict(),
  z.object({ action: z.literal('message'), text, requestKey: z.uuid() }).strict(),
  z.object({ action: z.enum(['transfer','helpful','close']), requestKey: z.uuid() }).strict(),
]);
export const staffSupportInput = z.object({ action: z.enum(['take','reply','note','wait','close','retain','release','review','pending','clearPending']), expectedRevision: z.number().int().positive(), requestKey: z.uuid(), text: text.optional(), messageId: z.uuid().optional(), reviewAt: z.iso.datetime().optional() }).strict();
const day = z.iso.date();
export const supportSettingsInput = z.object({ expectedRevision: z.number().int().nonnegative(), weekdays: z.array(z.number().int().min(0).max(6)).max(7).refine(a => new Set(a).size === a.length), exceptions: z.array(z.object({ date: day, working: z.boolean() }).strict()).max(100).refine(a => new Set(a.map(e=>e.date)).size === a.length), waitingDays: z.number().int().min(1).max(90) }).strict();
