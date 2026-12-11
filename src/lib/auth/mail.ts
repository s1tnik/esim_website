import 'server-only';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { smtpTransport } from '@/lib/mail/transport';
import { authConfig } from './config';
async function sendMail(email: string, subject: string, text: string, local: Record<string, string>) {
  const { origin } = authConfig();
  if (process.env.AUTH_MAIL_MODE === 'file') {
    if (process.env.NODE_ENV === 'production' || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname)) throw new Error('DEV_MAIL_DISABLED');
    const directory = path.join(process.cwd(), '.local', 'mail');
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await writeFile(path.join(directory, `${Date.now()}-${randomUUID()}.json`), JSON.stringify({ to: email, ...local, expiresAt: new Date(Date.now() + 10 * 60_000).toISOString() }), { mode: 0o600 });
    return;
  }
  const transport = smtpTransport();
  try { await transport.sendMail({ from: process.env.SMTP_FROM, to: email, subject, text }); }
  finally { transport.close(); }
}
export async function sendLoginLink(email: string, token: string) {
  const link = `${authConfig().origin}/auth/confirm#token=${token}`;
  await sendMail(email, 'Вход в LETO eSIM', `Откройте ссылку и подтвердите вход:\n${link}\n\nСсылка действует 10 минут и используется один раз. Если вы не запрашивали вход, проигнорируйте письмо.`, { link });
}
export async function sendEmailCode(email: string, code: string) {
  await sendMail(email, 'Код подтверждения LETO eSIM', `Ваш код: ${code}\n\nКод действует 10 минут. Никому его не сообщайте. Если вы не запрашивали код, проигнорируйте письмо.`, { code });
}
