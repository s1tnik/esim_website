export class FinanceError extends Error {
  constructor(readonly kind: 'forbidden' | 'invalid_filter' | 'export_limit') { super(kind); }
}
export function financeFilters(raw: Record<string, string | undefined>, now = new Date()) {
  const until = now.toISOString().slice(0, 10), start = new Date(`${until}T00:00:00Z`); start.setUTCDate(start.getUTCDate() - 29);
  const from = raw.from ?? start.toISOString().slice(0, 10), to = raw.to ?? until, mode = raw.mode ?? 'live', pageText = raw.page ?? '1';
  if ((raw.from === undefined) !== (raw.to === undefined) || !['live', 'test'].includes(mode) || !/^[1-9]\d{0,3}$/.test(pageText)) throw new FinanceError('invalid_filter');
  const date = (value: string) => {
    if (!/^20\d{2}-\d{2}-\d{2}$/.test(value)) throw new FinanceError('invalid_filter');
    const parsed = new Date(`${value}T00:00:00Z`); if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw new FinanceError('invalid_filter'); return parsed;
  };
  const fromDate = date(from), lastDate = date(to), endDate = new Date(lastDate.getTime() + 86400000);
  if (endDate <= fromDate || endDate.getTime() - fromDate.getTime() > 366 * 86400000) throw new FinanceError('invalid_filter');
  return { from, to, mode: mode as 'live' | 'test', page: Number(pageText), fromDate, endDate, testMode: mode === 'test' };
}
export function formatMinor(value: string) {
  const amount = BigInt(value), absolute = amount < 0n ? -amount : amount;
  return `${amount < 0n ? '−' : ''}${new Intl.NumberFormat('ru-RU').format(absolute / 100n)},${String(absolute % 100n).padStart(2, '0')}`;
}
