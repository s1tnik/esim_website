// Pure preparation only: no API calls, procurement or plaintext persistence.
import { z } from 'zod';
const id = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const line = z.object({ id, quantity: z.number().int().min(1).max(5000), codes: z.array(z.string().min(1).max(10000).refine(value => !/[\x00-\x1f\x7f]/.test(value))).min(1).max(5000), instruction: z.string().trim().min(1).max(10000), activateTill: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).strict();
const input = z.array(line).min(1).max(100);
export class DigitalGoodsError extends Error { constructor() { super('INVALID_DIGITAL_DELIVERY'); } }
export function prepareYandexDigitalGoods(raw: unknown, now = new Date()) {
  const parsed = input.safeParse(raw); if (!parsed.success) throw new DigitalGoodsError();
  const itemIds = new Set<number>(), codes = new Set<string>();
  const today = now.toISOString().slice(0, 10);
  return { items: parsed.data.map(item => {
    const date = new Date(`${item.activateTill}T00:00:00.000Z`);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== item.activateTill || item.activateTill < today || item.codes.length !== item.quantity || itemIds.has(item.id)) throw new DigitalGoodsError();
    itemIds.add(item.id);
    for (const code of item.codes) { if (codes.has(code)) throw new DigitalGoodsError(); codes.add(code); }
    // Plain text is valid slip content; escape customer-configured HTML rather than interpreting it.
    const slip = item.instruction.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
    if (slip.length > 10000) throw new DigitalGoodsError();
    return { id: item.id, codes: item.codes, slip, activate_till: item.activateTill };
  }) };
}
