import { currentUser, jsonPrivate } from '@/lib/auth/http';
import { getDb } from '@/lib/db/client';
import { loyaltyAccount } from '@/lib/loyalty/account';
export async function GET() {
  const user = await currentUser(); if (!user) return jsonPrivate({ message: 'Войдите в аккаунт.' }, 401);
  return jsonPrivate(await loyaltyAccount(getDb(), user.id));
}
