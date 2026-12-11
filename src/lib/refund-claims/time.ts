import { Temporal } from '@js-temporal/polyfill';
export function configuredShopTimeZone(env: Record<string, string | undefined> = process.env) {
  const zone = env.SHOP_TIME_ZONE;
  try { if (!zone || /^[+-]/.test(zone)) return null; Temporal.Now.instant().toZonedDateTimeISO(zone); return zone; } catch { return null; }
}
// Purchase date is day zero; days after it end at the start of calendar day days+1.
export function calendarDeadline(start: Date, days: number, timeZone: string) {
  const local = Temporal.Instant.fromEpochMilliseconds(start.getTime()).toZonedDateTimeISO(timeZone);
  return new Date(local.toPlainDate().add({ days: days + 1 }).toZonedDateTime(timeZone).startOfDay().epochMilliseconds);
}
