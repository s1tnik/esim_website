import { adminUser } from '@/lib/admin/http';
import { jsonPrivate, privateHeaders } from '@/lib/auth/http';
import { getDb } from '@/lib/db/client';
import { supplierExportRows, supplierQuery } from '@/lib/supplier/admin';
import { supplierWorkbook } from '@/lib/supplier/workbook';
import { supplierFailure } from '@/lib/supplier/http';
export async function GET(request: Request) {
  const user = await adminUser(); if (!user) return jsonPrivate({ message: 'Не найдено.' }, 404);
  const params = new URL(request.url).searchParams;
  if ([...params.keys()].some(key => !['q','state'].includes(key) || params.getAll(key).length !== 1)) return jsonPrivate({ message: 'Проверьте фильтры.' }, 400);
  const input = supplierQuery.safeParse(Object.fromEntries(params)); if (!input.success) return jsonPrivate({ message: 'Проверьте фильтры.' }, 400);
  try {
    const data = await supplierExportRows(getDb(), user.id, input.data);
    const buffer = await supplierWorkbook(data.rows, data.successful.finishedAt!);
    return new Response(new Uint8Array(buffer), { headers: { ...privateHeaders, 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="tsim-supplier-prices.xlsx"' } });
  } catch (error) { return supplierFailure(error); }
}
