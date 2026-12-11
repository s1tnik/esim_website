import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { z } from 'zod';
const installUrl = (host: string) => z.string().url().refine(value => { const url = new URL(value); return url.protocol === 'https:' && url.hostname === host && !url.username && !url.password; });
export const credentialsSchema = z.object({
  lpa: z.string().regex(/^LPA:1\$[^$\s]+\$.+/).max(8192),
  iosInstallUrl: installUrl('esimsetup.apple.com').nullable(), androidInstallUrl: installUrl('esimsetup.android.com').nullable(),
  mode: z.enum(['mock', 'tsim-sandbox', 'tsim-production']),
}).strict();
export type Credentials = z.infer<typeof credentialsSchema>;
export class CredentialVault {
  constructor(private keys: Record<string, Buffer>, readonly version: string) {
    if (!/^[\w.-]{1,64}$/.test(version) || keys[version]?.length !== 32 || Object.values(keys).some(key => key.length !== 32)) throw new Error('ENCRYPTION_NOT_CONFIGURED');
  }
  encrypt(value: Credentials, context: string) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.keys[this.version], iv);
    cipher.setAAD(Buffer.from(context));
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(credentialsSchema.parse(value))), cipher.final()]);
    return { bytes: Buffer.concat([Buffer.from([1]), iv, cipher.getAuthTag(), encrypted]), version: this.version };
  }
  decrypt(bytes: Uint8Array, version: string, context: string): Credentials {
    const buffer = Buffer.from(bytes), key = this.keys[version];
    if (!key || buffer.length < 30 || buffer[0] !== 1) throw new Error('CREDENTIALS_UNAVAILABLE');
    const decipher = createDecipheriv('aes-256-gcm', key, buffer.subarray(1, 13));
    decipher.setAAD(Buffer.from(context)); decipher.setAuthTag(buffer.subarray(13, 29));
    return credentialsSchema.parse(JSON.parse(Buffer.concat([decipher.update(buffer.subarray(29)), decipher.final()]).toString()));
  }
}
export function credentialVault() {
  try {
    const version = process.env.ESIM_ENCRYPTION_KEY_VERSION ?? 'v1';
    const raw: Record<string, string> = process.env.ESIM_ENCRYPTION_KEYRING ? JSON.parse(process.env.ESIM_ENCRYPTION_KEYRING) : {};
    if (process.env.ESIM_ENCRYPTION_KEY) raw[version] = process.env.ESIM_ENCRYPTION_KEY;
    return new CredentialVault(Object.fromEntries(Object.entries(raw).map(([v, key]) => [v, Buffer.from(key, 'base64')])), version);
  } catch { throw new Error('ENCRYPTION_NOT_CONFIGURED'); }
}
export const credentialContext = (itemId: string, supplier: string, accountId: string) => JSON.stringify(['esim', itemId, supplier, accountId]);
