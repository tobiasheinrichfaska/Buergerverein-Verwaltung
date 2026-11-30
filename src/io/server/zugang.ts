// What this device keeps about the club's server, in the device store under own keys (`geraet:*`, so
// the lock's deletion leaves them alone and the lock stays recognisable): the server address, the id and
// enrolment the server knows this device by, and the counter of signed requests.
import type { Kasten } from '../ablage';
import { istGeraeteId } from '../../logic/server/protokoll';

export const K_SERVER_ADRESSE = 'geraet:serverAdresse';
export const K_SERVER_ID = 'geraet:serverId';
export const K_SERVER_ANMELDUNG = 'geraet:serverAnmeldung';
export const K_SERVER_ZAEHLER = 'geraet:serverZaehler';

/** Default: the server answers on the same origin below `/api` (a subdomain of the web space). */
export const STANDARD_ADRESSE = '/api';

/** The address as a base URL without a trailing slash; `undefined` when it cannot be one. */
export function adresseNormalisieren(eingabe: string): string | undefined {
  const t = eingabe.trim().replace(/\/+$/, '');
  if (t === '') return STANDARD_ADRESSE;
  if (/^\/[A-Za-z0-9._~/-]*$/.test(t) && !t.includes('//')) return t;
  try {
    const u = new URL(t);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && istLokal(u.hostname)))
      return undefined;
    if (u.username || u.password || u.search || u.hash) return undefined;
    return `${u.origin}${u.pathname === '/' ? '' : u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return undefined;
  }
}

const istLokal = (h: string) => h === 'localhost' || h === '127.0.0.1' || h === '[::1]';

export async function serverAdresse(k: Kasten): Promise<string> {
  const v = await k.get(K_SERVER_ADRESSE);
  return typeof v === 'string' && adresseNormalisieren(v) === v ? v : STANDARD_ADRESSE;
}

export async function serverAdresseSetzen(k: Kasten, eingabe: string): Promise<string> {
  const a = adresseNormalisieren(eingabe);
  if (a === undefined)
    throw new Error('Die Adresse ist ungültig (https://… oder ein Pfad wie /api).');
  await k.put(K_SERVER_ADRESSE, a);
  return a;
}

/** Written once the server has accepted this device. */
export interface ServerAnmeldung {
  readonly geraetId: string;
  readonly adresse: string;
  readonly verwalter: boolean;
  /** Device clock, epoch milliseconds. */
  readonly angemeldetAm: number;
}

export async function serverAnmeldung(k: Kasten): Promise<ServerAnmeldung | undefined> {
  const v = await k.get(K_SERVER_ANMELDUNG);
  if (typeof v !== 'object' || v === null) return undefined;
  const a = v as Partial<ServerAnmeldung>;
  if (
    !istGeraeteId(a.geraetId) ||
    typeof a.adresse !== 'string' ||
    typeof a.verwalter !== 'boolean' ||
    typeof a.angemeldetAm !== 'number'
  )
    return undefined;
  return { geraetId: a.geraetId, adresse: a.adresse, verwalter: a.verwalter, angemeldetAm: a.angemeldetAm };
}

export const serverAnmeldungSpeichern = (k: Kasten, a: ServerAnmeldung) =>
  k.put(K_SERVER_ANMELDUNG, { ...a });

/** „Vom Server trennen“: forgets the enrolment (the server's device list is the club's to tidy). */
export async function serverAnmeldungVergessen(k: Kasten): Promise<void> {
  await k.del(K_SERVER_ANMELDUNG);
  await k.del(K_SERVER_ID);
}

/** The next counter: strictly above every earlier one, and at least the device clock in milliseconds. */
export async function naechsterZaehler(k: Kasten, jetzt: number): Promise<number> {
  const v = await k.get(K_SERVER_ZAEHLER);
  const alt = typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0;
  const neu = Math.max(alt + 1, Math.floor(jetzt));
  await k.put(K_SERVER_ZAEHLER, neu);
  return neu;
}
