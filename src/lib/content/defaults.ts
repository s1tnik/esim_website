import {customerInstallation} from './customer-installation';
import {customerFaq} from './customer-faq';
import { infoDefaults } from './info-defaults';
import { defaultDevices } from '@/lib/devices/defaults';
import type { ContentKey, ContentPayload, InfoContentKey } from './schema';
function article(key: InfoContentKey): Extract<ContentPayload, {kind: 'article'}> { const source = infoDefaults[key]; return { kind: 'article', title: source.title, intro: source.intro, paragraphs: [source.body] }; }
const defaults: Record<ContentKey, ContentPayload> = {
  compatibility: defaultDevices,
  about: article('about'), contacts: article('contacts'), seller: article('seller'), offer: article('offer'), privacy: article('privacy'), payment: article('payment'),
  faq: { kind: 'faq', title: 'Вопросы и ответы', intro: 'Ответы об установке, подключении и использовании eSIM.', items: customerFaq },
  installation: { kind: 'guide', title: 'Как установить eSIM', intro: 'Установите профиль при стабильном подключении к Wi-Fi. Условия начала действия пакета проверьте в выбранном тарифе.', sections: customerInstallation },
};
export function defaultContent(key: ContentKey): ContentPayload { return structuredClone(defaults[key]); }
