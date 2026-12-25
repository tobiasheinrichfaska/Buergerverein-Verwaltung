// Key epochs of the club key (key change after a block, `docs/ergebnisse/abgleich-verdrahtung.md` § 19).
//
// Epoch 0 is the key made at the founding. After a device (or a user) is blocked, a device with the right
// of the page „Geräte“ makes a NEW random key (epoch n+1) and hands it to every device that is still
// admitted as an ENVELOPE of its own: ECDH P-256 between a fresh ephemeral key and the device's key-agreement
// key from the stock (`geraet:<id>.bezug.tauschSchluessel`) → HKDF → AES-GCM over the 32 raw bytes. The
// blocked device gets no envelope, so it never learns the new key.
//
// The epoch and its envelopes travel as objects of the stock (kind `schluessel`), created by an ordinary
// signed transaction that is itself sealed with the FOUNDING key (epoch 0: it holds no member data, every
// device can read it — also one that lacks a newer key — and only a device with an envelope opens its own):
//   `schluessel:<n>`            the head: `epoche`, `pruefwert` (SHA-256 over club, epoch and key — never the
//                               key), `ausgeschlossen` (the blocked devices at that place, space-separated)
//   `schluessel:<n>:<geraet>`   one envelope: `epoche`, `geraet`, `oeffentlich` (the ephemeral public point),
//                               `umschlag` (iv ‖ AES-GCM ciphertext, base64url)
// Every device judges them at the same place of the server order (`schluesselTeileFehlt`): the epoch is the
// next number, the excluded list is exactly the blocked devices there, no envelope goes to a device that is
// blocked there, nothing of them is ever changed. Two concurrent key changes to the same number: the second
// one meets „object exists, but different“ and is refused as a whole; the rule `wechselNoetig` then shows
// whether yet another one is needed (a device blocked after an epoch was made).
// Pure functions over WebCrypto (`crypto.subtle`), no store.
import { base64url, fromBase64url } from '../echtheit/base64url';
import { TAUSCH_ALGO, istPunkt, oeffentlichImportieren } from '../echtheit/geraetecode';
import { objektAnlegen } from '../modell/bestand';
import type { Bestand, Objekt } from '../modell/typen';
import type { TeilInhalt } from './vorgang';
import { sha256Hex } from '../sha256';
import { benutzerStatus, geraetBenutzer, geraetStatus } from '../rechte/vertrauen';

export const EPOCHE_PRAEFIX = 'schluessel:';
export const epocheObjektId = (n: number) => `${EPOCHE_PRAEFIX}${n}`;
export const umschlagObjektId = (n: number, geraet: string) => `${EPOCHE_PRAEFIX}${n}:${geraet}`;
/** An epoch's number has at most this many digits (a club will not change its key a million times). */
const EPOCHE_TEXT = /^[1-9][0-9]{0,5}$/;
const GERAET = /^[A-Za-z0-9_-]{1,64}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const UMSCHLAG_BYTES = 12 + 32 + 16;

export class EpochenFehler extends Error {}

/** A key of an epoch as a device holds it. */
export interface EpochenSchluessel {
  readonly epoche: number;
  /** The 32 raw bytes. */
  readonly roh: Uint8Array;
  readonly pruefwert: string;
}

/** The check value of an epoch's key: public, the same on every device, identifies the key. */
export function epochePruefwert(verein: string, epoche: number, roh: Uint8Array): string {
  return sha256Hex(`bv-epoche:1|${verein}|${epoche}|${base64url(roh)}`);
}

// ---- reading the stock -----------------------------------------------------------------------------------

export interface EpochenKopf {
  readonly epoche: number;
  readonly pruefwert: string;
  readonly ausgeschlossen: readonly string[];
}

const kopfVon = (o: Objekt | undefined): EpochenKopf | undefined => {
  if (o?.art !== 'schluessel') return undefined;
  const n = Number(o.bezug.epoche);
  return {
    epoche: n,
    pruefwert: o.bezug.pruefwert ?? '',
    ausgeschlossen: (o.bezug.ausgeschlossen ?? '').split(' ').filter((x) => x !== ''),
  };
};

/** The head of epoch `n` in the stock (`undefined` for epoch 0 and for an epoch not there). */
export const epochenKopf = (b: Bestand, n: number): EpochenKopf | undefined =>
  kopfVon(b.objekte.get(epocheObjektId(n)));

/** The newest epoch of the stock (0 = still the founding key). Epochs are gapless (checked when applied). */
export function neuesteEpoche(b: Bestand): number {
  let n = 0;
  while (b.objekte.get(epocheObjektId(n + 1))?.art === 'schluessel') n++;
  return n;
}

/** The devices that must not hold a newer key: blocked, or belonging to a blocked user. Sorted. */
export function ausgeschlosseneGeraete(b: Bestand): string[] {
  const aus: string[] = [];
  for (const o of b.objekte.values()) {
    if (o.art !== 'geraet') continue;
    const g = o.id.slice('geraet:'.length);
    const benutzer = geraetBenutzer(b, g);
    if (
      geraetStatus(b, g) === 'gesperrt' ||
      (benutzer !== undefined && benutzerStatus(b, benutzer) === 'gesperrt')
    )
      aus.push(g);
  }
  return aus.sort();
}

/** The devices that get an envelope: active, their user not blocked, with a key-agreement key. */
export function empfaenger(b: Bestand): { geraet: string; tauschSchluessel: string }[] {
  const raus = new Set(ausgeschlosseneGeraete(b));
  const aus: { geraet: string; tauschSchluessel: string }[] = [];
  for (const o of b.objekte.values()) {
    if (o.art !== 'geraet') continue;
    const g = o.id.slice('geraet:'.length);
    const t = o.bezug.tauschSchluessel;
    if (raus.has(g) || geraetStatus(b, g) !== 'aktiv' || t === undefined || !istPunkt(t)) continue;
    aus.push({ geraet: g, tauschSchluessel: t });
  }
  return aus.sort((x, y) => (x.geraet < y.geraet ? -1 : x.geraet > y.geraet ? 1 : 0));
}

/**
 * Is a key change needed? Yes when a device is excluded now that the newest epoch did not exclude (a block
 * after that epoch was made, or a concurrent one), or when an excluded device has an envelope for the newest
 * epoch (unblocked meanwhile, handed the key, then blocked again; ABG-3): that device may know the newest key.
 */
export function wechselNoetig(b: Bestand): boolean {
  const n = neuesteEpoche(b);
  const bekannt = new Set(n === 0 ? [] : (epochenKopf(b, n)?.ausgeschlossen ?? []));
  return ausgeschlosseneGeraete(b).some(
    (g) => !bekannt.has(g) || (n > 0 && b.objekte.has(umschlagObjektId(n, g))),
  );
}

/** Admitted devices that have no envelope for the newest epoch (they joined meanwhile, or were unblocked). */
export function ohneUmschlag(b: Bestand): { geraet: string; tauschSchluessel: string }[] {
  const n = neuesteEpoche(b);
  if (n === 0) return [];
  return empfaenger(b).filter((e) => !b.objekte.has(umschlagObjektId(n, e.geraet)));
}

/** The envelope of a device for epoch `n`, as the stock holds it. */
export function umschlagVon(
  b: Bestand,
  n: number,
  geraet: string,
): { readonly oeffentlich: string; readonly umschlag: string } | undefined {
  const o = b.objekte.get(umschlagObjektId(n, geraet));
  if (o?.art !== 'schluessel') return undefined;
  const { oeffentlich, umschlag } = o.bezug;
  return oeffentlich !== undefined && umschlag !== undefined
    ? { oeffentlich, umschlag }
    : undefined;
}

// ---- envelopes -------------------------------------------------------------------------------------------

const UTF8 = new TextEncoder();
const umschlagInfo = (verein: string, epoche: number, geraet: string) =>
  UTF8.encode(`bv-umschlag:1|${verein}|${epoche}|${geraet}`);

async function kek(
  privat: CryptoKey,
  oeffentlich: CryptoKey,
  info: Uint8Array,
  nutzen: KeyUsage,
): Promise<CryptoKey> {
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: oeffentlich }, privat, 256);
  const basis = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: info as BufferSource },
    basis,
    { name: 'AES-GCM', length: 256 },
    false,
    [nutzen],
  );
}

/** Seals the raw key of epoch `epoche` for one device (its key-agreement point from the stock). */
export async function umschlagErzeugen(
  roh: Uint8Array,
  o: {
    readonly verein: string;
    readonly epoche: number;
    readonly geraet: string;
    readonly tauschSchluessel: string;
  },
): Promise<{ oeffentlich: string; umschlag: string }> {
  if (roh.length !== 32) throw new EpochenFehler('Der Schlüssel hat nicht 32 Byte.');
  const ziel = await oeffentlichImportieren(o.tauschSchluessel, 'tausch');
  if (!ziel) throw new EpochenFehler(`Gerät ${o.geraet}: der Tauschschlüssel ist ungültig.`);
  const eph = await crypto.subtle.generateKey(TAUSCH_ALGO, true, ['deriveBits']);
  const info = umschlagInfo(o.verein, o.epoche, o.geraet);
  const k = await kek(eph.privateKey, ziel, info, 'encrypt');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: info as BufferSource },
      k,
      roh as BufferSource,
    ),
  );
  const aus = new Uint8Array(12 + ct.length);
  aus.set(iv, 0);
  aus.set(ct, 12);
  return {
    oeffentlich: base64url(new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey))),
    umschlag: base64url(aus),
  };
}

/** Opens this device's envelope with its own (non-extractable) key-agreement key; `undefined` if it does not fit. */
export async function umschlagOeffnen(
  u: { readonly oeffentlich: string; readonly umschlag: string },
  privat: CryptoKey,
  o: { readonly verein: string; readonly epoche: number; readonly geraet: string },
): Promise<Uint8Array | undefined> {
  const eph = await oeffentlichImportieren(u.oeffentlich, 'tausch');
  if (!eph) return undefined;
  let bytes: Uint8Array;
  try {
    bytes = fromBase64url(u.umschlag);
  } catch {
    return undefined;
  }
  if (bytes.length !== UMSCHLAG_BYTES) return undefined;
  const info = umschlagInfo(o.verein, o.epoche, o.geraet);
  try {
    const k = await kek(privat, eph, info, 'decrypt');
    const roh = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: info as BufferSource },
        k,
        bytes.slice(12),
      ),
    );
    return roh.length === 32 ? roh : undefined;
  } catch {
    return undefined;
  }
}

// ---- the stock change ------------------------------------------------------------------------------------

/** An object of kind `schluessel` to create: id and its fixed values. */
export interface SchluesselObjekt {
  readonly id: string;
  readonly bezug: Readonly<Record<string, string>>;
}

/**
 * The objects of a new epoch for the stock `b` (the view of the device that makes it): the head and one
 * envelope per admitted device, this device included. Create them with `schluesselObjekteAnlegen`.
 */
export async function epocheVorbereiten(
  b: Bestand,
  o: { readonly verein: string; readonly roh: Uint8Array },
): Promise<{ epoche: number; objekte: SchluesselObjekt[]; empfaenger: number }> {
  const n = neuesteEpoche(b) + 1;
  const objekte: SchluesselObjekt[] = [
    {
      id: epocheObjektId(n),
      bezug: {
        epoche: String(n),
        pruefwert: epochePruefwert(o.verein, n, o.roh),
        ausgeschlossen: ausgeschlosseneGeraete(b).join(' '),
      },
    },
  ];
  const an = empfaenger(b);
  for (const e of an)
    objekte.push({
      id: umschlagObjektId(n, e.geraet),
      bezug: {
        epoche: String(n),
        geraet: e.geraet,
        ...(await umschlagErzeugen(o.roh, { verein: o.verein, epoche: n, ...e })),
      },
    });
  return { epoche: n, objekte, empfaenger: an.length };
}

/** Envelopes for the newest epoch handed in later, for the devices that have none (`ohneUmschlag`). */
export async function umschlaegeVorbereiten(
  b: Bestand,
  o: { readonly verein: string; readonly roh: Uint8Array },
): Promise<SchluesselObjekt[]> {
  const n = neuesteEpoche(b);
  if (n === 0) return [];
  if (epochenKopf(b, n)?.pruefwert !== epochePruefwert(o.verein, n, o.roh))
    throw new EpochenFehler('Der Schlüssel passt nicht zur neuesten Epoche.');
  const aus: SchluesselObjekt[] = [];
  for (const e of ohneUmschlag(b))
    aus.push({
      id: umschlagObjektId(n, e.geraet),
      bezug: {
        epoche: String(n),
        geraet: e.geraet,
        ...(await umschlagErzeugen(o.roh, { verein: o.verein, epoche: n, ...e })),
      },
    });
  return aus;
}

/** Creates the prepared objects on the stock (synchronous: the step a transaction records). */
export function schluesselObjekteAnlegen(
  b: Bestand,
  objekte: readonly SchluesselObjekt[],
): Bestand {
  let x = b;
  for (const o of objekte) x = objektAnlegen(x, o.id, 'schluessel', { ...o.bezug });
  return x;
}

// ---- judging the parts at their place of the server order --------------------------------------------------

const nurSchluessel = (bezug: Readonly<Record<string, string>>, erlaubt: readonly string[]) => {
  const k = Object.keys(bezug).sort();
  return k.length === erlaubt.length && [...erlaubt].sort().every((x, i) => x === k[i]);
};

/**
 * The rules for objects of kind `schluessel` in one transaction, judged on the stock BEFORE it (the same on
 * every device). `undefined` = fine, else the reason the whole transaction is refused.
 */
export function schluesselTeileFehlt(b: Bestand, teile: readonly TeilInhalt[]): string | undefined {
  let kopf: number | undefined;
  const umschlaege: { n: number; geraet: string; bezug: Readonly<Record<string, string>> }[] = [];
  for (const t of teile) {
    if (t.typ === 'verlauf' || t.typ === 'schwaerzen') continue;
    const istId = t.objektId.startsWith(EPOCHE_PRAEFIX);
    if (t.typ === 'feld') {
      if (istId || b.objekte.get(t.objektId)?.art === 'schluessel')
        return 'Ein Vereinsschlüssel und seine Umschläge werden nie geändert';
      continue;
    }
    if (t.objektart !== 'schluessel') {
      if (istId) return `Objekt ${t.objektId}: falsche Art`;
      continue;
    }
    if (!istId) return `Objekt ${t.objektId}: falsche Kennung für einen Vereinsschlüssel`;
    const rest = t.objektId.slice(EPOCHE_PRAEFIX.length).split(':');
    const nText = rest[0] ?? '';
    if (!EPOCHE_TEXT.test(nText) || t.bezug.epoche !== nText)
      return `Objekt ${t.objektId}: Epoche ungültig`;
    const n = Number(nText);
    if (rest.length === 1) {
      if (kopf !== undefined) return 'Zwei neue Epochen in einem Vorgang';
      if (!nurSchluessel(t.bezug, ['epoche', 'pruefwert', 'ausgeschlossen']))
        return `Objekt ${t.objektId}: Bezug ungültig`;
      if (!HEX64.test(t.bezug.pruefwert ?? '')) return `Objekt ${t.objektId}: Prüfwert ungültig`;
      if (b.objekte.has(t.objektId)) continue; // the same again: judged by the general rule (same = fine)
      if (n !== neuesteEpoche(b) + 1)
        return `Epoche ${n} folgt nicht auf die neueste Epoche ${neuesteEpoche(b)}`;
      if ((t.bezug.ausgeschlossen ?? '') !== ausgeschlosseneGeraete(b).join(' '))
        return 'Der Schlüsselwechsel kennt nicht alle gesperrten Geräte (ein anderes Gerät wurde inzwischen gesperrt)';
      kopf = n;
      continue;
    }
    if (rest.length !== 2 || !GERAET.test(rest[1] ?? '') || t.bezug.geraet !== rest[1])
      return `Objekt ${t.objektId}: Gerät ungültig`;
    if (!nurSchluessel(t.bezug, ['epoche', 'geraet', 'oeffentlich', 'umschlag']))
      return `Objekt ${t.objektId}: Bezug ungültig`;
    if (!istPunkt(t.bezug.oeffentlich)) return `Objekt ${t.objektId}: Schlüssel ungültig`;
    let laenge = -1;
    try {
      laenge = fromBase64url(t.bezug.umschlag ?? '').length;
    } catch {
      /* not base64url */
    }
    if (laenge !== UMSCHLAG_BYTES) return `Objekt ${t.objektId}: Umschlag ungültig`;
    umschlaege.push({ n, geraet: rest[1] as string, bezug: t.bezug });
  }
  if (umschlaege.length === 0) return undefined;
  const ziel = kopf ?? neuesteEpoche(b);
  const zugelassen = new Set(empfaenger(b).map((e) => e.geraet));
  for (const u of umschlaege) {
    if (b.objekte.has(umschlagObjektId(u.n, u.geraet))) continue; // judged by the general rule
    if (u.n !== ziel || ziel === 0)
      return `Umschlag für Epoche ${u.n}: nur für die neueste Epoche (${ziel})`;
    if (!zugelassen.has(u.geraet))
      return `Gerät ${u.geraet} ist gesperrt oder nicht zugelassen: es bekommt keinen neuen Vereinsschlüssel`;
  }
  return undefined;
}

// ---- packages of a key change ----------------------------------------------------------------------------

/**
 * Does a transaction hold nothing but objects of a key epoch (a key change, envelopes handed in)? Such a
 * transaction is sealed with the FOUNDING key (epoch 0), which every device of the club ever had: a device
 * that lacks a newer key can still read the envelope meant for it. It holds no member data, and the envelopes
 * only open with the key-agreement key of the device they are for.
 */
export function nurSchluesselTeile(teile: readonly (TeilInhalt | null)[]): boolean {
  return (
    teile.length > 0 &&
    teile.every((t) => t !== null && t.typ === 'anlegen' && t.objektart === 'schluessel')
  );
}

/** The envelope for device `geraet` and epoch `n` among the parts of a transaction not applied yet. */
export function umschlagInTeilen(
  teile: readonly (TeilInhalt | null)[],
  n: number,
  geraet: string,
): { readonly oeffentlich: string; readonly umschlag: string } | undefined {
  const id = umschlagObjektId(n, geraet);
  for (const t of teile) {
    if (t?.typ !== 'anlegen' || t.objektart !== 'schluessel' || t.objektId !== id) continue;
    const { oeffentlich, umschlag } = t.bezug;
    if (oeffentlich !== undefined && umschlag !== undefined) return { oeffentlich, umschlag };
  }
  return undefined;
}
