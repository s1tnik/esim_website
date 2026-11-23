import { createHmac, randomBytes } from 'node:crypto';

export function signTsim(account: string, secret: string, nonce: string, timestamp: string) {
  return createHmac('sha256', secret).update(account + nonce + timestamp).digest('hex');
}

export function tsimHeaders(account: string, secret: string) {
  const nonce = randomBytes(16).toString('hex');
  const timestamp = Math.floor(Date.now() / 1000).toString();
  return {
    'Content-Type': 'application/json',
    'TSIM-ACCOUNT': account,
    'TSIM-NONCE': nonce,
    'TSIM-TIMESTAMP': timestamp,
    'TSIM-SIGN': signTsim(account, secret, nonce, timestamp),
  };
}
