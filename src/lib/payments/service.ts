// Compatibility entry points for the explicit legacy harness. New routes use engine.ts and runtime.ts.
import type { PrismaClient } from '@/generated/prisma/client';
import type { BuyerAccess } from '@/lib/checkout/access';
import type { PaymentConfig } from './config';
import type { PaymentGateway, ProviderPayment } from './yookassa';
import { LegacyGateway, normalizeLegacy } from './gateways/legacy';
import * as engine from './engine';
export function startPayment(db: PrismaClient, access: BuyerAccess, orderId: string, config: PaymentConfig, gateway: PaymentGateway) {
  return engine.startPayment(db, access, orderId, new LegacyGateway(config, gateway));
}
export function applyPayment(db: PrismaClient, remote: ProviderPayment, config: PaymentConfig) {
  const unused: PaymentGateway = { create: async () => { throw new Error('UNUSED'); }, get: async () => { throw new Error('UNUSED'); } };
  return engine.applyPayment(db, normalizeLegacy(remote), new LegacyGateway(config, unused));
}
export function reconcileOrder(db: PrismaClient, access: BuyerAccess, orderId: string, config: PaymentConfig, gateway: PaymentGateway) {
  return engine.reconcileOrder(db, access, orderId, new LegacyGateway(config, gateway));
}
export function processWebhook(db: PrismaClient, gateway: PaymentGateway, config: PaymentConfig, id: string) {
  return engine.processWebhook(db, new LegacyGateway(config, gateway), id);
}
