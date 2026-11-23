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
  isDaily?: boolean;
  purchasable?: boolean;
  coverages?: { code: string; name: string; region: string }[];
};
// Illustrative fixtures only: not supplier inventory or a public offer.
export const plans: Plan[] = [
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
export const rub = (value: number) =>
  new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 2,
  }).format(value);
