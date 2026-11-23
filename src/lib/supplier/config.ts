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
  try { url = new URL(env.TSIM_BASE_URL || 'https://api.tsimtech.com'); }
  catch { throw new Error('TSIM_BASE_URL должен быть HTTPS-адресом API'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('TSIM_BASE_URL должен быть HTTPS-адресом API без пути, пароля и параметров');
  }
  return { account, secret, baseUrl: url.origin, allowPurchases: env.TSIM_ALLOW_PURCHASES === 'true' };
}
