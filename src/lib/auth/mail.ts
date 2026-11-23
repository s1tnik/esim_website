import "server-only";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
import { authConfig } from "./config";

export async function sendLoginLink(email: string, token: string) {
  const { origin } = authConfig();
  // Fragments are not sent in HTTP requests or Referer headers.
  const link = `${origin}/auth/confirm#token=${token}`;
  if (process.env.AUTH_MAIL_MODE === "file") {
    if (
      process.env.NODE_ENV === "production" ||
      !["localhost", "127.0.0.1", "[::1]"].includes(new URL(origin).hostname)
    )
      throw new Error("DEV_MAIL_DISABLED");
    const directory = path.join(process.cwd(), ".local", "mail");
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await writeFile(
      path.join(directory, `${Date.now()}-${randomUUID()}.json`),
      JSON.stringify({
        to: email,
        link,
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      }),
      { mode: 0o600 },
    );
    return;
  }
  if (
    process.env.AUTH_MAIL_MODE !== "smtp" ||
    !process.env.SMTP_HOST ||
    !process.env.SMTP_FROM
  )
    throw new Error("MAIL_NOT_CONFIGURED");
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === "true",
    requireTLS:
      process.env.NODE_ENV === "production" &&
      process.env.SMTP_SECURE !== "true",
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
      : undefined,
    connectionTimeout: 10_000,
    socketTimeout: 15_000,
  });
  try {
    await transport.sendMail({
      from: process.env.SMTP_FROM,
      to: email,
      subject: "Вход в LETO eSIM",
      text: `Откройте ссылку и подтвердите вход:\n${link}\n\nСсылка действует 10 минут и используется один раз. Если вы не запрашивали вход, проигнорируйте письмо.`,
    });
  } finally {
    transport.close();
  }
}
