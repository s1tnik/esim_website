import ExcelJS from 'exceljs';
import geography from '@/data/countries.json' with { type: 'json' };
export const MAX_WORKBOOK_BYTES = 2 * 1024 * 1024;
export const headers = ['Код LETO', 'Поставщик', 'Код поставщика', 'Страны', 'Название', 'Описание', 'Дни', 'ГБ', 'В день', 'Безлимит', 'Цена ₽', 'В продаже', 'Операторы', 'Сети', 'Дней на активацию', 'Раздача', 'ГБ в день на полной скорости', 'Скорость после квоты', 'Единица скорости'];
export type RetailRow = {
  letoCode: string; supplier: string; supplierPlanId: string; coverages: { code: string; operators: string[] }[];
  name: string; description: string | null; durationDays: number; dataAllowanceMb: string | null;
  isDaily: boolean; unlimited: boolean; amountMinor: number; published: boolean; networkTypes: string[];
  activationWindowDays: number | null; hotspotAllowed: boolean | null; highSpeedDailyMb: string | null;
  throttledSpeedValue: string | null; throttledSpeedUnit: string | null;
};
export class CatalogError extends Error { constructor(public readonly message: string, public readonly rows: { row: number; message: string }[] = []) { super(message); } }
// Bound archive metadata before asking ExcelJS to parse XML; macros and ZIP64 are not accepted.
function checkArchive(buffer: Buffer) {
  if (buffer.length > MAX_WORKBOOK_BYTES || buffer.length < 22) throw new CatalogError('Нужен файл XLSX не больше 2 МБ.');
  let end = -1;
  for (let p = buffer.length - 22; p >= Math.max(0, buffer.length - 65557); p--) if (buffer.readUInt32LE(p) === 0x06054b50) { end = p; break; }
  if (end < 0 || buffer.readUInt16LE(end + 4) || buffer.readUInt16LE(end + 6)) throw new CatalogError('Некорректный архив XLSX.');
  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16), total = 0;
  if (!count || count > 300 || offset >= end) throw new CatalogError('Слишком сложный файл XLSX.');
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || buffer.readUInt32LE(offset) !== 0x02014b50) throw new CatalogError('Повреждённый архив XLSX.');
    const size = buffer.readUInt32LE(offset + 24), nameLength = buffer.readUInt16LE(offset + 28);
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString();
    total += size;
    if (size > 16 * 1024 * 1024 || total > 24 * 1024 * 1024 || /vbaProject|\.\./i.test(name)) throw new CatalogError('Файл содержит неподдерживаемые или слишком большие элементы.');
    offset += 46 + nameLength + buffer.readUInt16LE(offset + 30) + buffer.readUInt16LE(offset + 32);
  }
}
function number(value: string, field: string, optional = false) {
  if (!value && optional) return null;
  if (!/^\d+(?:[.,]\d{1,3})?$/.test(value)) throw new Error(`${field}: укажите положительное число, до трёх знаков после запятой.`);
  const result = Number(value.replace(',', '.'));
  if (!Number.isFinite(result) || result <= 0 || result > 1_000_000) throw new Error(`${field}: значение вне допустимого диапазона.`);
  return result;
}
function bool(value: string, field: string, optional = false) {
  if (!value && optional) return null;
  if (['1', 'true', 'да'].includes(value.toLowerCase())) return true;
  if (['0', 'false', 'нет'].includes(value.toLowerCase())) return false;
  throw new Error(`${field}: используйте 1 или 0${optional ? ', либо оставьте пустым' : ''}.`);
}
function mb(value: string, field: string) { const result = number(value, field, true); return result === null ? null : (Math.round(result * 1024 * 1000) / 1000).toString(); }
const split = (value: string) => [...new Set(value.split(',').map(s => s.trim()).filter(Boolean))];
export async function readRetailWorkbook(buffer: Buffer): Promise<RetailRow[]> {
  checkArchive(buffer);
  const book = new ExcelJS.Workbook();
  try { await book.xlsx.load(buffer as unknown as ExcelJS.Buffer); } catch { throw new CatalogError('Не удалось прочитать XLSX. Используйте шаблон LETO.'); }
  const sheet = book.getWorksheet('Тарифы');
  if (!sheet || sheet.rowCount > 1001 || sheet.columnCount > headers.length) throw new CatalogError('Нужен лист «Тарифы» из шаблона, не больше 1000 строк.');
  if (headers.some((name, i) => sheet.getRow(1).getCell(i + 1).value !== name)) throw new CatalogError('Заголовки не совпадают с шаблоном LETO. Скачайте актуальный шаблон.');
  const errors: { row: number; message: string }[] = [], rows: RetailRow[] = [], seen = new Set<string>(), skus = new Set<string>();
  sheet.eachRow((row, index) => {
    if (index === 1) return;
    try {
      const values = headers.map((_, i) => {
        const cell = row.getCell(i + 1).value;
        if (cell === null || cell === undefined) return '';
        if (typeof cell !== 'string' && typeof cell !== 'number' && typeof cell !== 'boolean') throw new Error('Формулы, ссылки и составные значения не поддерживаются.');
        const result = String(cell).trim();
        if (result.length > 1000) throw new Error('Слишком длинное значение ячейки.');
        return result;
      });
      if (values.every(v => !v)) return;
      const [letoCode, supplier, supplierPlanId, countries, name, description, days, gb, daily, unlimited, price, enabled, operators, networks, activation, hotspot, quota, after, unit] = values;
      if (!/^[A-Za-z0-9._-]{1,64}$/.test(letoCode) || seen.has(letoCode)) throw new Error('Код LETO пустой, некорректный или повторяется.');
      if (!/^[a-z0-9_-]{1,32}$/.test(supplier) || !supplierPlanId || supplierPlanId.length > 128 || skus.has(`${supplier}:${supplierPlanId}`)) throw new Error('Проверьте поставщика и уникальность его кода.');
      if (!name || name.length > 500) throw new Error('Название обязательно, не больше 500 символов.');
      const countryCodes = split(countries.toUpperCase());
      if (!countryCodes.length || countryCodes.some(code => !geography.some(c => c.code === code))) throw new Error('Страны должны содержать ISO-коды через запятую, например EG,TR.');
      const durationDays = number(days, 'Дни')!;
      if (!Number.isInteger(durationDays)) throw new Error('Дни: нужно целое число.');
      const activationWindowDays = number(activation, 'Дней на активацию', true);
      if (activationWindowDays !== null && !Number.isInteger(activationWindowDays)) throw new Error('Срок на активацию: нужно целое число.');
      if (!/^\d+(?:[.,]\d{1,2})?$/.test(price)) throw new Error('Цена: рубли и не больше двух знаков копеек.');
      const parts = price.replace(',', '.').split('.');
      const amountMinor = Number(parts[0]) * 100 + Number((parts[1] ?? '').padEnd(2, '0'));
      if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || amountMinor > 2147483647) throw new Error('Цена вне допустимого диапазона.');
      const throttledSpeedValue = number(after, 'Скорость после квоты', true)?.toString() ?? null;
      if ((throttledSpeedValue === null) !== !unit || (unit && !['Kbps', 'Mbps', 'Gbps'].includes(unit))) throw new Error('Скорость и единицу Kbps/Mbps/Gbps укажите вместе.');
      const byCountry = new Map<string, string[]>();
      if (operators && countryCodes.length === 1 && !operators.includes('=')) byCountry.set(countryCodes[0], split(operators));
      else if (operators) for (const entry of operators.split(';')) {
        const [code, names, ...extra] = entry.split('=');
        if (extra.length || !countryCodes.includes(code.trim().toUpperCase()) || !names || byCountry.has(code.trim().toUpperCase())) throw new Error('Для региона операторы задаются как EG=Orange,Vodafone;TR=Turkcell.');
        byCountry.set(code.trim().toUpperCase(), split(names));
      }
      const isUnlimited = bool(unlimited, 'Безлимит')!;
      const dataAllowanceMb = mb(gb, 'ГБ');
      if (!isUnlimited && dataAllowanceMb === null) throw new Error('Для обычного пакета укажите объём ГБ.');
      rows.push({ letoCode, supplier, supplierPlanId, coverages: countryCodes.map(code => ({ code, operators: byCountry.get(code) ?? [] })), name, description: description || null, durationDays, dataAllowanceMb, isDaily: bool(daily, 'В день')!, unlimited: isUnlimited, amountMinor, published: bool(enabled, 'В продаже')!, networkTypes: split(networks), activationWindowDays, hotspotAllowed: bool(hotspot, 'Раздача', true), highSpeedDailyMb: mb(quota, 'ГБ в день на полной скорости'), throttledSpeedValue, throttledSpeedUnit: unit || null });
      seen.add(letoCode); skus.add(`${supplier}:${supplierPlanId}`);
    } catch (error) { errors.push({ row: index, message: error instanceof Error ? error.message : 'Ошибка строки.' }); }
  });
  if (errors.length) throw new CatalogError('Файл не принят: исправьте ошибки строк.', errors.slice(0, 100));
  if (!rows.length) throw new CatalogError('В файле нет тарифов.');
  return rows;
}
export async function retailWorkbook(rows: RetailRow[] = []) {
  const book = new ExcelJS.Workbook(), sheet = book.addWorksheet('Тарифы');
  sheet.addRow(headers); sheet.getRow(1).font = { bold: true }; sheet.views = [{ state: 'frozen', ySplit: 1 }];
  for (const row of rows) sheet.addRow([row.letoCode, row.supplier, row.supplierPlanId, row.coverages.map(c => c.code).join(','), row.name, row.description, row.durationDays, row.dataAllowanceMb === null ? '' : Number(row.dataAllowanceMb) / 1024, +row.isDaily, +row.unlimited, (row.amountMinor / 100).toFixed(2), +row.published, row.coverages.map(c => `${c.code}=${c.operators.join(',')}`).filter(s => !s.endsWith('=')).join(';'), row.networkTypes.join(','), row.activationWindowDays, row.hotspotAllowed === null ? '' : +row.hotspotAllowed, row.highSpeedDailyMb === null ? '' : Number(row.highSpeedDailyMb) / 1024, row.throttledSpeedValue, row.throttledSpeedUnit]);
  sheet.columns.forEach(column => { column.width = 24; });
  const help = book.addWorksheet('Инструкция');
  ['Заполняйте лист «Тарифы», заголовки не изменяйте. До 1000 строк и 2 МБ.', 'Цена — рубли с копейками. Страны — ISO-коды, например EG,TR. Дни — целое число.', 'Поставщик — системное имя, например tsim. Код поставщика берите из его каталога.', 'В день, Безлимит, В продаже и Раздача — 1 или 0. Неизвестную Раздачу оставьте пустой.', 'Для региона операторы: EG=Orange,Vodafone;TR=Turkcell. Для одной страны можно перечислить через запятую.', 'Сети — через запятую. Скорость после квоты: число и единица Kbps, Mbps или Gbps.', 'Отсутствующая строка не удаляет тариф. Снятие с продажи — В продаже=0.', 'Новый тариф поставщика станет доступен после подтверждения наличия через синхронизацию.', 'Файл применяется целиком после предпросмотра; любая ошибка блокирует публикацию.'].forEach(text => help.addRow([text]));
  help.getColumn(1).width = 110;
  return Buffer.from(await book.xlsx.writeBuffer());
}
