import 'server-only';
import { PaymentError, paymentConfig } from './config';
import type { Gateway } from './contracts';
import { LegacyGateway } from './gateways/legacy';
import { MockGateway, mockConfig } from './gateways/mock';
import { YookassaClient } from './yookassa';
export function paymentGateway(): Gateway {
  if (process.env.PAYMENT_PROVIDER === 'mock') return new MockGateway(mockConfig());
  if (process.env.PAYMENT_PROVIDER === 'yookassa-test') { const config = paymentConfig(); return new LegacyGateway(config, new YookassaClient(config)); }
  // Ozon requires its actual merchant API contract and credentials. Never fall back to another provider.
  throw new PaymentError('not_configured');
}
export function paymentsAvailable() { try { paymentGateway(); return true; } catch { return false; } }
