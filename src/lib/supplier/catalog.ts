import { z } from 'zod';

// Supplier amounts stay decimal strings. They are costs, never retail prices.
const amount = z.string().regex(/^\d{1,12}(?:\.\d{1,6})?$/);
const quantity = z.union([z.string().regex(/^\d{1,12}(?:\.\d{1,3})?$/), z.number().finite().nonnegative().max(1e12)])
  .transform(value => String(value)).pipe(z.string().regex(/^\d{1,12}(?:\.\d{1,3})?$/));
const flag = z.union([z.literal(0), z.literal(1)]).transform(value => value === 1);
export const tsimPlanSchema = z.object({
  channel_dataplan_id: z.string().regex(/^[a-f0-9]{32}$/),
  channel_dataplan_name: z.string().min(1).max(500),
  price: amount,
  currency: z.string().regex(/^[A-Z]{3}$/),
  status: z.enum(['0', '1']),
  day: z.number().int().positive().max(3650),
  data_allowance: quantity,
  is_daily: z.boolean(),
  day_data_allowance: quantity.optional(),
  can_query: flag,
  topup_support: flag,
  scheduled_activation: flag,
  time_zone: z.string().max(64),
  coverages: z.array(z.object({
    country_code: z.string().regex(/^[A-Z]{2}$/),
    // Operator shape beyond the empty array has not yet been verified.
    telecom_operator: z.array(z.unknown()),
  })).min(1).max(300),
});
export const tsimCatalogPageSchema = z.object({
  total: z.number().int().nonnegative(),
  per_page: z.union([z.string().regex(/^\d+$/), z.number().int()]).transform(Number).pipe(z.number().int().positive().max(1000)),
  current_page: z.number().int().positive(),
  last_page: z.number().int().nonnegative(),
  data: z.array(tsimPlanSchema).max(1000),
}).superRefine((page, ctx) => {
  const ids = page.data.map(plan => plan.channel_dataplan_id);
  if (new Set(ids).size !== ids.length) ctx.addIssue({ code: 'custom', message: 'DUPLICATE_SUPPLIER_PLAN' });
  if (page.data.length > page.per_page || page.data.length > page.total ||
      (page.total > 0 && (page.current_page > page.last_page || page.last_page !== Math.ceil(page.total / page.per_page)))) {
    ctx.addIssue({ code: 'custom', message: 'INVALID_SUPPLIER_PAGINATION' });
  }
  for (const plan of page.data) {
    if (new Set(plan.coverages.map(c => c.country_code)).size !== plan.coverages.length) {
      ctx.addIssue({ code: 'custom', message: 'DUPLICATE_COVERAGE' });
    }
  }
});
export type TsimCatalogPage = z.infer<typeof tsimCatalogPageSchema>;

export function parseTsimCatalogPage(value: unknown): TsimCatalogPage {
  return tsimCatalogPageSchema.parse(value);
}
