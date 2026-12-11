import type { Plan } from '@/lib/catalog';
const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });
export const dataLabel = (plan: Pick<Plan, 'gb' | 'isDaily' | 'unlimited'>) =>
  plan.unlimited ? 'Безлимитный интернет' : plan.gb === null ? 'Пакет интернета' : `${number.format(plan.gb)} ГБ${plan.isDaily ? ' в день' : ''}`;
export function tariffCategory(plan: Pick<Plan, 'gb' | 'days' | 'isDaily' | 'unlimited'>) {
  if (plan.unlimited) return 'Безлимит';
  if (plan.gb === null || plan.days <= 0) return null;
  const perDay = plan.isDaily ? plan.gb : plan.gb / plan.days;
  return perDay < 1 ? 'Старт' : perDay <= 2 ? 'Комфорт' : 'Для работы';
}
export function plansForDuration(plans: Plan[], days: number) {
  return plans.filter(p => p.purchasable !== false && p.days === days).sort((a, b) => a.price - b.price || a.id.localeCompare(b.id));
}
export function speedLabel(speed: NonNullable<Plan['throttledSpeed']>) {
  const units: Record<string, string> = { Kbps: 'Кбит/с', Mbps: 'Мбит/с', Gbps: 'Гбит/с' };
  return `${number.format(speed.value)} ${units[speed.unit] ?? speed.unit}`;
}
