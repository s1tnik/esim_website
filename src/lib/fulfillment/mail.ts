import 'server-only';
import QRCode from 'qrcode';
import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@/generated/prisma/client';
import { authConfig } from '@/lib/auth/config';
import { smtpTransport } from '@/lib/mail/transport';
import { credentialContext, type CredentialVault } from './credentials';
import { claimJob, completeJob, retryJob } from './queue';
export async function processEsimMail(db: PrismaClient, vault: CredentialVault, onlyItemId?: string) {
  const job = await claimJob(db, 'deliver.esim', onlyItemId);
  if (!job) return false;
  try {
    const item = await db.orderItem.findUnique({ where: { id: job.aggregateId }, include: { esim: true, order: true, refundItems: { where: { status: 'RESERVED' } }, deliveries: { where: { destination: 'email' } } } });
    if (!item || item.refundedAt || ['CANCELED', 'REFUNDED'].includes(item.order.status) || item.deliveries[0]?.status === 'SENT' || item.deliveries[0]?.status === 'CONFIRMED') { await completeJob(db, job); return true; }
    if (item.refundItems.length) { await retryJob(db, job, 'REFUND_PENDING', 60000); return true; }
    if (!item.esim || !item.order.buyerEmail || !item.order.buyerEmailVerifiedAt) throw new Error('MAIL_NOT_READY');
    const profile = vault.decrypt(item.esim.credentialsEncrypted, item.esim.encryptionKeyVersion, credentialContext(item.id, item.esim.supplier, item.esim.supplierAccountId));
    const origin = authConfig().origin, link = `${origin}/esims/${item.esim.id}`;
    await db.delivery.update({ where: { orderItemId_destination: { orderItemId: item.id, destination: 'email' } }, data: { attempts: { increment: 1 } } });
    let receiptId = `esim-${item.id}@${new URL(origin).hostname}`;
    if (process.env.AUTH_MAIL_MODE === 'file') {
      if (process.env.NODE_ENV === 'production' || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname)) throw new Error('DEV_MAIL_DISABLED');
      await mkdir('.local/mail', { recursive: true, mode: 0o700 });
      // Local mailbox is a delivery record, never a plaintext credential store.
      await writeFile(`.local/mail/${Date.now()}-${randomUUID()}.json`, JSON.stringify({ type: 'esim', to: item.order.buyerEmail, orderId: item.orderId, esimId: item.esim.id, link }), { mode: 0o600 });
    } else {
      const transport = smtpTransport();
      const testProfile = profile.mode !== 'tsim-production';
      const title = testProfile ? 'Ваша тестовая eSIM LETO' : 'Ваша eSIM LETO';
      const testNotice = testProfile ? 'Это тестовый профиль. Реальная связь не предоставляется.' : '';
      try {
        const escape = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
        const info = await transport.sendMail({
          from: process.env.SMTP_FROM, to: item.order.buyerEmail, subject: title, messageId: `<${receiptId}>`,
          text: `${item.planName}.
${testNotice}\n\nДанные установки: ${profile.lpa}\n${profile.iosInstallUrl ?? ''}\n${profile.androidInstallUrl ?? ''}\n\nОткрыть eSIM: ${link}\nИнструкция: ${origin}/help/installation`,
          html: `<h1>${title}</h1><p>${escape(item.planName)}</p>${testNotice ? `<p>${testNotice}</p>` : ''}<p>Откройте письмо на телефоне, на который устанавливаете eSIM.</p>${profile.iosInstallUrl ? `<p><a href="${escape(profile.iosInstallUrl)}">iPhone</a></p>` : ''}${profile.androidInstallUrl ? `<p><a href="${escape(profile.androidInstallUrl)}">Android</a></p>` : ''}<img src="cid:esim-qr" width="256" height="256" alt="QR eSIM" /><p><a href="${escape(link)}">Открыть eSIM</a></p><p><a href="${escape(origin)}/help/installation">Как установить eSIM</a></p>`,
          attachments: [{ filename: 'esim-qr.png', content: await QRCode.toBuffer(profile.lpa, { margin: 3, width: 512 }), cid: 'esim-qr', contentType: 'image/png' }],
        });
        if (!info.accepted?.length || info.rejected?.length) throw new Error('MAIL_REJECTED');
        receiptId = String(info.messageId ?? receiptId).slice(0, 128);
      } finally { transport.close(); }
    }
    await db.delivery.update({ where: { orderItemId_destination: { orderItemId: item.id, destination: 'email' } }, data: { status: 'SENT', sentAt: new Date(), externalReceiptId: receiptId, lastErrorCode: null } });
    await completeJob(db, job);
  } catch {
    await db.delivery.updateMany({ where: { orderItemId: job.aggregateId, destination: 'email', status: { notIn: ['SENT', 'CONFIRMED'] } }, data: { status: 'FAILED', lastErrorCode: 'MAIL_UNAVAILABLE' } });
    await retryJob(db, job, 'MAIL_UNAVAILABLE', 60_000);
  }
  return true;
}
