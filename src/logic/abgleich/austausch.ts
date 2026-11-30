// The exchange file (without a server): a device bundles its own changes into one JSON
// package; another device reads it strictly and takes every foreign change in as a *proposal* that
// stays not applicable until a user confirms it one by one. The package carries a SHA-256 checksum
// over its canonical content: it detects accidental damage, NOT forgery (anyone can recompute it);
// who sent a package (`geraet`, `erfasstVon`) is the file's own claim. Authenticity comes from the
// sender's signature (`absender` + `signatur`, checked by `logic/echtheit`), from the passphrase of an
// encrypted file (AES-GCM) and from the user confirming every proposal. Packages without a signature
// (older files) stay readable; the receiver treats them as „unsigniert“.
import { eintraegePruefen, istFeldname, istTag } from '../modell/eintraege';
import { kanonisch } from '../modell/kanonisch';
import { objektAnlegen, vorschlagEinreichen, type Wer } from '../modell/bestand';
import { istObjektart } from '../modell/objektarten';
import type { Aenderung, Bestand, Eintrag, Feld, Objektart } from '../modell/typen';

export const AUSTAUSCH_FORMAT = 'bv-austausch:1';

/** The definition of an object a change refers to (no field values — those come with the changes). */
export interface ObjektDefinition {
  readonly id: string;
  readonly art: Objektart;
  readonly bezug: Readonly<Record<string, string>>;
}

/** The sending device as the file claims it (equal to its device code); only `logic/echtheit` judges it. */
export interface Absender {
  readonly kennung: string;
  readonly name: string;
  /** ECDSA P-256 public key, uncompressed point, base64url. */
  readonly signaturSchluessel: string;
  /** ECDH P-256 public key, uncompressed point, base64url. */
  readonly tauschSchluessel: string;
}

/** Signs the bytes of a package (ECDSA P-256, IEEE-P1363) and names the signing device. */
export interface Signierer {
  readonly absender: Absender;
  /** The signature over `bytes`, base64url. */
  readonly signieren: (bytes: Uint8Array) => Promise<string>;
}

export interface Austauschpaket {
  readonly format: typeof AUSTAUSCH_FORMAT;
  /** The sending device. */
  readonly geraet: string;
  readonly erstelltAm: string;
  readonly objekte: readonly ObjektDefinition[];
  readonly aenderungen: readonly Aenderung[];
  /** SHA-256 (hex) over the canonical text of everything above. */
  readonly pruefsumme: string;
  /** Present together with `signatur` or not at all. */
  readonly absender?: Absender;
  /** Signature (base64url) over everything but itself — see `signaturBytes`. */
  readonly signatur?: string;
}

/** Where the last export stopped: the next one takes only changes after this one. */
export interface Marke {
  readonly erfasstAm: string;
  readonly id: string;
}

/** The note of a proposal whose sender was not checked. */
export const ECHTHEIT_UNGEPRUEFT = 'Echtheit: nicht geprüft';
export const ECHTHEIT_VORSATZ = 'Echtheit: ';

export class AustauschFehler extends Error {}

const QUELLEN = new Set(['app', 'spg-stand', 'spg-protokoll', 'werkseinstellung']);

export { kanonisch };

async function sha256(text: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

const SIGNATUR_KOPF = 'bv-austausch-signatur:1\n';

/**
 * The bytes a signature covers: ALL of the package except the signature itself (so also the checksum,
 * `geraet` and `absender`), in canonical form, behind a version line.
 */
export function signaturBytes(p: Omit<Austauschpaket, 'signatur'>): Uint8Array {
  return new TextEncoder().encode(SIGNATUR_KOPF + kanonisch(p));
}

const inhalt = (p: Omit<Austauschpaket, 'pruefsumme'>) =>
  kanonisch({
    format: p.format,
    geraet: p.geraet,
    erstelltAm: p.erstelltAm,
    objekte: p.objekte,
    aenderungen: p.aenderungen,
  });

/**
 * Bundles this device's own changes: in force, made in the app, and not the result of confirming a
 * foreign proposal (those came from another device and must not bounce back). With `seit` only the
 * changes after that mark, in the order of the log.
 */
export async function aenderungenExportieren(
  b: Bestand,
  seit: Marke | undefined,
  geraet: string,
  erstelltAm: string = new Date().toISOString(),
  signierer?: Signierer,
): Promise<Austauschpaket> {
  if (!geraet) throw new AustauschFehler('Gerätename fehlt');
  // the log is append-only: „since the mark“ means after that change's place in it, not after its time
  // (a device clock that was wrong or corrected must not make later changes vanish from „nur neue“)
  const ab = seit === undefined ? 0 : b.protokoll.findIndex((a) => a.id === seit.id) + 1;
  const aenderungen = b.protokoll
    .slice(ab)
    .filter((a) => a.status === 'angewendet' && a.quelle === 'app' && a.vorschlagId === undefined)
    // the receipt data of Weg D (`eingang`, `vorgang`, `ergebnis`) is local: `bv-austausch:1` knows none
    .map((a): Aenderung => {
      const { eingang: _e, vorgang: _v, ergebnis: _r, ...rest } = a;
      void [_e, _v, _r];
      return rest;
    });
  const ids = new Set(aenderungen.map((a) => a.objektId));
  const objekte: ObjektDefinition[] = [];
  for (const id of [...ids].sort()) {
    const o = b.objekte.get(id);
    if (!o) throw new AustauschFehler(`Objekt ${id} fehlt im Bestand`);
    objekte.push({ id: o.id, art: o.art, bezug: o.bezug });
  }
  const rumpf = { format: AUSTAUSCH_FORMAT, geraet, erstelltAm, objekte, aenderungen } as const;
  const mitSumme = { ...rumpf, pruefsumme: await sha256(inhalt(rumpf)) };
  if (!signierer) return mitSumme;
  const ohneSignatur = { ...mitSumme, absender: signierer.absender };
  return { ...ohneSignatur, signatur: await signierer.signieren(signaturBytes(ohneSignatur)) };
}

/** The mark after a package (the last change in it), to pass as `seit` next time. */
export function markeNach(paket: Austauschpaket): Marke | undefined {
  const a = paket.aenderungen.at(-1);
  return a ? { erfasstAm: a.erfasstAm, id: a.id } : undefined;
}

export const austauschText = (p: Austauschpaket) => JSON.stringify(p);

// ---- strict reading -------------------------------------------------------------------------

type Roh = Record<string, unknown>;
const istObj = (v: unknown): v is Roh => typeof v === 'object' && v !== null && !Array.isArray(v);

function fehler(wo: string, was: string): never {
  throw new AustauschFehler(`Austauschdatei unlesbar: ${wo} – ${was}`);
}
function nurFelder(o: Roh, erlaubt: readonly string[], wo: string) {
  for (const k of Object.keys(o)) if (!erlaubt.includes(k)) fehler(wo, `unbekanntes Feld „${k}“`);
}
function text(o: Roh, k: string, wo: string, pflicht = true): string | undefined {
  const v = o[k];
  if (v === undefined && !pflicht) return undefined;
  if (typeof v !== 'string') fehler(wo, `„${k}“ ist kein Text`);
  return v;
}

function eintragLesen(v: unknown, wo: string): Eintrag {
  if (!istObj(v)) fehler(wo, 'Eintrag ist kein Objekt');
  nurFelder(
    v,
    [
      'wert',
      'gueltigAb',
      'gueltigBis',
      'erfasstAm',
      'erfasstVon',
      'geraet',
      'quelle',
      'geschwaerzt',
    ],
    wo,
  );
  const w = v.wert;
  if (v.geschwaerzt !== undefined && (v.geschwaerzt !== true || w !== null))
    fehler(wo, '„geschwaerzt“ ungültig');
  if (
    !(w === null || typeof w === 'string' || typeof w === 'boolean' || typeof w === 'number') ||
    (typeof w === 'number' && !Number.isFinite(w))
  )
    fehler(wo, 'Wert ungültig');
  for (const k of ['gueltigAb', 'gueltigBis'] as const) {
    const t = text(v, k, wo, false);
    if (t !== undefined && !istTag(t)) fehler(wo, `„${k}“ ist kein Tag`);
  }
  text(v, 'erfasstAm', wo);
  text(v, 'erfasstVon', wo, false);
  text(v, 'geraet', wo, false);
  if (!QUELLEN.has(String(v.quelle))) fehler(wo, 'Quelle unbekannt');
  return v as unknown as Eintrag;
}

export function feldLesen(v: unknown, wo: string): Feld {
  if (!Array.isArray(v)) fehler(wo, 'Feld ist keine Liste');
  const f = v.map((e, i) => eintragLesen(e, `${wo}[${i}]`));
  try {
    eintraegePruefen(f);
  } catch (e) {
    fehler(wo, e instanceof Error ? e.message : String(e));
  }
  return f;
}

function definitionLesen(v: unknown, i: number): ObjektDefinition {
  const wo = `Objekt ${i + 1}`;
  if (!istObj(v)) fehler(wo, 'kein Objekt');
  nurFelder(v, ['id', 'art', 'bezug'], wo);
  if (!text(v, 'id', wo)) fehler(wo, 'ohne Kennung');
  if (!istObjektart(v.art)) fehler(wo, 'Art unbekannt');
  if (!istObj(v.bezug)) fehler(wo, '„bezug“ ist kein Objekt');
  for (const [k, x] of Object.entries(v.bezug)) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(k) || k in Object.prototype)
      fehler(wo, `Name „${k}“ in „bezug“ ist nicht zulässig`);
    if (typeof x !== 'string') fehler(wo, `Bezug „${k}“ ist kein Text`);
  }
  return v as unknown as ObjektDefinition;
}

function aenderungLesen(v: unknown, i: number): Aenderung {
  const wo = `Änderung ${i + 1}`;
  if (!istObj(v)) fehler(wo, 'kein Objekt');
  nurFelder(
    v,
    [
      'id',
      'objektId',
      'feld',
      'vorher',
      'nachher',
      'erfasstAm',
      'erfasstVon',
      'geraet',
      'grund',
      'quelle',
      'status',
    ],
    wo,
  );
  for (const k of ['id', 'objektId', 'feld', 'erfasstAm']) text(v, k, wo);
  const feldName = String(v.feld);
  if (!istFeldname(feldName)) fehler(wo, `Feldname „${feldName}“ ist nicht zulässig`);
  for (const k of ['erfasstVon', 'geraet', 'grund']) text(v, k, wo, false);
  feldLesen(v.vorher, `${wo} vorher`);
  feldLesen(v.nachher, `${wo} nachher`);
  if (!QUELLEN.has(String(v.quelle))) fehler(wo, 'Quelle unbekannt');
  if (v.status !== 'angewendet') fehler(wo, 'Status ist nicht „angewendet“');
  return v as unknown as Aenderung;
}

const SIGNATUR_FORM = /^[A-Za-z0-9_-]{86}$/;
const PUNKT_FORM = /^[A-Za-z0-9_-]{87}$/;
const KENNUNG_FORM = /^[A-Za-z0-9_-]{1,64}$/;

function absenderLesen(v: unknown): Absender {
  if (!istObj(v)) fehler('Absender', 'kein Objekt');
  nurFelder(v, ['kennung', 'name', 'signaturSchluessel', 'tauschSchluessel'], 'Absender');
  const kennung = text(v, 'kennung', 'Absender') ?? '';
  const name = text(v, 'name', 'Absender') ?? '';
  const sig = text(v, 'signaturSchluessel', 'Absender') ?? '';
  const dh = text(v, 'tauschSchluessel', 'Absender') ?? '';
  if (!KENNUNG_FORM.test(kennung)) fehler('Absender', 'Kennung ungültig');
  if (name === '' || name.length > 64 || /\p{Cc}/u.test(name)) fehler('Absender', 'Name ungültig');
  if (!PUNKT_FORM.test(sig) || !PUNKT_FORM.test(dh)) fehler('Absender', 'Schlüssel ungültig');
  return { kennung, name, signaturSchluessel: sig, tauschSchluessel: dh };
}

/** Reads an exchange file strictly; throws `AustauschFehler` on anything but exactly this shape. */
export async function austauschLesen(textJson: string): Promise<Austauschpaket> {
  let roh: unknown;
  try {
    roh = JSON.parse(textJson);
  } catch {
    fehler('Text', 'kein JSON');
  }
  if (!istObj(roh)) fehler('Text', 'kein Objekt');
  nurFelder(
    roh,
    [
      'format',
      'geraet',
      'erstelltAm',
      'objekte',
      'aenderungen',
      'pruefsumme',
      'absender',
      'signatur',
    ],
    'Kopf',
  );
  if (roh.format !== AUSTAUSCH_FORMAT) fehler('Kopf', 'anderes Format');
  const geraet = text(roh, 'geraet', 'Kopf') ?? '';
  if (!geraet) fehler('Kopf', 'Gerät fehlt');
  const erstelltAm = text(roh, 'erstelltAm', 'Kopf') ?? '';
  const pruefsumme = text(roh, 'pruefsumme', 'Kopf') ?? '';
  if (!Array.isArray(roh.objekte)) fehler('Kopf', '„objekte“ ist keine Liste');
  if (!Array.isArray(roh.aenderungen)) fehler('Kopf', '„aenderungen“ ist keine Liste');
  const objekte = roh.objekte.map(definitionLesen);
  const ids = new Set<string>();
  for (const o of objekte) {
    if (ids.has(o.id)) fehler('Objekte', `Kennung ${o.id} doppelt`);
    ids.add(o.id);
  }
  const aenderungen = roh.aenderungen.map(aenderungLesen);
  const aids = new Set<string>();
  for (const a of aenderungen) {
    if (aids.has(a.id)) fehler('Änderungen', `Kennung ${a.id} doppelt`);
    aids.add(a.id);
    if (!ids.has(a.objektId)) fehler(`Änderung ${a.id}`, `Objekt ${a.objektId} nicht im Paket`);
  }
  const paket = {
    format: AUSTAUSCH_FORMAT,
    geraet,
    erstelltAm,
    objekte,
    aenderungen,
  } as const;
  if ((await sha256(inhalt(paket))) !== pruefsumme)
    fehler('Prüfsumme', 'stimmt nicht – die Datei ist beschädigt oder verändert');
  // sender and signature: both or neither (a lone one is a damaged or tampered file)
  if ((roh.absender === undefined) !== (roh.signatur === undefined))
    fehler('Kopf', '„absender“ und „signatur“ gehören zusammen');
  if (roh.absender === undefined) return { ...paket, pruefsumme };
  const signatur = text(roh, 'signatur', 'Kopf') ?? '';
  if (!SIGNATUR_FORM.test(signatur)) fehler('Kopf', '„signatur“ hat nicht die Form einer Signatur');
  return { ...paket, pruefsumme, absender: absenderLesen(roh.absender), signatur };
}

// ---- taking it in as proposals --------------------------------------------------------------

export interface Abgelehnt {
  /** The change's id in the package. */
  readonly id: string;
  readonly grund: string;
}

export interface EinspielErgebnis {
  readonly bestand: Bestand;
  /** New proposals. */
  readonly neu: number;
  /** Already known (taken in before, or this device's own change): skipped. */
  readonly bekannt: number;
  readonly abgelehnt: readonly Abgelehnt[];
  /** Objects created empty so that proposals can be assigned. */
  readonly objekteAngelegt: number;
}

/** The id a foreign change gets here: stable, so a second import finds it again. */
export const vorschlagsKennung = (geraet: string, ursprungId: string) =>
  `vorschlag:${geraet}:${ursprungId}`;

/**
 * Takes every foreign change in as a proposal (`status: 'vorschlag'`): nothing changes in the stock
 * until a user confirms it. The proposal id is derived from device and original id, which makes the
 * import idempotent. Missing objects are created empty. `wer` records who took the file in.
 */
export function paketAlsVorschlaegeEinspielen(
  b: Bestand,
  paket: Austauschpaket,
  wer: Wer,
  /**
   * The result of the authenticity check in words, noted FIRST in every proposal's reason (the view
   * reads only that first part, so a reason written by the sender cannot pose as a check result).
   */
  echtheit: string = ECHTHEIT_UNGEPRUEFT,
): EinspielErgebnis {
  let stand = b;
  let neu = 0;
  let bekannt = 0;
  let objekteAngelegt = 0;
  const abgelehnt: Abgelehnt[] = [];
  const definition = new Map(paket.objekte.map((o) => [o.id, o]));
  for (const a of paket.aenderungen) {
    const kennung = vorschlagsKennung(paket.geraet, a.id);
    if (stand.protokoll.some((x) => x.id === kennung || x.id === a.id)) {
      bekannt++;
      continue;
    }
    const def = definition.get(a.objektId);
    if (!def) {
      abgelehnt.push({ id: a.id, grund: 'Objekt nicht im Paket beschrieben' });
      continue;
    }
    const vorhanden = stand.objekte.get(def.id);
    if (vorhanden && vorhanden.art !== def.art) {
      abgelehnt.push({
        id: a.id,
        grund: `Objekt ${def.id} ist hier „${vorhanden.art}“, im Paket „${def.art}“`,
      });
      continue;
    }
    try {
      let n = stand;
      let angelegt = 0;
      if (!vorhanden) {
        n = objektAnlegen(n, def.id, def.art, def.bezug);
        angelegt = 1;
      }
      n = vorschlagEinreichen(n, kennung, a.objektId, a.feld, a.vorher, a.nachher, {
        am: a.erfasstAm,
        quelle: a.quelle,
        geraet: a.geraet ?? paket.geraet,
        ...(a.erfasstVon !== undefined ? { von: a.erfasstVon } : {}),
        grund: [echtheit, a.grund, `eingespielt von ${wer.von ?? 'unbekannt'} am ${wer.am}`]
          .filter(Boolean)
          .join(' · '),
      });
      stand = n;
      objekteAngelegt += angelegt;
      neu++;
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      abgelehnt.push({ id: a.id, grund: e.message });
    }
  }
  return { bestand: stand, neu, bekannt, abgelehnt, objekteAngelegt };
}
