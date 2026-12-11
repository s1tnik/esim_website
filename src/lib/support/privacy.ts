// A redacted staff copy is separate from the original; raw text is never selected for SUPPORT.
// This recognizes common patterns, not every possible spelling or encoded contact.
export function staffText(raw: string) {
  const normalized = raw.normalize('NFKC').replace(/[\u200B-\u200D\u2060\uFEFF]/g, '');
  const needsReview = /(?:LPA\s*[:：]|SM[\s-]*DP|ICCID|matching[\s_-]*id|activation[\s_-]*code|код.{0,20}(?:установ|активац)|data\s*:|собак[а-я]*.{0,30}точк|[A-Za-z0-9_+\/=\-]{24,})/iu.test(normalized);
  if (needsReview) return { safeBody: null, needsReview: true };
  const safeBody = normalized
    .replace(/[\p{L}\p{N}.!#$%&'*+/=?^_`{|}~-]+\s*@\s*[\p{L}\p{N}.-]+(?:\.[\p{L}]{2,})?/gu, '[почта скрыта]')
    .replace(/(?:https?:\/\/|www\.|t\.me\/|telegram\.me\/)[^\s<>]+/giu, '[ссылка скрыта]')
    .replace(/@[\p{L}\p{N}_]{2,}/gu, '[имя пользователя скрыто]')
    .replace(/\+?\d(?:[\s().\-]*\d){3,}/gu, '[номер или код скрыт]');
  return { safeBody, needsReview: false };
}
