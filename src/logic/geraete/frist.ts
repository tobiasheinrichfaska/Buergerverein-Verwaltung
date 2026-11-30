// Grace period of 10 days without contact to the club's server: the device deletes its
// data. Only the club's block (`anlass: 'server'`) also LOCKS the device; after the grace period, a set-back
// clock or no contact ever the device stays enrolled and unlocked and fills itself anew after a login
// (club decision of 21.11.2026, `io/wiederbefuellen.ts`).
// Times are epoch milliseconds. The server's time is what counts; the device clock is only used to
// notice that it was set back.

export const TAG_MS = 24 * 60 * 60 * 1000;
export const WARNUNG_AB_TAGEN = 7;
export const SPERRE_AB_TAGEN = 10;

/** The server's clock, abstract: `undefined` when the server cannot be reached. Real one comes with the server. */
export interface ServerZeit {
  jetzt(): Promise<number | undefined>;
}

/** Why a device has to delete its data. */
export type LoeschAnlass = 'server' | 'karenz' | 'uhr' | 'nie';

/**
 * `ok`: nothing to do. `warnung`: from day 7, the device should reach the server. `loeschen`: the device
 * deletes its data (club decision 20.11.2026): blocked by the server (`server`: locked), 10 days
 * without contact (`karenz`), a set-back clock (`uhr`) or no contact ever (`nie`): these three do not lock.
 */
export type FristStand =
  | { readonly art: 'ok'; readonly tage: number; readonly restTage: number; readonly grund: string }
  | {
      readonly art: 'warnung';
      readonly tage: number;
      readonly restTage: number;
      readonly grund: string;
    }
  | {
      readonly art: 'loeschen';
      readonly tage: number;
      readonly restTage: number;
      readonly grund: string;
      readonly anlass: LoeschAnlass;
    };

/** Local ISO time `JJJJ-MM-TTTHH:MM:SS` (see `logic/zeit.ts`) → milliseconds; NaN if invalid. */
export function zeitpunkt(iso: string): number {
  return Date.parse(iso);
}

export interface FristOptionen {
  /** The server blocked this device. */
  readonly gesperrtVomServer?: boolean;
  /** A set-back clock was seen and no server contact has happened since (kept by the device). */
  readonly uhrZurueckGesehen?: boolean;
}

/**
 * @param letzterKontakt last successful contact (server time); `undefined` = never
 * @param serverJetzt best known server time now (offline: the last server time plus the elapsed device time)
 * @param geraetJetzt the device clock now
 * @param letzteNutzung the device clock at the last use (`undefined` = never used)
 */
export function fristStand(
  letzterKontakt: number | undefined,
  serverJetzt: number,
  geraetJetzt: number,
  letzteNutzung: number | undefined,
  optionen: FristOptionen = {},
): FristStand {
  const tage =
    letzterKontakt === undefined
      ? 0
      : Math.max(0, Math.floor((serverJetzt - letzterKontakt) / TAG_MS));
  const rest = SPERRE_AB_TAGEN - tage;
  if (optionen.gesperrtVomServer)
    return {
      art: 'loeschen',
      tage,
      restTage: Math.min(rest, 0),
      grund: 'Vom Verein gesperrt. Die Daten auf diesem Gerät werden gelöscht.',
      anlass: 'server',
    };
  // a set-back clock counts as a lock — and, once seen, until the next server contact (restoring the
  // clock must not lift it, and the time behind the wrong clock is not trusted)
  if (optionen.uhrZurueckGesehen || (letzteNutzung !== undefined && geraetJetzt < letzteNutzung))
    return {
      art: 'loeschen',
      tage,
      restTage: Math.min(rest, 0),
      grund: 'Die Uhr des Geräts wurde zurückgestellt. Die Daten auf diesem Gerät werden gelöscht.',
      anlass: 'uhr',
    };
  if (letzterKontakt === undefined)
    return {
      art: 'loeschen',
      tage: 0,
      restTage: 0,
      grund: 'Noch kein Kontakt zum Vereinsserver. Die Daten auf diesem Gerät werden gelöscht.',
      anlass: 'nie',
    };
  if (tage >= SPERRE_AB_TAGEN)
    return {
      art: 'loeschen',
      tage,
      restTage: Math.min(rest, 0),
      grund: `Seit ${tage} Tagen kein Kontakt zum Vereinsserver. Die Daten auf diesem Gerät werden gelöscht.`,
      anlass: 'karenz',
    };
  if (tage >= WARNUNG_AB_TAGEN)
    return {
      art: 'warnung',
      tage,
      restTage: rest,
      grund: `In ${rest} ${rest === 1 ? 'Tag' : 'Tagen'} werden die Daten auf diesem Gerät gelöscht – bitte jetzt mit dem Vereinsserver abgleichen. Nicht abgeglichene Änderungen gehen dann verloren.`,
    };
  return { art: 'ok', tage, restTage: rest, grund: '' };
}
