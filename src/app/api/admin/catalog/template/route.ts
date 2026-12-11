import { adminUser } from '@/lib/admin/http';
import { retailWorkbook } from '@/lib/admin/catalog-workbook';
import { jsonPrivate, privateHeaders } from '@/lib/auth/http';
export async function GET() {
  if (!await adminUser()) return jsonPrivate({ message: 'Нет доступа.' }, 404);
  const buffer = await retailWorkbook();
  return new Response(new Uint8Array(buffer), { headers: { ...privateHeaders, 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="leto-prices-template.xlsx"' } });
}
