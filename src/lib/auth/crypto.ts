import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

export const LINK_TTL_MS = 10 * 60 * 1000;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");
export const newToken = () => randomBytes(32).toString("hex");
export const normalizeEmail = (email: string) => email.trim().toLowerCase();
export const validToken = (token: string) => /^[a-f0-9]{64}$/.test(token);

// OWASP scrypt parameters: N=2^17, r=8, p=1. Never use SHA-256 alone for passwords.
function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      salt,
      64,
      { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key)),
    );
  });
}
export async function hashPassword(password: string) {
  if (password.length < 15 || password.length > 128)
    throw new Error("INVALID_PASSWORD_LENGTH");
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return `scrypt$131072$8$1$${salt.toString("hex")}$${key.toString("hex")}`;
}
export async function verifyPassword(password: string, stored: string | null) {
  // Missing users still perform the same expensive computation.
  const fallback = `scrypt$131072$8$1$${"00".repeat(16)}$${"00".repeat(64)}`;
  const parts = (stored ?? fallback).split("$");
  if (
    password.length > 128 ||
    parts.length !== 6 ||
    parts.slice(0, 4).join("$") !== "scrypt$131072$8$1" ||
    !/^[a-f0-9]{32}$/.test(parts[4]) ||
    !/^[a-f0-9]{128}$/.test(parts[5])
  )
    return false;
  const key = await derive(password, Buffer.from(parts[4], "hex"));
  return timingSafeEqual(key, Buffer.from(parts[5], "hex")) && stored !== null;
}
