import { adminUser } from '@/lib/admin/http';
import { jsonPrivate, privateHeaders } from '@/lib/auth/http';
import { getDb } from '@/lib/db/client';
import { financeReport } from '@/lib/finance/report';
import { financeWorkbook } from '@/lib/finance/workbook';
import { financeFailure, reportQuery } from '@/lib/finance/http';
export async function GET(request: Request) {
  const user = await adminUser(); if (!user) return jsonPrivate({ message: 'Не найдено.' }, 404);
  try {
    const report = await financeReport(getDb(), user.id, reportQuery(request), 'export');
    const buffer = await financeWorkbook(report);
    return new Response(new Uint8Array(buffer), { headers: { ...privateHeaders, 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="leto-finance-${report.filters.mode}-${report.filters.from}-${report.filters.to}.xlsx"` } });
  } catch (error) { return financeFailure(error); }
}
