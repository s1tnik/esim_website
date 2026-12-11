import { adminUser } from '@/lib/admin/http';
import { jsonPrivate } from '@/lib/auth/http';
import { getDb } from '@/lib/db/client';
import { financeReport } from '@/lib/finance/report';
import { financeFailure, reportQuery } from '@/lib/finance/http';
export async function GET(request: Request) {
  const user = await adminUser(); if (!user) return jsonPrivate({ message: 'Не найдено.' }, 404);
  try { return jsonPrivate(await financeReport(getDb(), user.id, reportQuery(request))); } catch (error) { return financeFailure(error); }
}
