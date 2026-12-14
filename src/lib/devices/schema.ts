import { z } from 'zod';
import { richTextSchema } from '@/lib/content/rich-text';
const text = z.string().trim().min(1).refine(value => !/[\x00-\x1f\x7f]/.test(value));
export const deviceStatus = z.enum(['LISTED', 'CHECK', 'UNSUPPORTED']);
const source = z.object({
  label: text,
  url: z.string().url().max(2048).refine(value => {
    try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password && ['support.apple.com', 'support.google.com', 'www.samsung.com', 'support-cacyber.samsung.com'].includes(url.hostname); } catch { return false; }
  }),
  checkedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => { const date = new Date(value); return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value; }),
}).strict();
export function normalizeModel(value: string) {
  return value.toLowerCase().normalize('NFKC').replace(/айфон/g, 'iphone').replace(/пиксель/g, 'pixel').replace(/самсунг/g, 'samsung').replace(/галакси/g, 'galaxy').replace(/эппл/g, 'apple').replace(/плюс/g, 'plus').replace(/\+/g, 'plus').replace(/\b(apple|samsung|google)\b/g, '').replace(/[^a-z0-9а-я]/g, '');
}
export const deviceGroupSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
  brand: text,
  hidden: z.boolean().optional(),
  models: z.array(text).min(1).max(80),
  note: z.string().trim().min(1),
  noteHtml: richTextSchema,
  regions: z.object({ china: deviceStatus, hkmo: deviceStatus, japan: deviceStatus, other: deviceStatus }).strict(),
  sources: z.array(source).min(1).max(3),
}).strict();
export const devicesPayloadSchema = z.object({
  kind: z.literal('devices'), title: text, intro: z.string().trim().min(1), introHtml: richTextSchema, introHidden: z.boolean().optional(), groups: z.array(deviceGroupSchema).min(1).max(100),
}).strict();
export type DevicesPayload = z.infer<typeof devicesPayloadSchema>;
export type DeviceGroup = z.infer<typeof deviceGroupSchema>;
export type DeviceRegion = keyof DeviceGroup['regions'] | 'unknown';
export function duplicateDeviceModels(groups: DeviceGroup[]) {
  const models = groups.flatMap(group => group.models.map(model => normalizeModel(group.brand + ' ' + model)));
  return new Set(models).size !== models.length || new Set(groups.map(group => group.id)).size !== groups.length;
}
export function deviceVerdict(group: DeviceGroup, region: DeviceRegion, lock: 'unlocked' | 'locked' | 'unknown') {
  const allUnsupported = Object.values(group.regions).every(status => status === 'UNSUPPORTED');
  if (allUnsupported || (region !== 'unknown' && group.regions[region] === 'UNSUPPORTED')) return { status: 'UNSUPPORTED', message: 'Для выбранного варианта поддержка eSIM не заявлена.' } as const;
  if (lock === 'locked') return { status: 'CHECK', message: 'Сначала снимите блокировку оператора: она может мешать работе eSIM других сетей.' } as const;
  if (region === 'unknown') return { status: 'CHECK', message: 'Уточните регион продажи устройства. Страна поездки здесь не подходит.' } as const;
  if (lock === 'unknown') return { status: 'CHECK', message: 'Проверьте отсутствие блокировки оператором и наличие пункта «Добавить eSIM» в настройках.' } as const;
  return group.regions[region] === 'LISTED'
    ? { status: 'LISTED', message: 'Модель есть в списке производителя. Перед покупкой проверьте точную модификацию, прошивку и пункт «Добавить eSIM».' } as const
    : { status: 'CHECK', message: 'Нужна проверка точной модификации устройства у производителя.' } as const;
}
export function searchDevices(groups: DeviceGroup[], query: string, brand = '') {
  const needle = normalizeModel(query);
  return groups.flatMap(group => group.models.map(model => ({ group, model })))
    .filter(row => (!brand || row.group.brand === brand) && (!needle || normalizeModel(row.group.brand + ' ' + row.model).includes(needle)))
    .sort((a, b) => {
      const aExact = normalizeModel(a.model) === needle, bExact = normalizeModel(b.model) === needle;
      return Number(bExact) - Number(aExact) || a.model.localeCompare(b.model, 'ru', { numeric: true });
    });
}
