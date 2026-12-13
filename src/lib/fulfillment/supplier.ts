import type { Credentials } from './credentials';
export type SupplierProfile = { topupId: string; deviceId: string; orderReference?: string; credentials: Credentials };
export interface FulfillmentSupplier {
  readonly purchaseEnvironment?: 'production';
  readonly supplier: string;
  readonly accountId: string;
  subscribe(itemId: string, planId: string): Promise<{ topupId: string }>;
  profile(topupId: string, planId: string): Promise<SupplierProfile | null>;
  reconcile(itemId: string, planId: string): Promise<{ topupId: string } | null>;
}
export class MockSupplier implements FulfillmentSupplier {
  readonly supplier = 'mock';
  readonly accountId = 'local-simulator';
  async subscribe(itemId: string) { return { topupId: `mock-${itemId}` }; }
  async reconcile(itemId: string) { return this.subscribe(itemId); }
  async profile(topupId: string): Promise<SupplierProfile> {
    return { topupId, deviceId: `${topupId}-device`, credentials: { lpa: `LPA:1$mock.invalid$${topupId}`, iosInstallUrl: null, androidInstallUrl: null, mode: 'mock' } };
  }
}
