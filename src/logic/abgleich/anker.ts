// The trust anchors of a device that lost its stock: the signing keys of the club's devices that are not blocked.
// A full state and its confirming marks are checked with them (`Maschine.beitreten`). They are public values;
// the device keeps them next to its own keys (`io/abgleich/anker.ts`), so a refill after the 10-day deletion
// can check what the server holds. Pure logic.
import { geraetSchluessel, geraetStatus } from '../rechte/vertrauen';
import type { Bestand } from '../modell/typen';

export interface Anker {
  readonly kennung: string;
  readonly signaturSchluessel: string;
}

const MAX_ANKER = 200;

/** The keys of the devices of the stock that are active (at most 200). */
export function ankerAus(b: Bestand): Anker[] {
  const aus: Anker[] = [];
  for (const o of b.objekte.values()) {
    if (o.art !== 'geraet') continue;
    const kennung = o.id.slice('geraet:'.length);
    const key = geraetSchluessel(b, kennung);
    if (key !== undefined && geraetStatus(b, kennung) === 'aktiv')
      aus.push({ kennung, signaturSchluessel: key });
  }
  return aus.sort((x, y) => x.kennung.localeCompare(y.kennung)).slice(0, MAX_ANKER);
}

/** Strict reading of the stored list; anything else yields `undefined`. */
export function ankerLesen(roh: unknown): Anker[] | undefined {
  if (!Array.isArray(roh) || roh.length > MAX_ANKER) return undefined;
  const aus: Anker[] = [];
  for (const x of roh) {
    const o = x as Partial<Anker> | null;
    if (
      typeof o !== 'object' ||
      o === null ||
      typeof o.kennung !== 'string' ||
      typeof o.signaturSchluessel !== 'string' ||
      o.kennung === '' ||
      o.signaturSchluessel === ''
    )
      return undefined;
    aus.push({ kennung: o.kennung, signaturSchluessel: o.signaturSchluessel });
  }
  return aus;
}
