import { jsonPrivate } from '@/lib/auth/http';
import { RefundError } from './refunds';
import { PaymentError } from './config';
export function refundFailure(error: unknown) {
  if (error instanceof RefundError) {
    if (error.kind === 'forbidden' || error.kind === 'not_found') return jsonPrivate({ message: 'Не найдено.' }, 404);
    if (error.kind === 'not_configured') return jsonPrivate({ message: 'Возврат у этого платёжного провайдера ещё не подключён.' }, 503);
    return jsonPrivate({ message: 'Позиция уже возвращена, зарезервирована другим возвратом или недоступна. Обновите список.' }, 409);
  }
  if (error instanceof PaymentError && error.kind === 'not_configured') return jsonPrivate({ message: 'Платёжный провайдер пока не подключён.' }, 503);
  return jsonPrivate({ message: 'Не удалось подтвердить результат. Не создавайте второй возврат: сначала выполните сверку текущего.' }, 503);
}
