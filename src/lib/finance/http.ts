import { jsonPrivate } from '@/lib/auth/http';
import { FinanceError } from './filters';
export function reportQuery(request: Request) {
  const params = new URL(request.url).searchParams, result: Record<string, string> = {};
  for (const [key, value] of params) { if (!['from', 'to', 'mode', 'page'].includes(key) || params.getAll(key).length !== 1) throw new FinanceError('invalid_filter'); result[key] = value; }
  return result;
}
export function financeFailure(error: unknown) {
  if (error instanceof FinanceError) {
    if (error.kind === 'forbidden') return jsonPrivate({ message: 'Не найдено.' }, 404);
    if (error.kind === 'export_limit') return jsonPrivate({ message: 'В периоде больше 5 000 операций. Сократите период выгрузки; неполный файл не создан.' }, 413);
    return jsonPrivate({ message: 'Проверьте даты, режим и страницу. Период — не более 366 дней, даты включительно в UTC.' }, 400);
  }
  return jsonPrivate({ message: 'Не удалось построить отчёт. Повторите запрос позже.' }, 503);
}
