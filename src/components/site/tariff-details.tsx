import type { Plan } from '@/lib/catalog';
import { dataLabel, speedLabel } from '@/lib/catalog/tariff';
export function TariffDetails({ plan }: { plan: Plan }) {
  const rows = [
    ['Интернет', dataLabel(plan)],
    ['Длительность пакета', `${plan.days} дней`],
    ['Сеть', plan.networkTypes?.length ? plan.networkTypes.join(', ') : 'Не указана'],
    ['Оператор', plan.operators?.length ? plan.operators.join(', ') : 'Не указан'],
    ['Срок на активацию', plan.activationWindowDays ? `${plan.activationWindowDays} дней с даты покупки` : 'Не указан'],
    ['Раздача интернета', plan.hotspotAllowed === true ? 'Доступна' : plan.hotspotAllowed === false ? 'Недоступна' : 'Не указана'],
  ];
  if (plan.unlimited) {
    rows.push(['На полной скорости', plan.highSpeedDailyGb != null ? `${plan.highSpeedDailyGb.toLocaleString('ru-RU')} ГБ в день` : 'Квота не указана']);
    rows.push(['После дневного объёма', plan.throttledSpeed ? speedLabel(plan.throttledSpeed) : 'Скорость не указана']);
  }
  return <dl className="tariff-details">{rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>;
}
