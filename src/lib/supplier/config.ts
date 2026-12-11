export const TSIM_SANDBOX_URL = 'https://api.tsimtech.top';
export const TSIM_PRODUCTION_URL = 'https://api.tsimtech.com';
export type TsimConfig = {
  account: string;
  secret: string;
  baseUrl: string;
  allowPurchases: boolean;
};

export function tsimConfig(env: Record<string, string | undefined> = process.env): TsimConfig {
  const account = env.TSIM_ACCOUNT?.trim();
  const secret = env.TSIM_SECRET?.trim();
  if (!account || !secret) throw new Error('Заполните TSIM_ACCOUNT и TSIM_SECRET в .env.local');
  let url: URL;
  try { url = new URL(env.TSIM_BASE_URL || TSIM_SANDBOX_URL); }
  catch { throw new Error('TSIM_BASE_URL должен быть HTTPS-адресом API'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('TSIM_BASE_URL должен быть HTTPS-адресом API без пути, пароля и параметров');
  }
  return { account, secret, baseUrl: url.origin, allowPurchases: env.TSIM_ALLOW_PURCHASES === 'true' };
}

export function tsimSandboxConfig(env: Record<string, string | undefined> = process.env): TsimConfig {
  const config = tsimConfig(env);
  if (config.baseUrl !== TSIM_SANDBOX_URL) throw new Error('SANDBOX_HOST_REQUIRED');
  if (env.TSIM_SANDBOX_CONFIRMED !== 'true' || !config.allowPurchases) throw new Error('SANDBOX_NOT_CONFIRMED');
  return config;
}

export function tsimCatalogConfig(env: Record<string, string | undefined> = process.env): TsimConfig {
  if (!env.TSIM_CATALOG_ACCOUNT?.trim() || !env.TSIM_CATALOG_SECRET?.trim()) throw new Error('Заполните TSIM_CATALOG_ACCOUNT и TSIM_CATALOG_SECRET в .env.local');
  return { ...tsimConfig({ TSIM_BASE_URL: env.TSIM_CATALOG_BASE_URL || TSIM_PRODUCTION_URL,
    TSIM_ACCOUNT: env.TSIM_CATALOG_ACCOUNT, TSIM_SECRET: env.TSIM_CATALOG_SECRET }), allowPurchases: false };
}

export function tsimProductionConfig(env: Record<string, string | undefined> = process.env): TsimConfig {
  const config = tsimConfig(env);
  if (config.baseUrl !== TSIM_PRODUCTION_URL) throw new Error('PRODUCTION_HOST_REQUIRED');
  if (config.allowPurchases && env.TSIM_PRODUCTION_PURCHASES_CONFIRMED !== 'true') throw new Error('PRODUCTION_PURCHASES_NOT_CONFIRMED');
  return config;
}
