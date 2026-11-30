// This device's identity and contact times, in the same store as the stock but under own keys
// (`geraet:*`) — the stock is never touched except by `datenBeiSperreLoeschen`.
import type { Geraet, Sperrereignis } from '../logic/geraete/uebersicht';
import {
  SPERRE_AB_TAGEN,
  fristStand,
  type FristStand,
  type LoeschAnlass,
} from '../logic/geraete/frist';
import { PLATZ_VERTRAUTE } from './vertraute';
import { LOCAL_SCHLUESSEL } from './speicherNamen';
import { tresorVon, type Kasten } from './ablage';
import { sperrLoeschung } from './schreibsperre';
import { PLATZ_BENUTZER } from './benutzerspeicher';
import { PLATZ_VORSCHLAEGE } from './abgleich/vorschlaege';
import { gespeicherterName } from '../logic/geraete/eigenesGeraet';

export const K_KENNUNG = 'geraet:kennung';
export const K_NUTZUNG = 'geraet:letzteNutzung';
export const K_KONTAKT = 'geraet:letzterKontakt';
export const K_SERVERSPERRE = 'geraet:gesperrtVomServer';
export const K_UHR_ZURUECK = 'geraet:uhrZurueckGesehen';
export const K_GELOESCHT = 'geraet:geloeschtWegenSperre';
export const K_LISTE = 'geraet:liste';
export const K_EREIGNISSE = 'geraet:ereignisse';

/** Random id, made once per device (two tabs agree). */
export async function geraetekennung(
  k: Kasten,
  neu: () => string = () => crypto.randomUUID(),
): Promise<string> {
  const s = await k.holenOderAnlegen(K_KENNUNG, neu());
  if (typeof s !== 'string' || !s) throw new Error('Gerätekennung nicht lesbar');
  return s;
}

async function zahl(k: Kasten, schluessel: string): Promise<number | undefined> {
  const v = await k.get(schluessel);
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

export const letzteNutzung = (k: Kasten) => zahl(k, K_NUTZUNG);
export const letzterKontakt = (k: Kasten) => zahl(k, K_KONTAKT);

/** Stores the device clock at the last use; never moves backwards (a set-back clock must not hide itself). */
export async function nutzungVermerken(k: Kasten, geraetJetzt: number): Promise<void> {
  const alt = await letzteNutzung(k);
  if (alt !== undefined && geraetJetzt < alt) {
    // remember it: the lock must survive the clock being put right again, until the server is reached
    await k.put(K_UHR_ZURUECK, true);
    return;
  }
  if (alt === undefined || geraetJetzt > alt) await k.put(K_NUTZUNG, geraetJetzt);
}

/** Was a set-back clock seen since the last server contact? */
export async function uhrZurueckGesehen(k: Kasten): Promise<boolean> {
  return (await k.get(K_UHR_ZURUECK)) === true;
}

/** Stores a successful contact (server time) — this resets the 10-day period. */
export async function kontaktVermerken(
  k: Kasten,
  serverZeit: number,
  geraetJetzt?: number,
): Promise<void> {
  const alt = await letzterKontakt(k);
  if (alt === undefined || serverZeit > alt) await k.put(K_KONTAKT, serverZeit);
  // real server contact: the time is trusted again, also a clock that was set back and put right
  await k.del(K_UHR_ZURUECK);
  if (geraetJetzt !== undefined) await k.put(K_NUTZUNG, geraetJetzt);
}

export async function serverSperreVermerken(k: Kasten, gesperrt: boolean): Promise<void> {
  if (gesperrt) await k.put(K_SERVERSPERRE, true);
  else await k.del(K_SERVERSPERRE);
}

export async function gesperrtVomServer(k: Kasten): Promise<boolean> {
  return (await k.get(K_SERVERSPERRE)) === true;
}

/** What the build says about the lock (`VITE_SPERRE`: `an`, `fake` = development with a fake server). */
export interface SperrEinstellung {
  readonly VITE_SPERRE?: string;
  readonly MODE?: string;
}

/**
 * Is the lock on? Off by default (there is no club server yet: „last contact“ would always be „never“),
 * always off in the test area build (test instance: invented data only, nothing may be deleted).
 */
export function sperreAktivAus(env: SperrEinstellung): boolean {
  if (env.MODE === 'testbereich') return false;
  return env.VITE_SPERRE === 'an' || env.VITE_SPERRE === 'fake';
}

/** Master switch of the device lock, from the build (`import.meta.env.VITE_SPERRE`, default off). */
export const SPERRE_AKTIV = sperreAktivAus(import.meta.env);

/**
 * Judges the 10-day period from the values kept on this device; with the lock off always `ok`.
 * `serverJetzt`: the server's time when it was just reached (else the device clock stands in; a
 * set-back clock is caught by the last use).
 */
export async function sperrStandBewerten(
  k: Kasten,
  geraetJetzt: number,
  aktiv: boolean = SPERRE_AKTIV,
  serverJetzt: number = geraetJetzt,
): Promise<FristStand> {
  if (!aktiv) return { art: 'ok', tage: 0, restTage: SPERRE_AB_TAGEN, grund: '' };
  await nutzungVermerken(k, geraetJetzt);
  return fristStand(await letzterKontakt(k), serverJetzt, geraetJetzt, await letzteNutzung(k), {
    gesperrtVomServer: await gesperrtVomServer(k),
    uhrZurueckGesehen: await uhrZurueckGesehen(k),
  });
}

/** Written before anything is deleted, so the app can say so afterwards (and finish an interrupted deletion). */
export interface LoeschMarke {
  readonly zeit: number;
  readonly anlass: LoeschAnlass;
}

export async function loeschMarke(k: Kasten): Promise<LoeschMarke | undefined> {
  const v = await k.get(K_GELOESCHT);
  if (typeof v !== 'object' || v === null) return undefined;
  const { zeit, anlass } = v as Partial<LoeschMarke>;
  if (typeof zeit !== 'number' || !Number.isFinite(zeit)) return undefined;
  const anlaesse: readonly LoeschAnlass[] = ['server', 'karenz', 'uhr', 'nie'];
  return { zeit, anlass: anlaesse.find((a) => a === anlass) ?? 'server' };
}

/**
 * SPE-2: the deletion ran to its end (the marker carries `fertig`). A finished deletion is not run again: a
 * refill (`io/wiederbefuellen.ts`) sets the key ring up again while the marker still stands, and the lock's
 * check every minute must not wipe it. Older markers without the flag count as not finished (run once more).
 */
export async function loeschungFertig(k: Kasten): Promise<boolean> {
  const v = await k.get(K_GELOESCHT);
  return typeof v === 'object' && v !== null && (v as { fertig?: unknown }).fertig === true;
}

/**
 * Only the club's block (`server`) locks the device. The grace period, a set-back clock and „no contact
 * ever“ delete the data too, but leave the device enrolled and unlocked: it logs in again and fetches the
 * stock anew (club decision of 21.11.2026, `io/wiederbefuellen.ts`).
 */
export const istSperrAnlass = (anlass: LoeschAnlass): boolean => anlass === 'server';

/** A new invitation enrolls the device again, a refill ends the deletion: the marker and the lock marks go. */
export async function loeschMarkeEntfernen(k: Kasten): Promise<void> {
  await k.del(K_GELOESCHT);
  await serverSperreVermerken(k, false);
}

function eigenerSpeicher(): Pick<Storage, 'removeItem'> | undefined {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}

/**
 * The device has to delete its data (blocked by the club, grace period over, clock set back): deletes the
 * stock, the document files, the outbox, the club key and the key ring (all in the vault, which starts anew), the user list, the trusted-device list and the exchange marks.
 * The device key, the device's own signing key, the device id, the server enrolment and the contact times
 * stay. Only a block by the club (`anlass: 'server'`) also marks the device as locked; after the grace
 * period the device stays enrolled and unlocked and fills itself anew after a login. The marker
 * `geraet:geloeschtWegenSperre` is written first; the deletion can be run again (idempotent). Unsent
 * changes are lost — wanted.
 */
export async function datenBeiSperreLoeschen(
  k: Kasten,
  marke: LoeschMarke = { zeit: Date.now(), anlass: 'server' },
  speicher: Pick<Storage, 'removeItem'> | undefined = eigenerSpeicher(),
): Promise<void> {
  return sperrLoeschung(() => loeschen(k, marke, speicher));
}

async function loeschen(
  k: Kasten,
  marke: LoeschMarke,
  speicher: Pick<Storage, 'removeItem'> | undefined,
): Promise<void> {
  const frueher = await loeschMarke(k);
  // a block by the club outranks an earlier deletion for the grace period (the screen then says „gesperrt“)
  if (frueher === undefined || (istSperrAnlass(marke.anlass) && !istSperrAnlass(frueher.anlass)))
    await k.put(K_GELOESCHT, { zeit: marke.zeit, anlass: marke.anlass });
  else await k.put(K_GELOESCHT, { zeit: frueher.zeit, anlass: frueher.anlass }); // running again: not finished
  if (istSperrAnlass((await loeschMarke(k))?.anlass ?? marke.anlass))
    await serverSperreVermerken(k, true);
  // everything encrypted (stock, document files, outbox, club key) and the key ring: the vault starts anew
  await tresorVon(k).vernichten();
  await k.del(PLATZ_BENUTZER);
  await k.del(PLATZ_VERTRAUTE);
  await k.del(PLATZ_VORSCHLAEGE); // which server proposals this device took in
  await k.del('abgleich:marken'); // the marks seen in the protocol (`io/abgleich/maschine.ts`)
  await k.del('abgleich:antwort'); // the answer of a freshly coupled device (`io/abgleich/betrieb.ts`)
  for (const schluessel of LOCAL_SCHLUESSEL) {
    try {
      speicher?.removeItem(schluessel);
    } catch {
      /* storage blocked: nothing to remove */
    }
  }
  const m = await loeschMarke(k);
  if (m) await k.put(K_GELOESCHT, { zeit: m.zeit, anlass: m.anlass, fertig: true });
}

const istText = (v: unknown): v is string => typeof v === 'string';

/** The device list kept on this device (this device plus devices entered by hand). */
export async function geraeteLaden(k: Kasten): Promise<Geraet[]> {
  const v = await k.get(K_LISTE);
  if (!Array.isArray(v)) return [];
  return v
    .filter(
      (g): g is Geraet =>
        typeof g === 'object' &&
        g !== null &&
        istText((g as Geraet).kennung) &&
        istText((g as Geraet).geraetename) &&
        istText((g as Geraet).benutzer) &&
        istText((g as Geraet).angemeldetSeit) &&
        istText((g as Geraet).letzterKontakt) &&
        typeof (g as Geraet).gesperrt === 'boolean',
    )
    .map((g) => ({ ...g, geraetename: gespeicherterName(g.geraetename, g.kennung) }));
}

export const geraeteSpeichern = (k: Kasten, liste: readonly Geraet[]) => k.put(K_LISTE, [...liste]);

export async function ereignisseLaden(k: Kasten): Promise<Sperrereignis[]> {
  const v = await k.get(K_EREIGNISSE);
  if (!Array.isArray(v)) return [];
  return v.filter(
    (e): e is Sperrereignis =>
      typeof e === 'object' &&
      e !== null &&
      ((e as Sperrereignis).art === 'gesperrt' || (e as Sperrereignis).art === 'entsperrt') &&
      istText((e as Sperrereignis).kennung) &&
      istText((e as Sperrereignis).benutzer) &&
      istText((e as Sperrereignis).zeit),
  );
}

export const ereignisseSpeichern = (k: Kasten, e: readonly Sperrereignis[]) =>
  k.put(K_EREIGNISSE, [...e]);
