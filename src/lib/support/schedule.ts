import { Temporal } from '@js-temporal/polyfill';
export type SupportSchedule = { weekdays: number[]; exceptions: {date: string; working: boolean}[] };
export function supportAvailability(schedule: SupportSchedule, now = new Date()) {
  const local = Temporal.Instant.fromEpochMilliseconds(now.getTime()).toZonedDateTimeISO('Europe/Moscow');
  const working = (day: Temporal.PlainDate) => schedule.exceptions.find(e => e.date === day.toString())?.working ?? schedule.weekdays.includes(day.dayOfWeek % 7);
  const today = local.toPlainDate();
  if (working(today) && local.hour >= 9 && local.hour < 19) return { open: true, nextOpening: null, message: 'Передали вопрос сотруднику. Ответ появится в этом чате. Если хотите, дополните обращение подробностями.' };
  for (let offset=0;offset<=370;offset++) { const day=today.add({days:offset}); if (working(day) && (offset>0 || local.hour<9)) return { open:false, nextOpening:day.toString(), message:`Сохранили обращение. Ближайшая смена поддержки — ${day.toString()}, с 09:00 до 19:00 по Москве. Ответ появится в этом чате. Начало смены не является обещанным временем ответа.` }; }
  return { open: false, nextOpening: null, message: 'Сохранили обращение. График поддержки пока не задан. Ответ появится в этом чате.' };
}
