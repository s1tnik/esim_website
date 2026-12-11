import { z } from 'zod';
export const pricingFields = {
  planId: z.uuid(), priceId: z.uuid(), email: z.string().trim().email().max(254),
  bonusPoints: z.number().int().min(0).max(20_000_000).optional(),
  couponCode: z.string().trim().max(64).optional(),
  expectedTotalMinor: z.number().int().positive().max(2_147_483_647).optional(),
};
