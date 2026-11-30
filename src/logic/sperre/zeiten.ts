// Time rules of the write lock (decision F′, owner decision 2026-11-21), pure: when a sign of life is due, when the
// device lets go by itself, the longest online lock. Nothing here reads a clock; every time is passed in.

/** A sign of life every 45 seconds while the lock is really used (the server frees it 5 minutes after the last). */
export const SIGNAL_MS = 45_000;
/** Without input and without unsaved changes for this long the device gives the lock back by itself. */
export const RUHE_MS = 3 * 60_000;
/** The longest an online lock is held without being asked whether it is still wanted. */
export const HOECHSTDAUER_MS = 60 * 60_000;
/** How long the question „weiterschreiben?“ waits; without an answer the lock is given back. */
export const RUECKFRAGE_MS = 3 * 60_000;
/** The server asks again every 30 seconds who holds the lock (while the page is open). */
export const STATUS_TAKT_MS = 30_000;
/** A full state is laid down at release when this many packages or this long have passed since the last one. */
export const VOLLSTAND_NACH_PAKETEN = 200;
export const VOLLSTAND_NACH_MS = 86_400_000;

export interface TaktEingabe {
  readonly jetzt: number;
  /** When the lock was taken, or the question was answered with „weiter“ (device clock). */
  readonly seit: number;
  readonly letztesSignal: number;
  /** The last input (key, pointer) on this page. */
  readonly letzteAktivitaet: number;
  /** Own changes not yet sent to the server. */
  readonly ungespeichert: boolean;
  /** Since when the question „weiterschreiben?“ is open. */
  readonly rueckfrageSeit?: number;
}

/** What to do at this beat: `signal` (send a sign of life), `rueckfrage` (ask), `freigeben` (give the lock back), `nichts`. */
export type Takt = 'signal' | 'rueckfrage' | 'freigeben' | 'nichts';

export function taktEntscheiden(e: TaktEingabe): Takt {
  // while the question is open no sign of life is sent: an unanswered lock runs out by itself
  if (e.rueckfrageSeit !== undefined)
    return e.jetzt - e.rueckfrageSeit >= RUECKFRAGE_MS ? 'freigeben' : 'nichts';
  if (e.jetzt - e.seit >= HOECHSTDAUER_MS) return 'rueckfrage';
  const bearbeitet = e.ungespeichert || e.jetzt - e.letzteAktivitaet < RUHE_MS;
  if (!bearbeitet) return 'freigeben';
  return e.jetzt - e.letztesSignal >= SIGNAL_MS ? 'signal' : 'nichts';
}

/** Is a full state due when the lock is given back? (200 packages or one day since the last one, and something new.) */
export function vollstandBeiFreigabeFaellig(
  letzter: { readonly eingang: number; readonly zeitMs: number } | undefined,
  kopf: number,
  jetztMs: number,
): boolean {
  if (kopf <= 0) return false;
  if (letzter === undefined) return true;
  if (kopf <= letzter.eingang) return false;
  return (
    kopf - letzter.eingang >= VOLLSTAND_NACH_PAKETEN ||
    jetztMs - letzter.zeitMs >= VOLLSTAND_NACH_MS
  );
}

/** The server's „now“ in milliseconds from the offset noted at the last answer (server minus device clock). */
export const serverJetztMs = (versatzMs: number, geraetMs: number): number => geraetMs + versatzMs;
/** Same, in seconds as the server counts them. */
export const serverJetztS = (versatzMs: number, geraetMs: number): number =>
  Math.floor(serverJetztMs(versatzMs, geraetMs) / 1000);
