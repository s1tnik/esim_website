import { z } from 'zod';
import { adminUser } from '@/lib/admin/http';
import { checkOrigin, jsonPrivate, readAuthJson } from '@/lib/auth/http';
import { getDb } from '@/lib/db/client';
import { postSupplierLedger } from '@/lib/supplier-ledger/service';
import { supplierLedgerAccounts, supplierLedgerReport } from '@/lib/supplier-ledger/report';
import { supplierLedgerFailure } from '@/lib/supplier-ledger/http';
export async function GET(request: Request) {
  const user = await adminUser(); if (!user) return jsonPrivate({ message: 'Не найдено.' }, 404);
  const params = new URL(request.url).searchParams, account = params.get('account'), page = params.get('page') ?? '1';
  if ([...params.keys()].some(key => !['account','page'].includes(key) || params.getAll(key).length !== 1) || account && !z.uuid().safeParse(account).success || !/^[1-9]\d{0,3}$/.test(page)) return jsonPrivate({ message: 'Проверьте счёт и страницу.' }, 400);
  try { return jsonPrivate(account ? await supplierLedgerReport(getDb(), user.id, account, Number(page)) : { accounts: await supplierLedgerAccounts(getDb(), user.id) }); } catch (error) { return supplierLedgerFailure(error); }
}
export async function POST(request: Request) {
  if (!checkOrigin(request)) return jsonPrivate({ message: 'Запрос отклонён.' }, 403);
  const user = await adminUser(); if (!user) return jsonPrivate({ message: 'Не найдено.' }, 404);
  try { return jsonPrivate(await postSupplierLedger(getDb(), user.id, await readAuthJson(request, 16384)), 201); } catch (error) { return supplierLedgerFailure(error); }
}
