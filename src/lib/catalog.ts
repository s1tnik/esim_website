export type Plan = {
  id: string;
  country: string;
  code: string;
  region: string;
  flag: string;
  gb: number | null;
  days: number;
  price: number;
  priceId?: string;
  name?: string;
  description?: string | null;
  unlimited?: boolean;
  networkTypes?: string[];
  operators?: string[];
  hotspotAllowed?: boolean | null;
  activationWindowDays?: number | null;
  highSpeedDailyGb?: number | null;
  throttledSpeed?: { value: number; unit: string } | null;
  isDaily?: boolean;
  purchasable?: boolean;
  coverages?: { code: string; name: string; region: string; operators?: string[] }[];
};
// Illustrative fixtures only: not supplier inventory or a public offer.
const basePlans: Plan[] = [
  {
    id: "demo-tr",
    country: "Турция",
    code: "TR",
    region: "Европа",
    flag: "🇹🇷",
    gb: 3,
    days: 15,
    price: 590,
  },
  {
    id: "demo-th",
    country: "Таиланд",
    code: "TH",
    region: "Азия",
    flag: "🇹🇭",
    gb: 5,
    days: 15,
    price: 790,
  },
  {
    id: "demo-ae",
    country: "ОАЭ",
    code: "AE",
    region: "Азия",
    flag: "🇦🇪",
    gb: 3,
    days: 15,
    price: 890,
  },
  {
    id: "demo-cn",
    country: "Китай",
    code: "CN",
    region: "Азия",
    flag: "🇨🇳",
    gb: 3,
    days: 15,
    price: 690,
  },
  {
    id: "demo-eg",
    country: "Египет",
    code: "EG",
    region: "Африка",
    flag: "🇪🇬",
    gb: 3,
    days: 15,
    price: 790,
  },
  {
    id: "demo-jp",
    country: "Япония",
    code: "JP",
    region: "Азия",
    flag: "🇯🇵",
    gb: 5,
    days: 30,
    price: 990,
  },
  {
    id: "demo-fr",
    country: "Франция",
    code: "FR",
    region: "Европа",
    flag: "🇫🇷",
    gb: 5,
    days: 30,
    price: 890,
  },
  {
    id: "demo-us",
    country: "США",
    code: "US",
    region: "Америка",
    flag: "🇺🇸",
    gb: 5,
    days: 30,
    price: 1090,
  },
];
// Expanded fixtures exercise durations and category boundaries; no supplier inventory or checkout IDs.
export const plans: Plan[] = basePlans.flatMap(country => [country,
  ...[1, 7, 20].map(gb => ({ ...country, id: `${country.id}-7d-${gb}gb`, gb, days: 7, price: gb === 1 ? 390 : gb === 7 ? 790 : 1590, description: 'Пример пакета для макета', activationWindowDays: 90, networkTypes: ['4G/LTE', '5G'], hotspotAllowed: true })),
  { ...country, id: `${country.id}-7d-unlimited`, gb: null, days: 7, price: 1990, unlimited: true, description: 'Пример безлимитного тарифа', highSpeedDailyGb: 2, throttledSpeed: { value: 512, unit: 'Kbps' }, activationWindowDays: 90, networkTypes: ['4G/LTE'], hotspotAllowed: false },
]);
export const rub = (value: number) =>
  new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 2,
  }).format(value);
