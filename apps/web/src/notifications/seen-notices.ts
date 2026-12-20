/** Hasta cuándo vio sus avisos cada cuenta en este dispositivo. Es una comodidad local: sin almacenamiento, el punto simplemente no aparece. */
const key = (account: string) => `travellier.notices.seen.${account}`;

export const seenUntil = (account: string): string | null => {
  try { return globalThis.localStorage.getItem(key(account)); } catch { return null; }
};
export const markSeen = (account: string, createdAt: string): void => {
  try { if ((seenUntil(account) ?? "") < createdAt) globalThis.localStorage.setItem(key(account), createdAt); } catch { /* sin almacenamiento no hay nada que recordar */ }
};
