import type { ContentPayload } from './schema';

export function visibleContent(content: ContentPayload): ContentPayload {
  const intro = content.introHidden ? '' : content.intro;
  const hiddenIntro = content.introHidden ? { introHtml: undefined } : {};
  switch (content.kind) {
    case 'faq':
      return { ...content, intro, ...hiddenIntro, items: content.items.filter(item => !item.hidden) };
    case 'guide':
      return { ...content, intro, ...hiddenIntro, sections: content.sections.filter(section => !section.hidden) };
    case 'devices':
      return { ...content, intro, ...hiddenIntro, groups: content.groups.filter(group => !group.hidden) };
    case 'article':
      return { ...content, intro, ...hiddenIntro,
        ...(content.bodyHidden ? { paragraphs: [], bodyHtml: undefined } : {}) };
  }
}
