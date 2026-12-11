import { z } from 'zod';
import { buyerAccess } from '@/lib/checkout/http';
import { getDb } from '@/lib/db/client';
import { checkOrigin, readAuthJson, jsonPrivate } from '@/lib/auth/http';
import { buyerRefundClaims } from '@/lib/refund-claims/read';
import { createRefundClaim } from '@/lib/refund-claims/service';
import { claimFailure } from '@/lib/refund-claims/http';
export async function GET(_request: Request, { params }: { params: Promise<{id: string}> }) {
  const { id } = await params; if (!z.uuid().safeParse(id).success) return jsonPrivate({ message: 'Не найдено.' }, 404);
  try { const { access } = await buyerAccess(); return jsonPrivate(await buyerRefundClaims(getDb(), access, id)); } catch (error) { return claimFailure(error); }
}
export async function POST(request: Request, { params }: { params: Promise<{id: string}> }) {
  if (!checkOrigin(request)) return jsonPrivate({ message: 'Запрос отклонён.' }, 403);
  const { id } = await params; if (!z.uuid().safeParse(id).success) return jsonPrivate({ message: 'Не найдено.' }, 404);
  try { const { access } = await buyerAccess(); return jsonPrivate(await createRefundClaim(getDb(), { kind: 'buyer', access }, id, await readAuthJson(request, 16384)), 201); } catch (error) { return claimFailure(error); }
}
