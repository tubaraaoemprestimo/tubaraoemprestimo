import type { GuideProgress, GuideStatus, InviteStatus, TourArea, TourPrefs } from './types';

// Preferências da ajuda, só neste aparelho. Guarda IDs simbólicos, versão e estado.
// Nunca autoriza acesso e nunca toca em chaves de outras partes da aplicação.

const NAMESPACE = 'tubarao:tour:v1';
const STATUSES: GuideStatus[] = ['paused', 'skipped', 'done'];
const INVITES: InviteStatus[] = ['accepted', 'later', 'never'];
const SYMBOL = /^[a-z0-9][a-z0-9.-]{0,79}$/i;

export const emptyPrefs = (): TourPrefs => ({ guides: {} });

/** Resumo curto e irreversível do identificador interno da conta: separa contas sem gravar quem é. */
export function accountKey(id: unknown): string | null {
  if (typeof id !== 'string' || !id) return null;
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const ch of `tubarao-tour|${id}`) {
    const c = ch.codePointAt(0)!;
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

export const storageKey = (area: TourArea, account: string) => `${NAMESPACE}:${area}:${account}`;

/** Lê sem confiar no conteúdo: o que não reconhece é descartado. */
export function parsePrefs(raw: string | null): TourPrefs {
  const prefs = emptyPrefs();
  if (!raw) return prefs;
  let data: any;
  try { data = JSON.parse(raw); } catch { return prefs; }
  if (!data || typeof data !== 'object') return prefs;
  if (INVITES.includes(data.invite?.status) && Number.isInteger(data.invite.version)) {
    prefs.invite = { status: data.invite.status, version: data.invite.version };
  }
  if (data.guides && typeof data.guides === 'object') {
    for (const [id, g] of Object.entries<any>(data.guides)) {
      if (!SYMBOL.test(id) || !STATUSES.includes(g?.status) || !Number.isInteger(g.version)) continue;
      const progress: GuideProgress = { status: g.status, version: g.version };
      if (typeof g.step === 'string' && SYMBOL.test(g.step)) progress.step = g.step;
      prefs.guides[id] = progress;
    }
  }
  return prefs;
}

export function readPrefs(area: TourArea, account: string | null): { prefs: TourPrefs; persistent: boolean } {
  if (!account) return { prefs: emptyPrefs(), persistent: false };
  try {
    const key = storageKey(area, account);
    const prefs = parsePrefs(localStorage.getItem(key));
    // Confirma que dá para gravar; sem isso a preferência não seria lembrada.
    const probe = `${key}:probe`;
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return { prefs, persistent: true };
  } catch {
    return { prefs: emptyPrefs(), persistent: false };
  }
}

export function writePrefs(area: TourArea, account: string | null, prefs: TourPrefs): void {
  if (!account) return;
  try { localStorage.setItem(storageKey(area, account), JSON.stringify(prefs)); } catch { /* segue em memória */ }
}
