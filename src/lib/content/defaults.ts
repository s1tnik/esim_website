import { mainFaq, extraFaq } from '@/lib/site-content';
import { infoDefaults } from './info-defaults';
import { defaultDevices } from '@/lib/devices/defaults';
import type { ContentKey, ContentPayload, InfoContentKey } from './schema';
function article(key: InfoContentKey): Extract<ContentPayload, {kind: 'article'}> { const source = infoDefaults[key]; return { kind: 'article', title: source.title, intro: source.intro, paragraphs: [source.body] }; }
const defaults: Record<ContentKey, ContentPayload> = {
  compatibility: defaultDevices,
  about: article('about'), contacts: article('contacts'), seller: article('seller'), offer: article('offer'), privacy: article('privacy'), payment: article('payment'),
  faq: { kind: 'faq', title: 'Вопросы и ответы', intro: 'Ответы об установке, подключении и использовании eSIM.', items: [...mainFaq.map(item => ({ ...item, featured: true })), ...extraFaq.map(item => ({ ...item, featured: false }))] },
  installation: { kind: 'guide', title: 'Как установить eSIM', intro: 'Установите профиль при стабильном подключении к Wi-Fi. Условия начала действия пакета проверьте в выбранном тарифе.', sections: [
    { id: 'iphone', heading: 'На iPhone', paragraphs: [], steps: ['Откройте «Настройки» → «Сотовая связь».', 'Выберите «Добавить eSIM» → установку по QR-коду.', 'Отсканируйте код из вашего заказа или введите данные вручную.', 'Назначьте eSIM для сотовых данных и выполните инструкцию тарифа.'], link: { label: 'Инструкция Apple', url: 'https://support.apple.com/en-us/118669' } },
    { id: 'android', heading: 'На Android', paragraphs: [], steps: ['Откройте настройки сети и SIM-карт. Название раздела зависит от телефона.', 'Выберите добавление SIM или eSIM.', 'Отсканируйте QR-код из заказа и подтвердите установку.', 'Выберите eSIM для мобильного интернета и выполните инструкцию тарифа.'], link: { label: 'Пример для Google Pixel', url: 'https://support.google.com/pixelphone/answer/7086887?hl=ru' } },
    { id: 'before-connection', heading: 'Перед подключением', paragraphs: ['Если QR-код открыт на этом же телефоне, используйте доступную ссылку установки или данные ручного ввода из заказа. Не удаляйте профиль без необходимости: повторная установка может не поддерживаться.'], steps: [], link: null },
  ] },
};
export function defaultContent(key: ContentKey): ContentPayload { return structuredClone(defaults[key]); }
