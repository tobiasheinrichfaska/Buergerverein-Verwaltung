// Users and devices as data in the stock (merge case Z3): the objects `benutzer:<id>`
// and `geraet:<id>` hold, as signed data that travels like everything else, which user a device belongs
// to, whether the device is active or blocked, and its public keys. The rights themselves stay in the
// objects `rechte:<user>` (`rechte.ts`). Readers only; changing is `geraeteVerwalten.ts`.
//
// Device object `geraet:<id>`: `bezug` (fixed) `signaturSchluessel` (ECDSA P-256, uncompressed point,
// base64url), `tauschSchluessel` (ECDH, optional), `pruefcode` (fingerprint shown when coupling),
// `ersetzt` (the blocked device this one replaces, decision 8); fields `benutzer`, `status`
// (`aktiv` | `gesperrt`), `name`. Status and owner are read from the LAST entry of the field and not by a
// day: the device's own clock must not be able to delay a block (the history is in the log).
// User object `benutzer:<id>`: fields `name`, `status` (`aktiv` | `gesperrt`).
// The club's id is the field `vereinskennung` of the object `verein`, written once by the genesis.
import { kennungNormal } from '../benutzer/regeln';
import type { Bestand, Feld, Wert } from '../modell/typen';

export const VEREIN_OBJEKT = 'verein';
export const KENNUNG_FELD = 'vereinskennung';
export const STATUS_AKTIV = 'aktiv';
export const STATUS_GESPERRT = 'gesperrt';

export type Status = 'unbekannt' | 'aktiv' | 'gesperrt';

export const benutzerObjektId = (kennung: string) => `benutzer:${kennungNormal(kennung)}`;
export const geraetObjektId = (kennung: string) => `geraet:${kennung}`;

/** The value of the last entry of a list (what „now“ means for the fields of this file). */
export function letzterWert(f: Feld | undefined): Wert | undefined {
  return f && f.length > 0 ? f[f.length - 1]?.wert : undefined;
}

const text = (w: Wert | undefined) => (typeof w === 'string' ? w : undefined);

/** The club's id as the genesis wrote it; `undefined` before the genesis. */
export function vereinskennung(b: Bestand): string | undefined {
  return text(letzterWert(b.objekte.get(VEREIN_OBJEKT)?.felder[KENNUNG_FELD]));
}

/** Is there a device object? From then on devices are checked (before: the old, open behaviour). */
export function geraeteAktiv(b: Bestand): boolean {
  for (const o of b.objekte.values()) if (o.art === 'geraet') return true;
  return false;
}

function statusVon(f: Feld | undefined): Status {
  const w = letzterWert(f);
  return w === STATUS_AKTIV || w === STATUS_GESPERRT ? w : 'unbekannt';
}

export function geraetStatus(b: Bestand, geraet: string): Status {
  const o = b.objekte.get(geraetObjektId(geraet));
  return o?.art === 'geraet' ? statusVon(o.felder.status) : 'unbekannt';
}

/** The user (normalised id) the device belongs to. */
export function geraetBenutzer(b: Bestand, geraet: string): string | undefined {
  const o = b.objekte.get(geraetObjektId(geraet));
  const k = o?.art === 'geraet' ? text(letzterWert(o.felder.benutzer)) : undefined;
  return k === undefined ? undefined : kennungNormal(k);
}

export function geraetSchluessel(b: Bestand, geraet: string): string | undefined {
  const o = b.objekte.get(geraetObjektId(geraet));
  return o?.art === 'geraet' ? o.bezug.signaturSchluessel : undefined;
}

export function benutzerStatus(b: Bestand, benutzer: string): Status {
  const o = b.objekte.get(benutzerObjektId(benutzer));
  return o?.art === 'benutzer' ? statusVon(o.felder.status) : 'unbekannt';
}

/** The devices of a user (ids), in the order of the stock. */
export function geraeteVon(b: Bestand, benutzer: string): string[] {
  const k = kennungNormal(benutzer);
  return [...b.objekte.values()]
    .filter((o) => o.art === 'geraet' && geraetBenutzer(b, o.id.slice('geraet:'.length)) === k)
    .map((o) => o.id.slice('geraet:'.length));
}

/** Is this user blocked? Only when users exist as data; otherwise nobody is. */
export function benutzerGesperrt(b: Bestand, benutzer: string): boolean {
  return geraeteAktiv(b) && benutzerStatus(b, benutzer) === 'gesperrt';
}

/**
 * May a transaction of `benutzer` from `geraet` count at this place of the server order? The reason in
 * words when not, `undefined` when yes (also while no device exists yet: the open behaviour of before).
 * The device must be known and active, must belong to the user, and the user must not be blocked.
 */
export function vorgangZulaessig(b: Bestand, geraet: string, benutzer: string): string | undefined {
  if (!geraeteAktiv(b)) return undefined;
  const s = geraetStatus(b, geraet);
  if (s === 'unbekannt') return `Gerät ${geraet} ist unbekannt`;
  if (s === 'gesperrt') return `Gerät ${geraet} ist gesperrt`;
  const eigentuemer = geraetBenutzer(b, geraet);
  if (eigentuemer !== kennungNormal(benutzer))
    return `Gerät ${geraet} gehört nicht dem Benutzer ${benutzer}`;
  const u = benutzerStatus(b, benutzer);
  if (u === 'unbekannt') return `Benutzer ${benutzer} ist unbekannt`;
  if (u === 'gesperrt') return `Benutzer ${benutzer} ist gesperrt`;
  return undefined;
}
