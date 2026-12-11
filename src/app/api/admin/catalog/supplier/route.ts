import { z } from 'zod';
import { adminUser } from '@/lib/admin/http';
import { jsonPrivate, checkOrigin, readAuthJson } from '@/lib/auth/http';
import { getDb } from '@/lib/db/client';
import { supplierCatalogView, supplierQuery } from '@/lib/supplier/admin';
import { requestSupplierSync } from '@/lib/supplier/sync';
import { supplierFailure, supplierSyncSettings } from '@/lib/supplier/http';
export async function GET(request: Request) {
  const user = await adminUser(); if (!user) return jsonPrivate({ message: 'Не найдено.' }, 404);
  const params = new URL(request.url).searchParams;
  if ([...params.keys()].some(key => !['q','state','page'].includes(key) || params.getAll(key).length !== 1)) return jsonPrivate({ message: 'Проверьте фильтры.' }, 400);
  const input = supplierQuery.safeParse(Object.fromEntries(params)); if (!input.success) return jsonPrivate({ message: 'Проверьте фильтры.' }, 400);
  try { let enabled = false; try { supplierSyncSettings(); enabled = true; } catch {} return jsonPrivate({ ...await supplierCatalogView(getDb(), user.id, input.data), enabled }); } catch (error) { return supplierFailure(error); }
}
export async function POST(request: Request) {
  if (!checkOrigin(request)) return jsonPrivate({ message: 'Запрос отклонён.' }, 403);
  const user = await adminUser(); if (!user) return jsonPrivate({ message: 'Не найдено.' }, 404);
  const input = z.object({ requestKey: z.uuid() }).strict().safeParse(await readAuthJson(request));
  if (!input.success) return jsonPrivate({ message: 'Проверьте параметры.' }, 400);
  try { const settings = supplierSyncSettings(); return jsonPrivate(await requestSupplierSync(getDb(), user.id, input.data.requestKey, settings.account), 202); } catch (error) { return supplierFailure(error); }
}
