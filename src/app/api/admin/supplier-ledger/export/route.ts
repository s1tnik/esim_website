import { z } from 'zod';
import { adminUser } from '@/lib/admin/http';
import { privateHeaders, jsonPrivate } from '@/lib/auth/http';
import { getDb } from '@/lib/db/client';
import { supplierLedgerReport } from '@/lib/supplier-ledger/report';
import { supplierLedgerWorkbook } from '@/lib/supplier-ledger/workbook';
import { supplierLedgerFailure } from '@/lib/supplier-ledger/http';
export async function GET(request: Request) {
  const user = await adminUser(); if (!user) return jsonPrivate({ message: 'Не найдено.' }, 404);
  const params = new URL(request.url).searchParams, account = z.uuid().safeParse(params.get('account'));
  if (!account.success || [...params.keys()].some(key => key !== 'account' || params.getAll(key).length !== 1)) return jsonPrivate({ message: 'Выберите счёт.' }, 400);
  try { const report = await supplierLedgerReport(getDb(), user.id, account.data, 1, 'export'), buffer = await supplierLedgerWorkbook(report); return new Response(new Uint8Array(buffer), { headers: { ...privateHeaders, 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="leto-supplier-ledger.xlsx"' } }); } catch (error) { return supplierLedgerFailure(error); }
}
