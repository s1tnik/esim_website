import { jsonPrivate } from '@/lib/auth/http';
import { ClaimError } from './service';
import { PaymentError } from '@/lib/payments/config';
import { RefundError } from '@/lib/payments/refunds';
export function claimFailure(error: unknown) {
  if (error instanceof ClaimError) {
    if (['forbidden','not_found'].includes(error.kind)) return jsonPrivate({ message: 'Не найдено.' }, 404);
    if (error.kind === 'not_configured') return jsonPrivate({ message: 'Не настроен часовой пояс магазина или денежный возврат у провайдера. Заявка не закрыта как возвращённая.' }, 503);
    if (error.kind === 'expired') return jsonPrivate({ message: 'Проверьте время первого обращения: новая заявка подаётся в течение 14 календарных дней после покупки.' }, 409);
    return jsonPrivate({ message: 'Проверьте поля и состояние позиции. Заявка уже существует, изменилась или действие сейчас недоступно.' }, 409);
  }
  if (error instanceof PaymentError || error instanceof RefundError) return jsonPrivate({ message: 'Денежный возврат сейчас недоступен. Одобрение заявки не означает возврат денег; выполните сверку в разделе возвратов.' }, 409);
  return jsonPrivate({ message: 'Результат не подтверждён. Повторите с тем же ключом или обновите заявку.' }, 503);
}
