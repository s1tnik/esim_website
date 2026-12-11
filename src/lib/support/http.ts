import { jsonPrivate } from '@/lib/auth/http';
import { SupportError, supportEnabled } from './service';
export function supportUnavailable() { return supportEnabled()?null:jsonPrivate({message:'Отправка обращений пока не подключена. Доступны опубликованные ответы FAQ.'},503); }
export function supportFailure(error:unknown) {
  if(error instanceof SupportError){const status=error.kind==='forbidden'||error.kind==='not_found'?404:error.kind==='rate_limit'?429:error.kind==='unavailable'?503:409;return jsonPrivate({message:error.kind==='pending'?'Вопрос остаётся в работе: у LETO есть незавершённая выдача, возврат или другое действие.':error.kind==='rate_limit'?'Слишком много сообщений. Попробуйте через минуту.':status===404?'Обращение не найдено.':'Действие не выполнено. Обновите диалог и проверьте его состояние.'},status);}
  return jsonPrivate({message:'Отправка не подтверждена. Текст сохранён в поле ввода; повторите попытку с тем же ключом.'},503);
}
