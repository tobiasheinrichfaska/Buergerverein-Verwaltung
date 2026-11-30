// „Meine Änderungen“ on the device: the list of the transactions this device sent and how they ended
// (`logic/abgleich/ausgangsliste.ts`). Kept under the blob name `ausgang:liste`, an encrypted blob of the vault like
// the stock (the entries hold no member data, but the description and the numbers are the club's).
// At most 200 entries; the oldest final ones go first. Writes run one after the other.
import {
  ausgangEintragLesen,
  ausgangEintragNeu,
  ausgangGesendet,
  ausgangUebernehmen,
  ausgangZeilen,
  type AusgangEintrag,
  type AusgangZeile,
} from '../logic/abgleich/ausgangsliste';
import type { VorgangErgebnis } from '../logic/abgleich/anwenden';
import type { Vorgang } from '../logic/abgleich/vorgang';
import { tresorVon, type Kasten } from './ablage';
import { GesperrtFehler, UnlesbarFehler } from './tresor';

export const PLATZ_AUSGANG = 'ausgang:liste';
export const MAX_AUSGANG = 200;

/** Reads the list; entries that do not fit are left out, an unreadable list (or a closed vault) is empty. */
export async function ausgangLaden(k: Kasten): Promise<AusgangEintrag[]> {
  let klar: string | undefined;
  try {
    klar = await tresorVon(k).lesenText(PLATZ_AUSGANG);
  } catch (e) {
    if (e instanceof UnlesbarFehler || e instanceof GesperrtFehler) return [];
    throw e;
  }
  if (klar === undefined) return [];
  try {
    const roh: unknown = JSON.parse(klar);
    if (!Array.isArray(roh)) return [];
    return roh.flatMap((x) => {
      const e = ausgangEintragLesen(x);
      return e ? [e] : [];
    });
  } catch {
    return [];
  }
}

let reihe: Promise<unknown> = Promise.resolve();
function nacheinander<T>(f: () => Promise<T>): Promise<T> {
  const p = reihe.then(f, f);
  reihe = p.catch(() => undefined);
  return p;
}

/** The oldest entries that already ended go first when there are too many. */
export function ausgangKuerzen(liste: readonly AusgangEintrag[]): AusgangEintrag[] {
  if (liste.length <= MAX_AUSGANG) return [...liste];
  const sortiert = [...liste].sort((a, b) => a.am.localeCompare(b.am) || a.nr - b.nr);
  let ueber = sortiert.length - MAX_AUSGANG;
  const weg = new Set<string>();
  for (const e of sortiert) {
    if (ueber === 0) break;
    if (e.ausgang.art === 'gesendet' || e.ausgang.art === 'vorschlag') continue;
    weg.add(e.kennung);
    ueber--;
  }
  return liste.filter((e) => !weg.has(e.kennung));
}

function aendernUnd(
  k: Kasten,
  f: (alt: AusgangEintrag[]) => AusgangEintrag[],
): Promise<AusgangEintrag[]> {
  return nacheinander(async () => {
    const neu = ausgangKuerzen(f(await ausgangLaden(k)));
    await tresorVon(k).schreiben(PLATZ_AUSGANG, JSON.stringify(neu));
    return neu;
  });
}

/** Notes a transaction just written (outcome „gesendet“); a second call for the same one changes nothing. */
export function ausgangVormerken(
  k: Kasten,
  v: Vorgang,
  beschreibung: string,
): Promise<AusgangEintrag[]> {
  const eintrag = ausgangEintragNeu(v, beschreibung);
  return aendernUnd(k, (alt) =>
    alt.some((e) => e.kennung === eintrag.kennung) ? alt : [...alt, eintrag],
  );
}

/** The server gave the transaction a receipt number. */
export const ausgangEingang = (k: Kasten, kennung: string, eingang: number) =>
  aendernUnd(k, (alt) => ausgangGesendet(alt, kennung, eingang));

/** Takes the outcomes of applying received transactions. */
export const ausgangErgebnisse = (k: Kasten, ergebnisse: readonly VorgangErgebnis[]) =>
  aendernUnd(k, (alt) => ausgangUebernehmen(alt, ergebnisse));

/** The rows for the page. */
export async function ausgangAnzeigen(k: Kasten): Promise<AusgangZeile[]> {
  return ausgangZeilen(await ausgangLaden(k));
}
