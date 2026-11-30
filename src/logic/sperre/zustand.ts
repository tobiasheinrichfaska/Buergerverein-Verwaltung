// The state of the write lock from this device's point of view (decision F′), pure: from what the server last
// said and what this device holds, one of a few states the surface is built from. Nothing here asks the
// server or reads a clock.
import type { SperreArt, SperreStand } from '../server/protokoll';

/** The lock this device holds (kept on the device: an offline lock outlives the page). */
export interface Gehalten {
  readonly marke: string;
  readonly art: SperreArt;
  readonly benutzer: string;
  /** Server seconds. */
  readonly seit: number;
  /** Planned end of an offline lock, server seconds. */
  readonly bis: number | null;
}

export interface SperreAntwort {
  readonly sperre: SperreStand;
  readonly kopf: number;
  /** Server seconds. */
  readonly serverzeit: number;
  readonly meine?: { readonly gueltig: boolean; readonly aufgehoben: boolean };
}

export type VerlorenGrund = 'andere' | 'abgelaufen';

export type SperreZustand =
  /** No club server or the club's rights are off: the app works as before, nothing is locked. */
  | { readonly art: 'inaktiv' }
  /** Not known yet: asking, no connection, or the login at the server ran out. Read-only. */
  | { readonly art: 'unbekannt'; readonly grund: 'laedt' | 'netz' | 'sitzung' }
  | { readonly art: 'frei' }
  | { readonly art: 'meine-online'; readonly seit: number; readonly ohneKontaktS: number }
  | {
      readonly art: 'meine-offline';
      readonly seit: number;
      readonly bis: number | null;
      readonly ohneKontakt: boolean;
    }
  | { readonly art: 'fremd-online'; readonly benutzer: string; readonly seit: number }
  | {
      readonly art: 'fremd-offline';
      readonly benutzer: string;
      readonly seit: number;
      readonly bis: number | null;
    }
  /** The online lock is gone (somebody else took it, it ran out): own input stays as a draft. */
  | { readonly art: 'verloren'; readonly grund: VerlorenGrund; readonly durch?: string }
  /** A user with write right lifted this device's offline lock: the changes wait as a draft. */
  | { readonly art: 'aufgehoben'; readonly durch?: string };

export interface BewertenEingabe {
  /** Is the lock regime on (club server, rights on)? */
  readonly aktiv: boolean;
  readonly antwort?: SperreAntwort;
  readonly gehalten?: Gehalten;
  /** The last ask failed: no connection, or the login ran out. */
  readonly fehler?: 'netz' | 'sitzung';
  /** Seconds since the server last answered a sign of life of the online lock held here. */
  readonly ohneKontaktS?: number;
}

const halter = (a: SperreAntwort | undefined): string | undefined =>
  a && !a.sperre.frei ? a.sperre.benutzer : undefined;

export function sperreBewerten(e: BewertenEingabe): SperreZustand {
  if (!e.aktiv) return { art: 'inaktiv' };
  const a = e.antwort;
  const g = e.gehalten;
  if (g) {
    const m = a?.meine;
    if (m?.aufgehoben) {
      const durch = halter(a);
      return durch === undefined ? { art: 'aufgehoben' } : { art: 'aufgehoben', durch };
    }
    if (m && !m.gueltig) {
      const durch = halter(a);
      return durch === undefined
        ? { art: 'verloren', grund: 'abgelaufen' }
        : { art: 'verloren', grund: 'andere', durch };
    }
    // valid, or not known (no connection): an offline lock stays by design, an online one until the server says otherwise
    if (g.art === 'offline')
      return { art: 'meine-offline', seit: g.seit, bis: g.bis, ohneKontakt: m === undefined };
    return { art: 'meine-online', seit: g.seit, ohneKontaktS: e.ohneKontaktS ?? 0 };
  }
  if (!a) return { art: 'unbekannt', grund: e.fehler ?? 'laedt' };
  if (a.sperre.frei) return { art: 'frei' };
  return a.sperre.art === 'online'
    ? { art: 'fremd-online', benutzer: a.sperre.benutzer, seit: a.sperre.seit }
    : { art: 'fremd-offline', benutzer: a.sperre.benutzer, seit: a.sperre.seit, bis: a.sperre.bis };
}

/** May this device write (inputs enabled, packages sent)? Without the lock regime always; else only the holder. */
export function schreibenErlaubt(z: SperreZustand): boolean {
  return z.art === 'inaktiv' || z.art === 'meine-online' || z.art === 'meine-offline';
}
