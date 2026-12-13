import 'server-only';
import { TsimClient } from '@/lib/supplier/tsim';
import { tsimSandboxConfig, tsimProductionConfig, tsimCatalogConfig, TSIM_PRODUCTION_URL, type TsimConfig } from '@/lib/supplier/config';
import type { FulfillmentSupplier, SupplierProfile } from './supplier';
import { MockSupplier } from './supplier';
import { credentialsSchema } from './credentials';
import { tsimPlanSchema } from '@/lib/supplier/catalog';
class TsimSupplier implements FulfillmentSupplier {
  readonly supplier = 'tsim';
  readonly accountId: string;
  protected client: TsimClient;
  constructor(protected readonly config: TsimConfig, private readonly profileMode: 'tsim-sandbox' | 'tsim-production') {
    this.accountId = config.account;
    this.client = new TsimClient(config);
  }
  async subscribe(itemId: string, planId: string) {
    const result = await this.client.subscribe({ planId, orderId: itemId });
    return { topupId: result.topup_id };
  }
  async reconcile(itemId: string, planId: string) {
    const result = await this.client.orderByReference(itemId, planId);
    if (this.profileMode === 'tsim-production' && result.channel_dataplan_id !== planId) throw new Error('WRONG_SUPPLIER_PLAN');
    if (result.channel_dataplan_id && result.channel_dataplan_id !== planId) throw new Error('WRONG_SUPPLIER_PLAN');
    return { topupId: result.topup_id };
  }
  async profile(topupId: string, planId: string): Promise<SupplierProfile | null> {
    const result = await this.client.orderDetail(topupId);
    if (this.profileMode === 'tsim-production' && result.channel_dataplan_id !== planId) throw new Error('WRONG_SUPPLIER_PLAN');
    if (result.topup_id !== topupId || (result.channel_dataplan_id && result.channel_dataplan_id !== planId)) throw new Error('WRONG_SUPPLIER_PLAN');
    if (!result.device_ids?.length || !result.lpa_str?.length) return null;
    if (result.device_ids.length !== 1 || result.lpa_str.length !== 1) throw new Error('AMBIGUOUS_SUPPLIER_PROFILE');
    const installUrl = (value: string | undefined, host: string) => {
      if (!value) return null;
      try { const url = new URL(value); return url.protocol === 'https:' && url.hostname === host && !url.username && !url.password ? url.href : null; }
      catch { return null; }
    };
    return { topupId, deviceId: result.device_ids[0], orderReference: typeof result.custom_order_no === 'string' ? result.custom_order_no : undefined, credentials: credentialsSchema.parse({ lpa: result.lpa_str[0], mode: this.profileMode, iosInstallUrl: installUrl(result.ios_esim_install_link?.[0], 'esimsetup.apple.com'), androidInstallUrl: installUrl(result.android_esim_install_link?.[0], 'esimsetup.android.com') }) };
  }
}
export class TsimSandboxSupplier extends TsimSupplier {
  constructor() { super(tsimSandboxConfig(), 'tsim-sandbox'); }
}
export class TsimProductionSupplier extends TsimSupplier {
  readonly purchaseEnvironment = 'production' as const;
  constructor() { super(tsimProductionConfig(), 'tsim-production'); }
  override async subscribe(itemId: string, planId: string) {
    if (!this.config.allowPurchases) throw new Error('PRODUCTION_PURCHASES_DISABLED');
    const plan = tsimPlanSchema.parse(await this.client.planInfo(planId));
    if (plan.channel_dataplan_id !== planId || plan.status !== '1' || plan.scheduled_activation) throw new Error('SUPPLIER_PLAN_NOT_PURCHASABLE');
    return super.subscribe(itemId, planId);
  }
}
export function fulfillmentSupplier(): FulfillmentSupplier {
  if (process.env.SUPPLIER_MODE === 'mock') return new MockSupplier();
  if (process.env.SUPPLIER_MODE === 'tsim-sandbox') return new TsimSandboxSupplier();
  // Current worker accepts test payments only. Never let a simulator payment fund real procurement.
  if (process.env.SUPPLIER_MODE === 'tsim-production') throw new Error('PRODUCTION_PAYMENT_PIPELINE_NOT_READY');
  throw new Error('SUPPLIER_DISABLED');
}

export function tsimOrderReader(accountId?: string): Pick<FulfillmentSupplier, 'accountId' | 'profile' | 'reconcile'> {
  const sources = [
    () => tsimProductionConfig({ ...process.env, TSIM_ALLOW_PURCHASES: 'false' }),
    () => tsimCatalogConfig(),
  ];
  for (const source of sources) {
    let config;
    try { config = source(); } catch { continue; }
    if (config.baseUrl === TSIM_PRODUCTION_URL && (!accountId || accountId === config.account)) {
      return new TsimSupplier({ ...config, allowPurchases: false }, 'tsim-production');
    }
  }
  throw new Error('SUPPLIER_READ_NOT_CONFIGURED');
}
