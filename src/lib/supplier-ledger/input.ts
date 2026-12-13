import { z } from 'zod';
const ref = (max: number) => z.string().trim().min(1).max(max).refine(value => !/[\x00-\x1f\x7f]/.test(value));
const amount = z.string().trim().min(1).max(28);
const common = { requestKey: z.uuid(), reference: ref(128), reason: z.string().trim().min(1).max(1000), occurredAt: z.iso.datetime() };
export const ledgerCommand = z.discriminatedUnion('action', [
  z.object({ action: z.literal('topup'), requestKey: z.uuid(), accountId: z.uuid(), amount, rubCost: amount }).strict(),
  z.object({ action: z.literal('create'), ...common, label: ref(160), supplier: ref(32), externalAccountId: ref(128), currency: z.string().regex(/^[A-Z]{3}$/), testMode: z.boolean(), amount, rubCost: amount.nullable(), estimated: z.boolean() }).strict(),
  z.object({ action: z.literal('entry'), ...common, accountId: z.uuid(), expectedSequence: z.number().int().min(1).max(2147483646), kind: z.enum(['TOPUP','PURCHASE','COMPENSATION','FEE','CREDIT','DEBIT','CHECK']), amount, rubCost: amount.nullable(), estimated: z.boolean(), operationId: z.uuid().nullable(), originalPurchaseId: z.uuid().nullable(), recordedPlanId: ref(128).nullable() }).strict(),
]);
