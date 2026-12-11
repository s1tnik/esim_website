import { adminUser } from '@/lib/admin/http';
import { jsonPrivate, checkOrigin, readAuthJson } from '@/lib/auth/http';
import { getDb } from '@/lib/db/client';
import { supplierReviewInput, reviewSupplierPrice } from '@/lib/supplier/admin';
import { supplierFailure } from '@/lib/supplier/http';
export async function POST(request: Request) {
  if (!checkOrigin(request)) return jsonPrivate({ message: 'Запрос отклонён.' }, 403);
  const user = await adminUser(); if (!user) return jsonPrivate({ message: 'Не найдено.' }, 404);
  const input = supplierReviewInput.safeParse(await readAuthJson(request)); if (!input.success) return jsonPrivate({ message: 'Проверьте параметры.' }, 400);
  try { return jsonPrivate(await reviewSupplierPrice(getDb(), user.id, input.data)); } catch (error) { return supplierFailure(error); }
}
