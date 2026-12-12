export const accountSections = ['esims', 'orders', 'loyalty', 'settings'] as const;
export type AccountSection = typeof accountSections[number];
export function accountSection(value?: string): AccountSection {
  return accountSections.find(section => section === value) ?? 'esims';
}
export function accountHref(section: AccountSection = 'esims') {
  return section === 'esims' ? '/account' : `/account?tab=${section}`;
}
// Only known account sections can be used as post-login destinations.
export function accountReturnTo(value?: string) {
  return accountSections.map(accountHref).find(path => path === value) ?? '/account';
}
