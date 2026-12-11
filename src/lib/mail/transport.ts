import 'server-only';
import nodemailer from 'nodemailer';
export function smtpTransport() {
  if (process.env.AUTH_MAIL_MODE !== 'smtp' || !process.env.SMTP_HOST || !process.env.SMTP_FROM) throw new Error('MAIL_NOT_CONFIGURED');
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT ?? 587), secure: process.env.SMTP_SECURE === 'true',
    requireTLS: process.env.NODE_ENV === 'production' && process.env.SMTP_SECURE !== 'true',
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
    connectionTimeout: 10_000, socketTimeout: 15_000,
  });
}
