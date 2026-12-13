export const orderChannels = {
  WEBSITE: "Сайт LETO eSIM",
  YANDEX_MARKET: "Яндекс Маркет",
  WB_DIGITAL: "Wildberries",
} as const;

export const orderStatuses: Record<string, string> = {
  PENDING_PAYMENT: "Ожидает оплаты",
  PAID: "Оплачен",
  FULFILLING: "Готовим eSIM",
  DELIVERED: "Выдан",
  NEEDS_REVIEW: "Проверяем заказ",
  CANCELED: "Отменён",
  REFUNDED: "Возвращён",
};
export const money = (minor: number, currency: string) =>
  new Intl.NumberFormat("ru-RU", { style: "currency", currency }).format(
    minor / 100,
  );
export const dateLabel = (date: string) =>
  new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(date));
