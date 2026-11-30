// Device overview: list, sort „longest offline first“, highlight at 7 / 10 days, lock / unlock log.
import { SPERRE_AB_TAGEN, TAG_MS, WARNUNG_AB_TAGEN, zeitpunkt } from './frist';

export interface Geraet {
  readonly kennung: string;
  readonly geraetename: string;
  readonly benutzer: string;
  /** Local ISO time. */
  readonly angemeldetSeit: string;
  /** Local ISO time; empty = never. */
  readonly letzterKontakt: string;
  readonly gesperrt: boolean;
}

export interface Sperrereignis {
  readonly art: 'gesperrt' | 'entsperrt';
  readonly kennung: string;
  /** Who did it. */
  readonly benutzer: string;
  /** Local ISO time. */
  readonly zeit: string;
}

export type Hervorhebung = 'keine' | 'warnung' | 'gesperrt';

export interface GeraeteZeile extends Geraet {
  /** Whole days offline; `undefined` if never in contact. */
  readonly tageOffline: number | undefined;
  readonly hervorhebung: Hervorhebung;
}

export function geraeteZeilen(geraete: readonly Geraet[], jetztMs: number): GeraeteZeile[] {
  const zeilen = geraete.map((g): GeraeteZeile => {
    const t = g.letzterKontakt ? zeitpunkt(g.letzterKontakt) : NaN;
    const tageOffline = Number.isNaN(t)
      ? undefined
      : Math.max(0, Math.floor((jetztMs - t) / TAG_MS));
    const hervorhebung: Hervorhebung =
      g.gesperrt || tageOffline === undefined || tageOffline >= SPERRE_AB_TAGEN
        ? 'gesperrt'
        : tageOffline >= WARNUNG_AB_TAGEN
          ? 'warnung'
          : 'keine';
    return { ...g, tageOffline, hervorhebung };
  });
  // longest offline first; never in contact counts as longest; ties by device name, then id
  return zeilen.sort(
    (a, b) =>
      (b.tageOffline ?? Infinity) - (a.tageOffline ?? Infinity) ||
      a.geraetename.localeCompare(b.geraetename, 'de') ||
      a.kennung.localeCompare(b.kennung),
  );
}

export interface Geraetestand {
  readonly geraete: readonly Geraet[];
  readonly ereignisse: readonly Sperrereignis[];
}

function umschalten(
  s: Geraetestand,
  kennung: string,
  gesperrt: boolean,
  benutzer: string,
  zeit: string,
): Geraetestand {
  const g = s.geraete.find((x) => x.kennung === kennung);
  if (!g) throw new Error(`Unbekanntes Gerät: ${kennung}`);
  if (g.gesperrt === gesperrt)
    throw new Error(gesperrt ? 'Das Gerät ist schon gesperrt.' : 'Das Gerät ist nicht gesperrt.');
  if (!benutzer.trim()) throw new Error('Benutzer fehlt.');
  return {
    geraete: s.geraete.map((x) => (x.kennung === kennung ? { ...x, gesperrt } : x)),
    ereignisse: [
      ...s.ereignisse,
      { art: gesperrt ? 'gesperrt' : 'entsperrt', kennung, benutzer, zeit },
    ],
  };
}

export const sperren = (s: Geraetestand, kennung: string, benutzer: string, zeit: string) =>
  umschalten(s, kennung, true, benutzer, zeit);

export const entsperren = (s: Geraetestand, kennung: string, benutzer: string, zeit: string) =>
  umschalten(s, kennung, false, benutzer, zeit);

/** Locks every device of a user (events one per device); returns the stand unchanged if none to lock. */
export function benutzerSperren(
  s: Geraetestand,
  geraetBenutzer: string,
  durch: string,
  zeit: string,
): Geraetestand {
  return s.geraete
    .filter((g) => g.benutzer === geraetBenutzer && !g.gesperrt)
    .reduce((acc, g) => sperren(acc, g.kennung, durch, zeit), s);
}
