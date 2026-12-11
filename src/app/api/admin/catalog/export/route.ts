import { adminUser, catalogFailure } from '@/lib/admin/http';
import { exportRetailRows } from '@/lib/admin/catalog-service';
import { retailWorkbook } from '@/lib/admin/catalog-workbook';
import { getDb } from '@/lib/db/client';
import { jsonPrivate, privateHeaders } from '@/lib/auth/http';
export async function GET() {
  if (!await adminUser()) return jsonPrivate({ message: 'Нет доступа.' }, 404);
  try { const buffer = await retailWorkbook(await exportRetailRows(getDb())); return new Response(new Uint8Array(buffer), { headers: { ...privateHeaders, 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="leto-current-prices.xlsx"' } }); }
  catch (error) { return catalogFailure(error); }
}
