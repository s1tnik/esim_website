import { z } from 'zod';
const category = z.enum(['TECHNICAL','NOT_NEEDED','WRONG_PLAN','OTHER']);
const text = z.string().trim().min(1).max(2000);
export const buyerClaimInput = z.object({ orderItemId: z.uuid(), category, reason: text, requestKey: z.uuid() }).strict();
export const staffClaimInput = buyerClaimInput.extend({ orderId: z.uuid(), firstContactAt: z.iso.datetime() }).strict();
export const claimChangeInput = z.object({ id: z.uuid(), expectedRevision: z.number().int().positive(), action: z.enum(['review','note','approve','reject','fund','reopen']), message: z.string().trim().max(2000), requestKey: z.uuid() }).strict();
