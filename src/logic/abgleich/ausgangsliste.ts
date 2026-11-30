// The list „Meine Änderungen“ (the outcome of a transaction, „Ausgang eines Vorgangs“): for every transaction
// this device sent one entry that shows how it ended — gesendet (receipt number), übernommen, gleich,
// Vorschlag wartet, abgelehnt (reason), Nummer neu vergeben. Pure functions over plain data (the entries
// are stored by `io/ausgang.ts`). The entries hold no member data: a short description the caller chooses
// (e.g. „Neues Mitglied“) and the outcome words.
import { AUSGANG_ARTEN, ausgangText, type Ausgang, type Vorgang, vorgangKennung } from './vorgang';
import type { VorgangErgebnis } from './anwenden';

export interface AusgangEintrag {
  /** `<device>:<number>` */
  readonly kennung: string;
  readonly nr: number;
  readonly seite: string;
  /** What the user did, in a few words (no names). */
  readonly beschreibung: string;
  /** Device time of the action (display). */
  readonly am: string;
  readonly ausgang: Ausgang;
}

export interface AusgangZeile {
  readonly kennung: string;
  readonly beschreibung: string;
  readonly am: string;
  readonly art: Ausgang['art'];
  readonly text: string;
  /** Needs a look by the user: proposal, rejected or new number. */
  readonly beachten: boolean;
}

/** A new entry for a transaction that was just written (outcome: not yet sent). */
export function ausgangEintragNeu(v: Vorgang, beschreibung: string): AusgangEintrag {
  return {
    kennung: vorgangKennung(v.kopf),
    nr: v.kopf.nr,
    seite: v.kopf.seite,
    beschreibung,
    am: v.kopf.geraetezeit,
    ausgang: { art: 'gesendet' },
  };
}

/** The server gave the transaction a receipt number: „gesendet (Eingang n)“ (never lowers a final outcome). */
export function ausgangGesendet(
  liste: readonly AusgangEintrag[],
  kennung: string,
  eingang: number,
): AusgangEintrag[] {
  return liste.map((e) =>
    e.kennung === kennung && e.ausgang.art === 'gesendet'
      ? { ...e, ausgang: { art: 'gesendet', eingang } }
      : e,
  );
}

/**
 * Has the server taken this transaction (ABG-6)? Only then a proposal it took in may be deleted at the
 * server. `false` while it is still waiting for its receipt number, and for one the list does not know.
 */
export function beimServer(liste: readonly AusgangEintrag[], kennung: string): boolean {
  const e = liste.find((x) => x.kennung === kennung);
  if (!e) return false;
  return e.ausgang.art !== 'gesendet' || e.ausgang.eingang !== undefined;
}

/**
 * R4-1: how many of the own pending transactions have no receipt number yet, i.e. are really not at the
 * club. A transaction the server took but this device has not fetched back is pending, not unsent.
 */
export function ungesendetZahl(
  ausstehend: readonly Vorgang[],
  liste: readonly AusgangEintrag[],
): number {
  return ausstehend.filter((v) => !beimServer(liste, vorgangKennung(v.kopf))).length;
}

/**
 * Takes the outcomes `vorgangAnwenden` / `eingaengeAnwenden` computed. Only entries of this list that are
 * still „gesendet“ change: a final outcome stays (a transaction delivered twice answers „gleich“ the
 * second time and must not overwrite „übernommen“); a held-back transaction only gets its receipt number.
 */
export function ausgangUebernehmen(
  liste: readonly AusgangEintrag[],
  ergebnisse: readonly VorgangErgebnis[],
): AusgangEintrag[] {
  const nach = new Map(ergebnisse.map((r) => [r.kennung, r]));
  return liste.map((e) => {
    const r = nach.get(e.kennung);
    if (!r || e.ausgang.art !== 'gesendet') return e;
    return { ...e, ausgang: r.ausgang };
  });
}

export const ABWEICHEND_GRUND =
  'Der Server hat unter derselben Nummer einen anderen Vorgang; diese Änderung wurde nicht übernommen. Bitte prüfen und bei Bedarf neu eingeben.';

/**
 * ABG-10: an own pending transaction whose number the server holds with another content is dropped
 * (`ausstehendBereinigen`, `abweichend`). The outcome under that number belongs to the other transaction, so
 * the own entry gets „abgelehnt“ with the reason instead of that outcome.
 */
export function abweichendeAbgelehnt(
  ergebnisse: readonly VorgangErgebnis[],
  abweichend: readonly string[],
): VorgangErgebnis[] {
  const weg = new Set(abweichend);
  return [
    ...ergebnisse.filter((r) => !weg.has(r.kennung)),
    ...[...weg].map((kennung) => ({
      kennung,
      ausgang: { art: 'abgelehnt' as const, grund: ABWEICHEND_GRUND },
    })),
  ];
}

/** Rows for the display, newest first. */
export function ausgangZeilen(liste: readonly AusgangEintrag[]): AusgangZeile[] {
  return [...liste]
    .sort((a, b) => b.am.localeCompare(a.am) || b.nr - a.nr)
    .map((e) => ({
      kennung: e.kennung,
      beschreibung: e.beschreibung,
      am: e.am,
      art: e.ausgang.art,
      text: ausgangText(e.ausgang),
      beachten:
        e.ausgang.art === 'vorschlag' ||
        e.ausgang.art === 'abgelehnt' ||
        e.ausgang.art === 'nummer-neu',
    }));
}

// ---- reading back (strict) ---------------------------------------------------------------------------

const istObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

function ausgangLesen(x: unknown): Ausgang | undefined {
  if (!istObj(x) || typeof x.art !== 'string') return undefined;
  if (!(AUSGANG_ARTEN as readonly string[]).includes(x.art)) return undefined;
  switch (x.art) {
    case 'gesendet':
      return typeof x.eingang === 'number' && Number.isSafeInteger(x.eingang)
        ? { art: 'gesendet', eingang: x.eingang }
        : x.eingang === undefined
          ? { art: 'gesendet' }
          : undefined;
    case 'uebernommen':
    case 'gleich':
      return { art: x.art };
    case 'vorschlag':
      return typeof x.grund === 'string'
        ? { art: 'vorschlag', grund: x.grund }
        : x.grund === undefined
          ? { art: 'vorschlag' }
          : undefined;
    case 'abgelehnt':
      return typeof x.grund === 'string' ? { art: 'abgelehnt', grund: x.grund } : undefined;
    case 'nummer-neu':
      return typeof x.alt === 'string' && typeof x.neu === 'string'
        ? { art: 'nummer-neu', alt: x.alt, neu: x.neu }
        : undefined;
    default:
      return undefined;
  }
}

/** One stored entry; anything that does not fit is dropped (`undefined`). */
export function ausgangEintragLesen(x: unknown): AusgangEintrag | undefined {
  if (!istObj(x)) return undefined;
  const { kennung, nr, seite, beschreibung, am } = x;
  const ausgang = ausgangLesen(x.ausgang);
  if (
    typeof kennung !== 'string' ||
    typeof nr !== 'number' ||
    !Number.isSafeInteger(nr) ||
    typeof seite !== 'string' ||
    typeof beschreibung !== 'string' ||
    typeof am !== 'string' ||
    ausgang === undefined
  )
    return undefined;
  return { kennung, nr, seite, beschreibung, am, ausgang };
}
