// The club key and the club's id on this device (#20a). Kept in the store under `abgleich:verein`, an encrypted blob of the vault
// like the stock; never sent to the server. A device
// gets it by founding the club (`maschine.gruenden`) or by coupling (`kopplungAnnehmen`).
// Key epochs (§ 19 of `abgleich-verdrahtung.md`): the founding key is epoch 0 (`schluessel`); the keys of
// later epochs, each with its public check value, are kept next to it (`epochen`). A device learns them from
// its envelope in the stock (`Maschine.epochenAufnehmen`) or from the coupling text.
import { base64url, fromBase64url } from '../../logic/echtheit/base64url';
import {
  vereinsschluesselAus,
  vereinsschluesselRoh,
  type Vereinsschluessel,
} from '../../logic/abgleich/paket';
import { epochePruefwert, type EpochenSchluessel } from '../../logic/abgleich/epochen';
import { tresorVon, type Kasten } from '../ablage';
import { GesperrtFehler, UnlesbarFehler } from '../tresor';

export const PLATZ_VEREIN = 'abgleich:verein';

export interface VereinsZugang {
  readonly verein: string;
  readonly schluessel: Vereinsschluessel;
}

interface Gespeichert {
  readonly verein: string;
  readonly schluessel: string;
  readonly epochen?: readonly { epoche: number; schluessel: string; pruefwert: string }[];
}

/** The stored club access as it is; `undefined` when there is none or the vault is closed or cannot open it. */
async function gespeichertLaden(k: Kasten): Promise<Partial<Gespeichert> | undefined> {
  try {
    const klar = await tresorVon(k).lesenText(PLATZ_VEREIN);
    return klar === undefined ? undefined : (JSON.parse(klar) as Partial<Gespeichert>);
  } catch (e) {
    if (e instanceof UnlesbarFehler || e instanceof GesperrtFehler) return undefined;
    throw e;
  }
}

async function gespeichertSchreiben(k: Kasten, g: Gespeichert): Promise<void> {
  await tresorVon(k).schreiben(PLATZ_VEREIN, JSON.stringify(g));
}

/** The club key and id; `undefined` when this device is not set up for the server yet. */
export async function vereinsZugangLaden(k: Kasten): Promise<VereinsZugang | undefined> {
  const g = await gespeichertLaden(k);
  if (typeof g?.verein !== 'string' || typeof g.schluessel !== 'string') return undefined;
  return {
    verein: g.verein,
    schluessel: await vereinsschluesselAus(fromBase64url(g.schluessel)),
  };
}

/**
 * Stores the club key (the founding key, epoch 0, raw 32 bytes), the club's id and — from a coupling — the
 * keys of later epochs. Replaces what was stored.
 */
export async function vereinsZugangSpeichern(
  k: Kasten,
  verein: string,
  roh: Uint8Array,
  epochen: readonly EpochenSchluessel[] = [],
): Promise<void> {
  await gespeichertSchreiben(k, {
    verein,
    schluessel: base64url(roh),
    ...(epochen.length > 0
      ? {
          epochen: epochen
            .filter((e) => e.epoche > 0)
            .map((e) => ({
              epoche: e.epoche,
              schluessel: base64url(e.roh),
              pruefwert: e.pruefwert,
            })),
        }
      : {}),
  });
}

/**
 * The keys of every epoch this device holds, newest first, epoch 0 (the founding key) last; each with its
 * check value. `undefined` when the device holds no club key.
 */
export async function epochenLaden(k: Kasten): Promise<EpochenSchluessel[] | undefined> {
  const g = await gespeichertLaden(k);
  if (typeof g?.verein !== 'string' || typeof g.schluessel !== 'string') return undefined;
  const roh0 = fromBase64url(g.schluessel);
  const aus: EpochenSchluessel[] = [
    { epoche: 0, roh: roh0, pruefwert: epochePruefwert(g.verein, 0, roh0) },
  ];
  for (const e of Array.isArray(g.epochen) ? g.epochen : [])
    if (
      Number.isInteger(e.epoche) &&
      e.epoche > 0 &&
      typeof e.schluessel === 'string' &&
      typeof e.pruefwert === 'string'
    )
      aus.push({ epoche: e.epoche, roh: fromBase64url(e.schluessel), pruefwert: e.pruefwert });
  return aus.sort((x, y) => y.epoche - x.epoche);
}

/** Keeps the key of an epoch (from this device's envelope); one of the same epoch is replaced. */
export async function epocheSpeichern(k: Kasten, e: EpochenSchluessel): Promise<void> {
  const g = await gespeichertLaden(k);
  if (typeof g?.verein !== 'string' || typeof g.schluessel !== 'string')
    throw new Error('Dieses Gerät hat den Vereinsschlüssel noch nicht.');
  if (e.epoche < 1 || e.roh.length !== 32) throw new Error('Ungültige Epoche');
  const alt = (Array.isArray(g.epochen) ? g.epochen : []).filter((x) => x.epoche !== e.epoche);
  await gespeichertSchreiben(k, {
    verein: g.verein,
    schluessel: g.schluessel,
    epochen: [
      ...alt,
      { epoche: e.epoche, schluessel: base64url(e.roh), pruefwert: e.pruefwert },
    ].sort((x, y) => x.epoche - y.epoche),
  });
}

/** Removes the club access (only for a founding that did not finish, see `PLATZ_GRUENDUNG`). */
export async function vereinsZugangVerwerfen(k: Kasten): Promise<void> {
  await tresorVon(k).entfernen(PLATZ_VEREIN);
}

/**
 * Plain store key set while a founding writes the club access and then the stock (ABG-8): its value is the
 * new club's id. Left behind when the tab closed or the store was full in between.
 */
export const PLATZ_GRUENDUNG = 'abgleich:gruendung-laeuft';

/** A new random club key and club id for a club that is founded now. */
export function neuerVereinsZugang(): { verein: string; roh: Uint8Array } {
  const z = crypto.getRandomValues(new Uint8Array(16));
  return {
    verein: `v-${[...z].map((b) => b.toString(16).padStart(2, '0')).join('')}`,
    roh: vereinsschluesselRoh(),
  };
}

/** The raw club key, for coupling a further device (the inviting device hands it over sealed). */
export async function vereinsschluesselRohLaden(k: Kasten): Promise<Uint8Array | undefined> {
  const g = await gespeichertLaden(k);
  return typeof g?.schluessel === 'string' ? fromBase64url(g.schluessel) : undefined;
}
