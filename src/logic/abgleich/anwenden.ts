// Applying transactions (Z2): every device applies
// every transaction in the order the server gave (receipt number) to the same stock, so every device ends
// the same. `vorgangAnwenden(stand, vorgang, eingangsnr, kontext)` is a pure function: no clock, no
// randomness, no device data, no promises (SHA-256 is the synchronous one of `sha256.ts`). What is
// asynchronous — the signature and the check values of the parts — is judged beforehand
// (`vorgangEchtheit`) and handed in as plain data in the context.
//
// Order of the checks: authenticity → device numbering (duplicates, gaps, forgery) → right (at this place
// in the server order, decision 1; without right = rejected, decision 2) → object creations → uniqueness
// (member number and mandate reference get the next free number, decision 3; other keys make the whole
// transaction a proposal) → read preconditions → field changes (before = now: applied; after = now:
// „gleich“; otherwise a proposal, decision 4: the whole list, strictly). The one who is the last to arrive
// decides the proposal (decision 5, a decision is a transaction of its own).
import { schluesselTeileFehlt } from './epochen';
import { AUSZUG_PRAEFIX, auszugGebuchtText, auszugIndex } from '../beitraege/auszugsschluessel';
import {
  BestandFehler,
  aendern,
  objektAnlegen,
  vorschlagBestaetigen,
  vorschlagEinreichen,
  vorschlagVerwerfen,
  type Wer,
} from '../modell/bestand';
import { EintragFehler, gleich, wertAm } from '../modell/eintraege';
import { kanonisch } from '../modell/kanonisch';
import { naechsteMitgliedsnummer } from '../modell/mitglied';
import type { Aenderung, Bestand, Feld, Objektart, Tag } from '../modell/typen';
import { LEERER_BESTAND } from '../modell/typen';
import { istPunkt } from '../echtheit/geraetecode';
import {
  darfRechteVerwalten,
  darfSeiteSchreiben,
  nurWeniger,
  rechteAktiv,
  rechteAusText,
  rechteObjektId,
  rechteVon,
  keinenAm,
  tagOhneVerwalter,
} from '../rechte/rechte';
import { GERAET_KENNUNG, LETZTER_VERWALTER, letzterVerwalter } from '../rechte/geraeteVerwalten';
import { KENNUNG_FELD, VEREIN_OBJEKT } from '../modell/verein';
import {
  STATUS_GESPERRT,
  benutzerObjektId,
  geraeteAktiv,
  geraetObjektId,
  geraetSchluessel,
  geraetStatus,
  letzterWert,
  vereinskennung,
  vorgangZulaessig,
} from '../rechte/vertrauen';
import { sha256Hex } from '../sha256';
import { seiteVon } from './seiten';
import {
  FELD_GESCHWAERZT,
  INHALT_ENTFERNT,
  SCHWAERZEN_SEITE,
  bestandSchwaerzen,
  zielVon,
  zieleAus,
} from './schwaerzen';
import { schluesselGrund, voraussetzungGrund } from './gruende';
import {
  VorgangFehler,
  vorgangEindeutig,
  vorgangFehlendeBloecke,
  vorgangKennung,
  vorgangPruefen,
  vorgangSchwaerzenNach,
  vorgangTeile,
  vorgangVoraussetzungen,
  ausgangText,
  type Ausgang,
  type TeilInhalt,
  type Vorgang,
  type VorgangKopf,
} from './vorgang';

// ---- uniqueness keys ----------------------------------------------------------------------------

/** Numbers without leading zeros, references lower case: the form in which keys are compared. */
export function eindeutigNormal(schluessel: string): string {
  const i = schluessel.indexOf(':');
  const art = schluessel.slice(0, i);
  const wert = schluessel.slice(i + 1).trim();
  if (art === 'mitgliedsnummer')
    return `${art}:${/^\d+$/.test(wert) ? BigInt(wert).toString() : wert}`;
  if (art === 'mandatsreferenz') return `${art}:${wert.toLowerCase()}`;
  return `${art}:${wert}`;
}

/** The keys a transaction registers (the creators of transactions use these). */
export const EINDEUTIG = {
  mitgliedsnummer: (nummer: string) => eindeutigNormal(`mitgliedsnummer:${nummer}`),
  mandatsreferenz: (referenz: string) => eindeutigNormal(`mandatsreferenz:${referenz}`),
  soll: (zuordnung: string, zeitraum: string) => `soll:${zuordnung}:${zeitraum}`,
  storno: (buchung: string) => `storno:${buchung}`,
} as const;

/** The check value of a field as a read precondition (`Voraussetzung.pruef`). */
export const voraussetzungPruef = (feld: Feld): string => sha256Hex(kanonisch(feld));

// ---- state --------------------------------------------------------------------------------------

/** What is known of one device's numbering. */
export interface GeraetNummern {
  /** The highest number applied (gapless). */
  readonly letzteNr: number;
  /** Head check value per applied number (against two different transactions with one number). */
  readonly koepfe: ReadonlyMap<number, string>;
  /** Set once the device signed two different transactions with one number: nothing more is taken. */
  readonly verdaechtig?: string;
}

export interface Zurueckgestellt {
  readonly vorgang: Vorgang;
  readonly kopfPruef: string;
  readonly eingang: number;
  readonly kontext: AnwendKontext;
}

/** The state every device holds and that every device computes the same (`standPruefwert`). */
export interface AnwendStand {
  readonly bestand: Bestand;
  /** The highest receipt number applied (no gaps). */
  readonly eingang: number;
  /** `kette(N) = SHA-256(kette(N−1) ‖ head check value of N)`; empty before the first. */
  readonly kette: string;
  /** `ketten[n]` = chain value after receipt n (index 0 = empty). */
  readonly ketten: readonly string[];
  /**
   * Z4: chain values below this receipt number are no longer kept (cut after a load from a full state or to
   * save space); `ketten[n]` is `''` there and a transaction naming such a `basis` is not checked.
   */
  readonly kettenAb?: number;
  /** Registered uniqueness keys (normalised) → the transaction that holds them. */
  readonly eindeutig: ReadonlyMap<string, string>;
  readonly geraete: ReadonlyMap<string, GeraetNummern>;
  /** Transactions that arrived before their predecessor of the same device. */
  readonly zurueck: ReadonlyMap<string, Zurueckgestellt>;
  /** How each applied transaction ended (by `<device>:<number>`). */
  readonly ausgaenge: ReadonlyMap<string, Ausgang>;
  /** Transactions whose proposals belong together (decided as a whole). */
  readonly gruppen: ReadonlySet<string>;
  /** Notes for the user: forks, forgeries, decided twice. */
  readonly meldungen: readonly string[];
}

/** An empty state (or one from an imported stock: `eindeutig` = keys already taken). */
export function anwendStandNeu(
  bestand: Bestand = LEERER_BESTAND,
  eindeutig: readonly string[] = [],
): AnwendStand {
  return {
    bestand,
    eingang: 0,
    kette: '',
    ketten: [''],
    eindeutig: new Map(eindeutig.map((k) => [eindeutigNormal(k), 'start'])),
    geraete: new Map(),
    zurueck: new Map(),
    ausgaenge: new Map(),
    gruppen: new Set(),
    meldungen: [],
  };
}

/** Plain data for one application (no functions: it can be stored with a held-back transaction). */
export interface AnwendKontext {
  /** The day of the receipt (server date): rights apply on this day. */
  readonly tag: Tag;
  /** Result of the authenticity check done beforehand: `undefined` = ok, else the reason. */
  readonly echtheit?: string;
  /**
   * The club's id; a transaction of another club is rejected. Optional: once the genesis is in the
   * stock the id is taken from there (`vereinskennung`).
   */
  readonly verein?: string;
}
// The device is NOT part of the context: unknown or blocked „at this place“ is derived from the stock
// (`geraetStatus`), so every device judges the same (Z3).

/** The asynchronous check: signature, device and every part's check value; `undefined` = ok. */
export async function vorgangEchtheit(
  v: Vorgang,
  signaturSchluessel: string,
): Promise<string | undefined> {
  const r = await vorgangPruefen(v, { signaturSchluessel, geraet: v.kopf.geraet });
  return r.ok ? undefined : r.fehler.join('; ');
}

export interface VorgangErgebnis {
  readonly kennung: string;
  readonly ausgang: Ausgang;
  /** Held back until its predecessor arrives. */
  readonly zurueckgestellt?: true;
  /**
   * Content blocks of the transaction that are not here yet: nothing was applied, the receipt number was not
   * consumed. It is applied at its place once all are here (the order of the server stays the order).
   */
  readonly wartetAufBloecke?: readonly number[];
}

export interface AnwendErgebnis {
  readonly stand: AnwendStand;
  /** The transaction itself and those it released (held-back ones of the same device). */
  readonly ergebnisse: readonly VorgangErgebnis[];
}

// ---- helpers ------------------------------------------------------------------------------------

const abgelehnt = (grund: string): Ausgang => ({ art: 'abgelehnt', grund });

interface Kern {
  readonly stand: AnwendStand;
  readonly ausgang: Ausgang;
}

const nein = (s: AnwendStand, grund: string): Kern => ({ stand: s, ausgang: abgelehnt(grund) });

/** Marks the lines written since `n0` with receipt, transaction and result. */
function nachtragen(b: Bestand, n0: number, eingang: number, kennung: string): Bestand {
  return {
    ...b,
    protokoll: b.protokoll.map((a, i): Aenderung =>
      i >= n0 ? { ...a, eingang, vorgang: kennung, ergebnis: a.status } : a,
    ),
  };
}

const werVon = (k: VorgangKopf): Wer => ({
  am: k.geraetezeit,
  von: k.benutzer,
  geraet: k.geraet,
  ...(k.grund !== undefined ? { grund: k.grund } : {}),
});

/** The pages that must give the write right for every part (list of alternatives per part). */
function rechtFehlt(
  b: Bestand,
  benutzer: string,
  teile: readonly TeilInhalt[],
  tag: Tag,
): string | undefined {
  if (!rechteAktiv(b)) return undefined;
  const angelegt = new Map<string, Objektart>();
  for (const t of teile) if (t.typ === 'anlegen') angelegt.set(t.objektId, t.objektart);
  for (const t of teile) {
    if (t.typ === 'schwaerzen') continue; // only in a redaction, judged there
    if (t.typ === 'verlauf') {
      // history of a take-over: only for who manages users and rights (the founder), no field is touched
      if (!darfRechteVerwalten(b, benutzer, tag))
        return 'Verlauf übernehmen: ohne Recht „Benutzer und Rechte verwalten“';
      continue;
    }
    const art = b.objekte.get(t.objektId)?.art ?? angelegt.get(t.objektId);
    if (art === undefined) continue; // unknown object: refused later, as a follow-up error
    const anforderung = seiteVon(art, t.typ === 'feld' ? t.feld : undefined, t.objektId);
    if (anforderung === 'rechte-verwalten') {
      if (!darfRechteVerwalten(b, benutzer, tag))
        return 'ohne Recht „Benutzer und Rechte verwalten“';
      continue;
    }
    if (!anforderung.some((s) => darfSeiteSchreiben(b, benutzer, s, tag)))
      return `ohne Schreibrecht für ${anforderung.join(' / ')}`;
  }
  return undefined;
}

/**
 * Rules about the trust objects that hold with or without page rights: ids and keys of new users and
 * devices have their form, a blocked device is never active again (decision 8), nobody raises their own
 * rights (as `rechteSetzen` refuses it). `undefined` = ok.
 */
function vertrauenFehlt(
  b: Bestand,
  benutzer: string,
  teile: readonly TeilInhalt[],
  tag: Tag,
): string | undefined {
  // key epochs and their envelopes (key change after a block): their own rules, judged here
  const schluessel = schluesselTeileFehlt(b, teile);
  if (schluessel !== undefined) return schluessel;
  for (const t of teile) {
    if (t.typ === 'verlauf' || t.typ === 'schwaerzen') continue;
    // every transaction names the club by this field: a change would get all later ones rejected
    if (istKennungsFeld(t)) return KENNUNG_IST_FEST;
    if (t.typ === 'anlegen') {
      if (t.objektart === 'geraet') {
        const kennung = t.objektId.slice('geraet:'.length);
        if (!t.objektId.startsWith('geraet:') || !GERAET_KENNUNG.test(kennung))
          return `Gerätekennung ${t.objektId} ist ungültig`;
        if (!istPunkt(t.bezug.signaturSchluessel)) return 'Gerät ohne gültigen Signaturschlüssel';
        if (t.bezug.tauschSchluessel !== undefined && !istPunkt(t.bezug.tauschSchluessel))
          return 'Gerät mit ungültigem Tauschschlüssel';
      }
      if (t.objektart === 'benutzer') {
        const kennung = t.objektId.slice('benutzer:'.length);
        if (!t.objektId.startsWith('benutzer:') || t.objektId !== benutzerObjektId(kennung))
          return `Benutzerkennung ${t.objektId} ist ungültig`;
      }
      continue;
    }
    const art = b.objekte.get(t.objektId)?.art;
    if (art === 'geraet' && t.feld === 'status') {
      const jetzt = letzterWert(b.objekte.get(t.objektId)?.felder.status);
      if (jetzt === STATUS_GESPERRT && letzterWert(t.nachher) !== STATUS_GESPERRT)
        return 'ein gesperrtes Gerät bekommt eine neue Gerätekennung, es wird nicht wieder freigeschaltet';
    }
    if (art === 'geraet' && t.feld === 'benutzer') {
      const jetzt = b.objekte.get(t.objektId)?.felder.benutzer ?? [];
      if (jetzt.length > 0 && !gleich(jetzt, t.nachher))
        return 'ein Gerät wechselt nicht den Benutzer, es bekommt eine neue Gerätekennung';
    }
    // the club keeps at least one active user who may manage users and rights (as `rechteSetzen` and
    // `benutzerSperren` refuse it): also checked here, where every device judges the same
    if (rechteAktiv(b) && art === 'benutzer' && t.feld === 'status') {
      const ziel = t.objektId.slice('benutzer:'.length);
      if (letzterWert(t.nachher) === STATUS_GESPERRT && letzterVerwalter(b, ziel, tag))
        return LETZTER_VERWALTER;
    }
    if (rechteAktiv(b) && art === 'rechte' && t.feld === 'seiten') {
      const ziel = t.objektId.slice('rechte:'.length);
      const neu = rechteAusText(wertAm(t.nachher, tag));
      if (neu?.rechteVerwalten !== true && letzterVerwalter(b, ziel, tag))
        return 'Mindestens ein Benutzer muss Benutzer und Rechte verwalten dürfen';
    }
    if (
      rechteAktiv(b) &&
      art === 'rechte' &&
      t.feld === 'seiten' &&
      t.objektId === rechteObjektId(benutzer)
    ) {
      const neu = rechteAusText(wertAm(t.nachher, tag));
      if (neu !== undefined && !nurWeniger(rechteVon(b, benutzer, tag), neu))
        return 'eigene Rechte können nicht erhöht werden';
    }
  }
  return spaeterOhneVerwalter(b, teile, tag);
}

/**
 * The checks above look at the day of applying; a block or a withdrawal must not leave a planned later day
 * without somebody who manages users and rights, either. The whole transaction is judged at once.
 */
function spaeterOhneVerwalter(
  b: Bestand,
  teile: readonly TeilInhalt[],
  tag: Tag,
): string | undefined {
  if (!rechteAktiv(b)) return undefined;
  const objekte = new Map(b.objekte);
  let betroffen = false;
  for (const t of teile) {
    if (t.typ !== 'feld') continue;
    const o = objekte.get(t.objektId);
    const zaehlt =
      (o?.art === 'benutzer' && t.feld === 'status') ||
      (o?.art === 'rechte' && t.feld === 'seiten');
    if (!o || !zaehlt) continue;
    objekte.set(o.id, { ...o, felder: { ...o.felder, [t.feld]: t.nachher } });
    betroffen = true;
  }
  if (!betroffen) return undefined;
  const ohne = tagOhneVerwalter(b, { ...b, objekte }, tag);
  return ohne === undefined
    ? undefined
    : `Mindestens ein Benutzer muss Benutzer und Rechte verwalten dürfen. ${keinenAm(ohne)}`;
}

const KENNUNG_IST_FEST = 'die Vereinskennung steht fest und wird nicht geändert';

const istKennungsFeld = (t: { readonly objektId?: string; readonly feld?: string }): boolean =>
  t.objektId === VEREIN_OBJEKT && t.feld === KENNUNG_FELD;

/** The genesis (§ 3.4): once, by the first device; defines the club's id, the first user and the first device. */
/** Why a genesis cannot apply to this stock at all (the club exists); `undefined` = the stock is empty enough. */
function schonGegruendet(b: Bestand): string | undefined {
  if (vereinskennung(b) !== undefined) return 'Der Verein ist schon gegründet (zweite Genesis)';
  if (geraeteAktiv(b) || [...b.objekte.values()].some((o) => o.art === 'benutzer'))
    return 'Der Verein hat schon Benutzer oder Geräte (zweite Genesis)';
  return undefined;
}

function genesisFehlt(
  b: Bestand,
  k: VorgangKopf,
  teile: readonly TeilInhalt[],
): string | undefined {
  const schon = schonGegruendet(b);
  if (schon !== undefined) return schon;
  const benutzer = benutzerObjektId(k.benutzer);
  const geraet = geraetObjektId(k.geraet);
  const rechte = rechteObjektId(k.benutzer);
  const angelegt = (id: string, art: string) =>
    teile.filter((t) => t.typ === 'anlegen' && t.objektId === id && t.objektart === art).length;
  const neueNutzer = teile.filter((t) => t.typ === 'anlegen' && t.objektart === 'benutzer');
  const neueGeraete = teile.filter((t) => t.typ === 'anlegen' && t.objektart === 'geraet');
  if (neueNutzer.length !== 1 || angelegt(benutzer, 'benutzer') !== 1)
    return 'Genesis: genau ein erster Benutzer (der des Vorgangs) fehlt';
  if (neueGeraete.length !== 1 || angelegt(geraet, 'geraet') !== 1)
    return 'Genesis: genau ein erstes Gerät (das des Vorgangs) fehlt';
  const wert = (id: string, feld: string) => {
    const t = teile.find((x) => x.typ === 'feld' && x.objektId === id && x.feld === feld);
    return t?.typ === 'feld' ? letzterWert(t.nachher) : undefined;
  };
  if (wert(VEREIN_OBJEKT, KENNUNG_FELD) !== k.verein)
    return 'Genesis: die Vereinskennung im Vorgang fehlt oder weicht ab';
  if (wert(geraet, 'benutzer') !== benutzer.slice('benutzer:'.length))
    return 'Genesis: das erste Gerät gehört nicht dem ersten Benutzer';
  if (wert(geraet, 'status') !== 'aktiv' || wert(benutzer, 'status') !== 'aktiv')
    return 'Genesis: erstes Gerät und erster Benutzer müssen aktiv sein';
  if (rechteAusText(wert(rechte, 'seiten'))?.rechteVerwalten !== true)
    return 'Genesis: der erste Benutzer braucht das Recht „Benutzer und Rechte verwalten“';
  return undefined;
}

/** Writes the field parts as proposals (objects that do not exist are not created: nothing was applied). */
function vorschlaegeAblegen(
  b0: Bestand,
  teile: readonly TeilInhalt[],
  k: VorgangKopf,
  eingang: number,
  grund: string,
): Bestand {
  const kennung = vorgangKennung(k);
  // the head's own reason (a fee run's settings) is kept after the conflict reason, so „neu berechnen“ can read it
  const grundMitKopf = k.grund !== undefined && k.grund !== '' ? `${grund} [${k.grund}]` : grund;
  const wer: Wer = { ...werVon(k), grund: grundMitKopf };
  let b = b0;
  const n0 = b.protokoll.length;
  for (const [i, t] of teile.entries()) {
    if (t.typ !== 'feld') continue;
    const id = `${kennung}:${i}`;
    if (b.objekte.has(t.objektId)) {
      b = vorschlagEinreichen(b, id, t.objektId, t.feld, t.vorher, t.nachher, wer);
    } else {
      const line: Aenderung = {
        id,
        objektId: t.objektId,
        feld: t.feld,
        vorher: t.vorher,
        nachher: t.nachher,
        erfasstAm: wer.am,
        erfasstVon: k.benutzer,
        geraet: k.geraet,
        grund: grundMitKopf,
        quelle: 'app',
        status: 'vorschlag',
      };
      b = { ...b, protokoll: [...b.protokoll, line] };
    }
  }
  return nachtragen(b, n0, eingang, kennung);
}

const hatFeldteile = (teile: readonly TeilInhalt[]) => teile.some((t) => t.typ === 'feld');

// ---- numbers: the next free one --------------------------------------------------------------------

function naechsteNummer(n: string): string {
  if (!/^\d+$/.test(n)) return `${n}1`;
  return (BigInt(n) + 1n).toString().padStart(n.length, '0');
}

function naechsteReferenz(r: string): string {
  const m = /^(.*?)(\d+)$/.exec(r);
  if (!m) return `${r}-2`;
  const ziffern = m[2] ?? '';
  return `${m[1] ?? ''}${(BigInt(ziffern) + 1n).toString().padStart(ziffern.length, '0')}`;
}

/** Replaces the value in the entries of the field `feld` of the parts; returns the old raw value. */
function werteErsetzen(
  teile: TeilInhalt[],
  feld: string,
  alt: string,
  neu: string,
  normal: (s: string) => string,
): string | undefined {
  let gefunden: string | undefined;
  for (const [i, t] of teile.entries()) {
    if (t.typ !== 'feld' || t.feld !== feld) continue;
    let hier = false;
    const nachher = t.nachher.map((e) => {
      if (
        (typeof e.wert === 'string' || typeof e.wert === 'number') &&
        normal(String(e.wert)) === alt
      ) {
        gefunden ??= String(e.wert);
        hier = true;
        return { ...e, wert: neu };
      }
      return e;
    });
    if (hier) teile[i] = { ...t, nachher };
  }
  return gefunden;
}

// ---- Z6: redaction ------------------------------------------------------------------------------------

const hatGeschwaerzt = (f: Feld | undefined) => (f ?? []).some((e) => e.geschwaerzt === true);
const hatInhalt = (f: Feld) => f.some((e) => e.geschwaerzt !== true);
const ganzGeschwaerzt = (f: Feld) => f.every((e) => e.geschwaerzt === true && e.wert === null);
/** A redacted part of kind „feld“ carries no value at all (history parts keep the rows not redacted). */
const skelettOk = (t: TeilInhalt) =>
  t.typ !== 'feld' || (ganzGeschwaerzt(t.vorher) && ganzGeschwaerzt(t.nachher));
export const GESCHWAERZT_MIT_WERTEN =
  'Ein als geschwärzt markierter Teil trägt noch Werte: nicht anwendbar';

/** A part that writes OLD content into a redacted field (not a skeleton): the reason, else `undefined`. */
function altInhalt(
  b: Bestand,
  teile: readonly TeilInhalt[],
  skelette: ReadonlySet<number>,
): string | undefined {
  for (const [i, t] of teile.entries()) {
    if (skelette.has(i)) continue;
    const o = b.objekte.get(t.objektId);
    if (!o) continue;
    if (t.typ === 'feld' && hatGeschwaerzt(o.felder[t.feld]) && hatInhalt(t.vorher))
      return INHALT_ENTFERNT;
    if (t.typ === 'verlauf')
      for (const z of t.zeilen)
        if (hatGeschwaerzt(o.felder[z.feld]) && (hatInhalt(z.vorher) || hatInhalt(z.nachher)))
          return INHALT_ENTFERNT;
  }
  return undefined;
}

/**
 * A transaction of kind `schwaerzen` : atomic, parts of kind „schwärzen“ only,
 * every object the person's own (the first part names the person), the write right of the page
 * „Datenschutz“ at this place of the server order. Effect: the fields and their log lines are redacted
 * (`bestandSchwaerzen`), open proposals on them refused, held-back transactions redacted, and the person
 * gets the mark `geschwaerztAm` (the server day). Earlier transactions on the server are replaced by
 * redacted copies later (deletion order with two signatures); a device that replays them finds skeletons
 * that reproduce the same state.
 */
function schwaerzen(
  s: AnwendStand,
  k: VorgangKopf,
  teile: readonly TeilInhalt[],
  kontext: AnwendKontext,
  eingang: number,
): Kern {
  const kennung = vorgangKennung(k);
  const b = s.bestand;
  if (teile.length === 0 || teile.some((t) => t.typ !== 'schwaerzen'))
    return nein(s, 'Schwärzung: nur Teile der Art „schwärzen“');
  const person = teile[0]?.objektId ?? '';
  if (b.objekte.get(person)?.art !== 'person') return nein(s, 'Schwärzung: keine Person');
  for (const t of teile) {
    const o = b.objekte.get(t.objektId);
    if (!o) return nein(s, `Schwärzung: Objekt ${t.objektId} unbekannt`);
    if (o.id !== person && o.bezug.personId !== person)
      return nein(s, `Schwärzung: ${t.objektId} gehört nicht zur Person`);
  }
  if (rechteAktiv(b) && !darfSeiteSchreiben(b, k.benutzer, SCHWAERZEN_SEITE, kontext.tag))
    return nein(s, `ohne Schreibrecht für ${SCHWAERZEN_SEITE}`);
  const ziele = zieleAus(teile);
  if (ziele.get(person)?.has(FELD_GESCHWAERZT) === true)
    return nein(s, 'Schwärzung: die Marke bleibt stehen');
  const ziel = zielVon(ziele);
  let w = bestandSchwaerzen(b, ziele, { benutzer: k.benutzer, am: k.geraetezeit });
  try {
    const n0 = w.protokoll.length;
    const marke = w.objekte.get(person)?.felder[FELD_GESCHWAERZT] ?? [];
    w = aendern(
      w,
      `${kennung}:0`,
      person,
      FELD_GESCHWAERZT,
      [
        ...marke,
        {
          wert: kontext.tag,
          erfasstAm: k.geraetezeit,
          erfasstVon: k.benutzer,
          geraet: k.geraet,
          quelle: 'app',
        },
      ],
      werVon(k),
    );
    w = nachtragen(w, n0, eingang, kennung);
  } catch (e) {
    if (e instanceof BestandFehler || e instanceof EintragFehler) return nein(s, e.message);
    throw e;
  }
  const zurueck = new Map(s.zurueck);
  for (const [key, z] of s.zurueck) {
    const r = vorgangSchwaerzenNach(z.vorgang, ziel, kennung);
    if (r) zurueck.set(key, { ...z, vorgang: r });
  }
  return { stand: { ...s, bestand: w, zurueck }, ausgang: { art: 'uebernommen' } };
}

// ---- the core: one transaction on a state --------------------------------------------------------

function kern(s: AnwendStand, v: Vorgang, kontext: AnwendKontext, eingang: number): Kern {
  // a transaction with blocks: keys and preconditions come from the blocks (the head holds none)
  const k: VorgangKopf =
    v.kopf.blocks === undefined
      ? v.kopf
      : { ...v.kopf, eindeutig: vorgangEindeutig(v), voraussetzungen: vorgangVoraussetzungen(v) };
  if (k.art !== 'genesis') {
    // device and user at THIS place of the server order (Z-19); the device must belong to the user
    const z = vorgangZulaessig(s.bestand, k.geraet, k.benutzer);
    if (z !== undefined) return nein(s, z);
  }
  if (k.art === 'vollstand-marke' || k.art === 'regelstand')
    return { stand: s, ausgang: { art: 'gleich' } };
  const teile: TeilInhalt[] = [];
  if (v.bloecke?.some((b) => b === null))
    return nein(s, 'Inhalt entfernt (geschwärzt): nicht anwendbar');
  const skelette = new Set<number>();
  for (const [i, t] of vorgangTeile(v).entries()) {
    if (t === null) return nein(s, 'Inhalt entfernt (geschwärzt): nicht anwendbar');
    teile.push(t.inhalt);
    if (t.geschwaerzt === undefined) continue;
    // ABG-7: its salt is gone, so nothing proves its content; a field part must be a pure skeleton (every
    // entry without value), else somebody with access to the stored packages could slip in values
    if (!skelettOk(t.inhalt)) return nein(s, GESCHWAERZT_MIT_WERTEN);
    // a part redacted by a redaction that is applied already: the transaction comes after it in the server
    // order and wrote the old content (Z6 — rejected, not a proposal, its content stays removed)
    if (s.ausgaenge.get(t.geschwaerzt)?.art === 'uebernommen') return nein(s, INHALT_ENTFERNT);
    skelette.add(i);
  }
  if (k.art === 'schwaerzen') return schwaerzen(s, k, teile, kontext, eingang);
  if (teile.some((t) => t.typ === 'schwaerzen'))
    return nein(s, 'Teile der Art „schwärzen“ nur in einem Vorgang der Art „schwärzen“');
  // Z6: a field that was redacted is not written with old content (a device that wrote before it learned
  // of the redaction): rejected, so the old value never shows again, not even as a proposal
  const alt = altInhalt(s.bestand, teile, skelette);
  if (alt !== undefined) return nein(s, alt);
  if (k.art === 'entscheidung') return entscheiden(s, k, teile, kontext, eingang);
  if (k.art === 'vorschlag') return vorschlaegeAufnehmen(s, k, teile, kontext, eingang);
  if (k.art === 'genesis') {
    const g = genesisFehlt(s.bestand, k, teile);
    if (g !== undefined) return nein(s, g);
    const r = aenderungen(s, k, teile, kontext, eingang);
    // the genesis counts whole or not at all
    if (r.ausgang.art !== 'uebernommen')
      return nein(s, `Genesis nicht anwendbar (${ausgangText(r.ausgang)})`);
    return r;
  }
  return aenderungen(s, k, teile, kontext, eingang);
}

function aenderungen(
  s: AnwendStand,
  k: VorgangKopf,
  teileRoh: readonly TeilInhalt[],
  kontext: AnwendKontext,
  eingang: number,
): Kern {
  const kennung = vorgangKennung(k);
  if (k.art !== 'genesis') {
    const t = vertrauenFehlt(s.bestand, k.benutzer, teileRoh, kontext.tag);
    if (t !== undefined) return nein(s, t);
    const r = rechtFehlt(s.bestand, k.benutzer, teileRoh, kontext.tag);
    if (r !== undefined) return nein(s, r);
  }
  const wer = werVon(k);
  const teile = [...teileRoh];
  try {
    // object creations
    let w = s.bestand;
    let neueObjekte = 0;
    for (const t of teile) {
      if (t.typ !== 'anlegen') continue;
      const o = w.objekte.get(t.objektId);
      if (o) {
        if (o.art !== t.objektart || kanonisch(o.bezug) !== kanonisch(t.bezug))
          return nein(s, `Objekt ${t.objektId} gibt es schon, aber anders`);
      } else {
        w = objektAnlegen(w, t.objektId, t.objektart, { ...t.bezug });
        neueObjekte++;
      }
    }

    // uniqueness: numbers are renewed, other keys make the whole transaction a proposal
    const schluessel = k.eindeutig.map(eindeutigNormal);
    const konflikte: string[] = [];
    let nummerNeu: { alt: string; neu: string } | undefined;
    for (let i = 0; i < schluessel.length; i++) {
      const key = schluessel[i] ?? '';
      const halter = s.eindeutig.get(key);
      if (halter === undefined || halter === kennung) continue;
      const nummer = key.startsWith('mitgliedsnummer:');
      const referenz = key.startsWith('mandatsreferenz:');
      // a statement row booked twice: rejected with a plain reason (a proposal would book it twice)
      if (key.startsWith(AUSZUG_PRAEFIX))
        return nein(s, auszugGebuchtText(auszugIndex(s.bestand), key));
      if (!nummer && !referenz) {
        konflikte.push(schluesselGrund(key));
        continue;
      }
      const feld = nummer ? 'mitgliedsnummer' : 'referenz';
      const praefix = nummer ? 'mitgliedsnummer:' : 'mandatsreferenz:';
      const frei = (kandidat: string) => {
        const kk = eindeutigNormal(`${praefix}${kandidat}`);
        return !s.eindeutig.has(kk) && !schluessel.includes(kk);
      };
      const normal = (x: string) => eindeutigNormal(`${praefix}${x}`).slice(praefix.length);
      const gesucht = key.slice(praefix.length);
      // the value as the author wrote it (a reference keeps its spelling, only its running number grows)
      const roh = werteErsetzen([...teile], feld, gesucht, '', normal);
      let kandidat = nummer ? naechsteMitgliedsnummer(s.bestand) : naechsteReferenz(roh ?? gesucht);
      for (let n = 0; !frei(kandidat); n++) {
        if (n > 100000) return nein(s, 'keine freie Nummer gefunden');
        kandidat = nummer ? naechsteNummer(kandidat) : naechsteReferenz(kandidat);
      }
      const alt = werteErsetzen(teile, feld, gesucht, kandidat, normal);
      if (alt === undefined) {
        konflikte.push(`${key} ist schon vergeben`);
        continue;
      }
      nummerNeu ??= { alt, neu: kandidat };
      schluessel[i] = eindeutigNormal(`${praefix}${kandidat}`);
    }

    // read preconditions
    for (const vp of k.voraussetzungen) {
      const jetzt = s.bestand.objekte.get(vp.objektId)?.felder[vp.feld] ?? [];
      if (voraussetzungPruef(jetzt) !== vp.pruef)
        konflikte.push(
          voraussetzungGrund(vp.objektId, s.bestand.objekte.get(vp.objektId)?.art, vp.feld),
        );
    }

    const ganzAlsVorschlag = (grund: string): Kern => {
      if (!hatFeldteile(teile)) return nein(s, grund);
      return {
        stand: {
          ...s,
          bestand: vorschlaegeAblegen(s.bestand, teileRoh, k, eingang, grund),
          gruppen: new Set([...s.gruppen, kennung]),
        },
        ausgang: { art: 'vorschlag', grund },
      };
    };
    if (konflikte.length > 0) return ganzAlsVorschlag(konflikte.join('; '));

    // field changes
    const n0 = w.protokoll.length;
    let angewendet = 0;
    let vorschlaege = 0;
    const konfliktTeile: number[] = [];
    // history lines (kind „verlauf“) are only appended to the log, after the field changes; a line id that is
    // there already is skipped (the id set is built once: a founding carries thousands of such parts)
    const verlaufNeu: Aenderung[] = [];
    let vorhandeneIds: Set<string> | undefined;
    for (const [i, t] of teile.entries()) {
      if (t.typ === 'verlauf') {
        if (!w.objekte.has(t.objektId))
          return nein(s, `Objekt ${t.objektId} unbekannt (Folgefehler einer abgelehnten Anlage)`);
        vorhandeneIds ??= new Set(w.protokoll.map((a) => a.id));
        for (const z of t.zeilen)
          if (!vorhandeneIds.has(z.id)) {
            vorhandeneIds.add(z.id);
            verlaufNeu.push({ ...z, objektId: t.objektId });
          }
        continue;
      }
      if (t.typ !== 'feld') continue;
      const o = w.objekte.get(t.objektId);
      if (!o)
        return nein(s, `Objekt ${t.objektId} unbekannt (Folgefehler einer abgelehnten Anlage)`);
      const jetzt = o.felder[t.feld] ?? [];
      if (gleich(t.nachher, jetzt)) continue;
      if (gleich(t.vorher, jetzt)) {
        w = aendern(w, `${kennung}:${i}`, t.objektId, t.feld, t.nachher, wer);
        angewendet++;
      } else konfliktTeile.push(i);
    }
    if (konfliktTeile.length > 0 && k.atomar)
      return ganzAlsVorschlag('Feld inzwischen geändert (Vorgang nur als Ganzes)');
    if (konfliktTeile.length > 0) {
      for (const i of konfliktTeile) {
        const t = teile[i];
        if (t?.typ !== 'feld') continue;
        w = vorschlagEinreichen(w, `${kennung}:${i}`, t.objektId, t.feld, t.vorher, t.nachher, {
          ...wer,
          grund: 'Feld inzwischen geändert',
        });
        vorschlaege++;
      }
    }
    if (verlaufNeu.length > 0) w = { ...w, protokoll: [...w.protokoll, ...verlaufNeu] };
    const bestand = nachtragen(w, n0, eingang, kennung);
    const eindeutig = new Map(s.eindeutig);
    if (vorschlaege === 0) for (const key of schluessel) eindeutig.set(key, kennung);
    const ausgang: Ausgang =
      vorschlaege > 0
        ? { art: 'vorschlag', grund: 'Feld inzwischen geändert' }
        : nummerNeu
          ? { art: 'nummer-neu', alt: nummerNeu.alt, neu: nummerNeu.neu }
          : angewendet > 0 || neueObjekte > 0 || verlaufNeu.length > 0
            ? { art: 'uebernommen' }
            : { art: 'gleich' };
    return { stand: { ...s, bestand, eindeutig }, ausgang };
  } catch (e) {
    if (e instanceof BestandFehler || e instanceof EintragFehler) return nein(s, e.message);
    throw e;
  }
}

function entscheiden(
  s: AnwendStand,
  k: VorgangKopf,
  teile: readonly TeilInhalt[],
  kontext: AnwendKontext,
  eingang: number,
): Kern {
  const kennung = vorgangKennung(k);
  const bezug = k.bezugVorschlag;
  if (bezug === undefined) return nein(s, 'Entscheidung ohne Vorschlag');
  const b = s.bestand;
  const vorschlag = b.protokoll.find((a) => a.id === bezug);
  if (!vorschlag) return nein(s, `Vorschlag ${bezug} unbekannt`);
  // the author of the proposal decides it without the right „Vorschläge“ (decision 5); the right of the
  // page of the field is needed in any case
  const urheber = vorschlag.erfasstVon !== undefined && vorschlag.erfasstVon === k.benutzer;
  if (rechteAktiv(b) && !urheber && !darfSeiteSchreiben(b, k.benutzer, 'vorschlaege', kontext.tag))
    return nein(s, 'ohne Schreibrecht für vorschlaege');
  const objekt = b.objekte.get(vorschlag.objektId);
  if (objekt && rechteAktiv(b)) {
    const a = seiteVon(objekt.art, vorschlag.feld, objekt.id);
    if (
      a === 'rechte-verwalten'
        ? !darfRechteVerwalten(b, k.benutzer, kontext.tag)
        : !a.some((p) => darfSeiteSchreiben(b, k.benutzer, p, kontext.tag))
    )
      return nein(
        s,
        `ohne Schreibrecht für ${a === 'rechte-verwalten' ? 'Rechte' : a.join(' / ')}`,
      );
  }
  const wer = werVon(k);
  const offen = vorschlag.status === 'vorschlag';
  const gruppe = vorschlag.vorgang !== undefined && s.gruppen.has(vorschlag.vorgang);

  if (teile.length === 0) {
    // refuse
    if (!offen)
      return {
        stand: {
          ...s,
          meldungen: [...s.meldungen, `Vorschlag ${bezug} war schon entschieden (${kennung})`],
        },
        ausgang: { art: 'gleich' },
      };
    let w = b;
    const ziele = gruppe
      ? b.protokoll.filter((a) => a.status === 'vorschlag' && a.vorgang === vorschlag.vorgang)
      : [vorschlag];
    for (const z of ziele) w = vorschlagVerwerfen(w, z.id, wer);
    return { stand: { ...s, bestand: w }, ausgang: { art: 'uebernommen' } };
  }

  const t = teile[0];
  if (istKennungsFeld(vorschlag)) return nein(s, KENNUNG_IST_FEST);
  if (
    teile.length !== 1 ||
    t?.typ !== 'feld' ||
    t.objektId !== vorschlag.objektId ||
    t.feld !== vorschlag.feld
  )
    return nein(s, 'Entscheidung: Teile passen nicht zum Vorschlag');
  if (!offen) {
    // already decided: an ordinary change of the field (equal result = „gleich“, otherwise a proposal)
    return aenderungen(s, { ...k, art: 'aendern' }, teile, kontext, eingang);
  }
  if (gruppe) return nein(s, 'Vorgang nur als Ganzes: neu erfassen statt feldweise bestätigen');
  if (!objekt) return nein(s, `Objekt ${vorschlag.objektId} unbekannt`);
  const jetzt = objekt.felder[vorschlag.feld] ?? [];
  try {
    if (gleich(t.vorher, jetzt) || gleich(t.nachher, jetzt)) {
      const n0 = b.protokoll.length;
      const w = nachtragen(
        vorschlagBestaetigen(b, bezug, `${kennung}:0`, wer, t.nachher),
        n0,
        eingang,
        kennung,
      );
      return {
        stand: { ...s, bestand: w },
        ausgang: { art: gleich(t.nachher, jetzt) ? 'gleich' : 'uebernommen' },
      };
    }
    const grund = 'Feld inzwischen geändert (Entscheidung)';
    return {
      stand: { ...s, bestand: vorschlaegeAblegen(b, teile, k, eingang, grund) },
      ausgang: { art: 'vorschlag', grund },
    };
  } catch (e) {
    if (e instanceof BestandFehler || e instanceof EintragFehler) return nein(s, e.message);
    throw e;
  }
}

// ---- proposals from a lifted offline lock ---------------------------------------------------------------

/** Objects that carry trust, rights or keys: never created or changed by a proposal. */
const KEIN_VORSCHLAG: ReadonlySet<Objektart> = new Set([
  'benutzer',
  'geraet',
  'rechte',
  'schluessel',
  'verein',
]);

/**
 * A transaction of kind `vorschlag`: what a device did offline under a lock that was lifted afterwards (taken in
 * by a device with write right, the head's reason names the author). Nothing is changed: missing objects are
 * created empty, every field part becomes ONE open proposal (decided one by one on the page „Vorschläge“, not as a
 * group). Parts that touch users, devices, rights or keys are refused. The taking-in device needs the right for
 * the page „Vorschläge“.
 */
function vorschlaegeAufnehmen(
  s: AnwendStand,
  k: VorgangKopf,
  teile: readonly TeilInhalt[],
  kontext: AnwendKontext,
  eingang: number,
): Kern {
  const b = s.bestand;
  if (rechteAktiv(b) && !darfSeiteSchreiben(b, k.benutzer, 'vorschlaege', kontext.tag))
    return nein(s, 'ohne Schreibrecht für vorschlaege');
  const angelegt = new Map<string, Objektart>();
  for (const t of teile) {
    if (t.typ !== 'anlegen' && t.typ !== 'feld')
      return nein(s, 'Vorschlag: nur Änderungen von Feldern');
    if (t.typ === 'anlegen') angelegt.set(t.objektId, t.objektart);
  }
  for (const t of teile) {
    const art =
      t.typ === 'anlegen'
        ? t.objektart
        : (b.objekte.get(t.objektId)?.art ?? angelegt.get(t.objektId));
    if (art !== undefined && KEIN_VORSCHLAG.has(art))
      return nein(s, `Vorschlag: Objekte der Art „${art}“ nur über ihre eigenen Seiten`);
  }
  try {
    let w = b;
    for (const t of teile) {
      if (t.typ !== 'anlegen') continue;
      const o = w.objekte.get(t.objektId);
      if (o) {
        if (o.art !== t.objektart)
          return nein(s, `Objekt ${t.objektId} gibt es schon, aber anders`);
      } else w = objektAnlegen(w, t.objektId, t.objektart, { ...t.bezug });
    }
    if (!hatFeldteile(teile)) return nein(s, 'Vorschlag ohne Änderung');
    const grund = `Offline-Änderung einer aufgehobenen Sperre${k.grund ? `: ${k.grund}` : ''}`;
    // the head's reason is the author's note; it is part of the reason text here, not appended again
    const { grund: _kopfGrund, ...kopfOhneGrund } = k;
    void _kopfGrund;
    return {
      stand: { ...s, bestand: vorschlaegeAblegen(w, teile, kopfOhneGrund, eingang, grund) },
      ausgang: { art: 'vorschlag', grund },
    };
  } catch (e) {
    if (e instanceof BestandFehler || e instanceof EintragFehler) return nein(s, e.message);
    throw e;
  }
}

// ---- one received transaction -----------------------------------------------------------------------

function echtheitFehlt(k: VorgangKopf, kontext: AnwendKontext, b: Bestand): string | undefined {
  // ABG-2: a genesis brings its own key, so on a founded club it proves nothing about its device: refused
  // before the numbering, so it neither uses up that device's number nor marks it as a forger
  if (k.art === 'genesis') {
    const schon = schonGegruendet(b);
    if (schon !== undefined) return schon;
  }
  if (kontext.echtheit !== undefined) return `Echtheit: ${kontext.echtheit}`;
  if (kontext.verein !== undefined && kontext.verein !== k.verein)
    return 'Vorgang eines anderen Vereins';
  const kennung = vereinskennung(b);
  if (kennung !== undefined && kennung !== k.verein) return 'Vorgang eines anderen Vereins';
  // unknown or blocked device at this place of the server order (derived from the stock, Z-19)
  if (k.art !== 'genesis' && geraeteAktiv(b)) {
    const g = geraetStatus(b, k.geraet);
    if (g === 'unbekannt') return `Gerät: ${k.geraet} ist unbekannt`;
    if (g === 'gesperrt') return `Gerät: ${k.geraet} ist gesperrt`;
  }
  return undefined;
}

/**
 * The public key the signature of a transaction is checked with: the device's from the stock; for the
 * genesis on an empty stock the key of the device it creates (nothing is known before), on a founded club
 * none (ABG-2). `undefined` = unknown device. Feed it to `vorgangEchtheit` and put the answer into the
 * context.
 */
export function signaturSchluesselFuer(b: Bestand, v: Vorgang): string | undefined {
  if (v.kopf.art === 'genesis') {
    if (schonGegruendet(b) !== undefined) return undefined;
    for (const t of vorgangTeile(v))
      if (t?.inhalt.typ === 'anlegen' && t.inhalt.objektId === geraetObjektId(v.kopf.geraet))
        return t.inhalt.bezug.signaturSchluessel;
    return undefined;
  }
  return geraetSchluessel(b, v.kopf.geraet);
}

interface Eingang {
  readonly vorgang: Vorgang;
  readonly kopfPruef: string;
  readonly eingang: number;
  readonly kontext: AnwendKontext;
}

function mitGeraet(s: AnwendStand, geraet: string, g: GeraetNummern): AnwendStand {
  return { ...s, geraete: new Map(s.geraete).set(geraet, g) };
}

function einordnen(
  s0: AnwendStand,
  e: Eingang,
): { stand: AnwendStand; ergebnisse: VorgangErgebnis[] } {
  const k = e.vorgang.kopf;
  const kennung = vorgangKennung(k);
  const ergebnisse: VorgangErgebnis[] = [];
  const echt = echtheitFehlt(k, e.kontext, s0.bestand);
  if (echt !== undefined) return { stand: s0, ergebnisse: [{ kennung, ausgang: abgelehnt(echt) }] };
  const g = s0.geraete.get(k.geraet) ?? { letzteNr: 0, koepfe: new Map<number, string>() };
  if (g.verdaechtig !== undefined)
    return {
      stand: s0,
      ergebnisse: [
        { kennung, ausgang: abgelehnt(`Gerät ${k.geraet} ist gesperrt: ${g.verdaechtig}`) },
      ],
    };

  const faelschung = (s: AnwendStand, auch: readonly string[]) => {
    const text = `Das Gerät ${k.geraet} hat zwei verschiedene Vorgänge mit Nummer ${k.nr} signiert`;
    const zurueck = new Map(s.zurueck);
    for (const key of [...zurueck.keys()])
      if (key.startsWith(`${k.geraet}:`)) {
        zurueck.delete(key);
        if (!auch.includes(key)) auch = [...auch, key];
      }
    const stand = mitGeraet({ ...s, zurueck, meldungen: [...s.meldungen, text] }, k.geraet, {
      ...g,
      verdaechtig: text,
    });
    return {
      stand,
      ergebnisse: [
        { kennung, ausgang: abgelehnt(text) },
        ...auch.filter((x) => x !== kennung).map((x) => ({ kennung: x, ausgang: abgelehnt(text) })),
      ],
    };
  };

  if (k.nr <= g.letzteNr) {
    const bekannt = g.koepfe.get(k.nr);
    if (bekannt === undefined || bekannt === e.kopfPruef)
      return { stand: s0, ergebnisse: [{ kennung, ausgang: { art: 'gleich' } }] };
    return faelschung(s0, []);
  }
  if (k.nr > g.letzteNr + 1) {
    const da = s0.zurueck.get(kennung);
    if (da === undefined) {
      const zurueck = new Map(s0.zurueck).set(kennung, e);
      return {
        stand: { ...s0, zurueck },
        ergebnisse: [
          { kennung, ausgang: { art: 'gesendet', eingang: e.eingang }, zurueckgestellt: true },
        ],
      };
    }
    if (da.kopfPruef === e.kopfPruef)
      return {
        stand: s0,
        ergebnisse: [
          { kennung, ausgang: { art: 'gesendet', eingang: da.eingang }, zurueckgestellt: true },
        ],
      };
    return faelschung(s0, [kennung]);
  }

  // the next number of this device: apply it, then those that waited for it
  let s = s0;
  let aktuell: Eingang | undefined = e;
  let koepfe = new Map(g.koepfe);
  while (aktuell) {
    const kk: VorgangKopf = aktuell.vorgang.kopf;
    const kn = vorgangKennung(kk);
    const kontext: AnwendKontext = { ...aktuell.kontext, tag: e.kontext.tag };
    const r = kern(s, aktuell.vorgang, kontext, e.eingang);
    const nr = kk.nr;
    koepfe = new Map(koepfe).set(nr, aktuell.kopfPruef);
    s = {
      ...r.stand,
      ausgaenge: new Map(r.stand.ausgaenge).set(kn, r.ausgang),
    };
    s = mitGeraet(s, k.geraet, { letzteNr: nr, koepfe });
    ergebnisse.push({ kennung: kn, ausgang: r.ausgang });
    const key = `${k.geraet}:${nr + 1}`;
    const weiter = s.zurueck.get(key);
    if (weiter) {
      const zurueck = new Map(s.zurueck);
      zurueck.delete(key);
      s = { ...s, zurueck };
    }
    aktuell = weiter;
  }
  return { stand: s, ergebnisse };
}

/**
 * Applies one transaction at its place in the server order. `eingangsnr` must be the next receipt
 * number (`stand.eingang + 1`); feeding a device with packages in any order, with repeats, is
 * `eingaengeAnwenden`. Pure and deterministic: the same state and input give the same result everywhere.
 */
export function vorgangAnwenden(
  stand: AnwendStand,
  vorgang: Vorgang,
  eingangsnr: number,
  kontext: AnwendKontext,
): AnwendErgebnis {
  if (!Number.isSafeInteger(eingangsnr) || eingangsnr !== stand.eingang + 1)
    throw new VorgangFehler(`Eingang ${eingangsnr} folgt nicht auf ${stand.eingang}`);
  const k = vorgang.kopf;
  // a transaction counts only when all its content blocks are here: it is applied at its place in the
  // server order or not at all, so every device ends the same (nothing is consumed while one is missing)
  const fehlend = vorgangFehlendeBloecke(vorgang);
  if (fehlend.length > 0)
    return {
      stand,
      ergebnisse: [
        {
          kennung: vorgangKennung(k),
          ausgang: { art: 'gesendet', eingang: eingangsnr },
          wartetAufBloecke: fehlend,
        },
      ],
    };
  const kopfPruef = sha256Hex(kanonisch(k));
  const meldungen = [...stand.meldungen];
  if (kontext.echtheit === undefined) {
    // the chain: a device that wrote after receipt `basis` must have seen the same chain value
    if (k.basis > stand.eingang)
      meldungen.push(
        `Gabelung: ${vorgangKennung(k)} nennt Eingang ${k.basis}, der noch nicht eingegangen ist`,
      );
    else if (k.basis >= (stand.kettenAb ?? 0) && (stand.ketten[k.basis] ?? '') !== k.basisKette)
      meldungen.push(
        `Gabelung: Server zeigt unterschiedliche Stände (Eingang ${k.basis}, ${vorgangKennung(k)})`,
      );
  }
  const kette = sha256Hex(stand.kette + kopfPruef);
  const s: AnwendStand = {
    ...stand,
    eingang: eingangsnr,
    kette,
    ketten: [...stand.ketten, kette],
    meldungen,
  };
  const r = einordnen(s, { vorgang, kopfPruef, eingang: eingangsnr, kontext });
  return { stand: r.stand, ergebnisse: r.ergebnisse };
}

/** A package as the server delivers it. */
export interface Eingangsvorgang {
  readonly eingang: number;
  readonly vorgang: Vorgang;
}

/**
 * A device's intake: takes packages in any order and with repeats, drops those already applied, applies
 * the gapless run from `stand.eingang + 1` and returns what still waits for a missing receipt number.
 */
export function eingaengeAnwenden(
  stand: AnwendStand,
  eingaenge: readonly Eingangsvorgang[],
  kontextFuer: (e: Eingangsvorgang) => AnwendKontext,
): {
  stand: AnwendStand;
  ergebnisse: readonly VorgangErgebnis[];
  wartend: readonly Eingangsvorgang[];
  /** The receipt that waits for content blocks (everything from it on waits too), if one does. */
  blockWartet?: { readonly eingang: number; readonly bloecke: readonly number[] };
} {
  const nachNummer = new Map<number, Eingangsvorgang>();
  for (const e of eingaenge)
    if (e.eingang > stand.eingang && !nachNummer.has(e.eingang)) nachNummer.set(e.eingang, e);
  let s = stand;
  const ergebnisse: VorgangErgebnis[] = [];
  let blockWartet: { eingang: number; bloecke: readonly number[] } | undefined;
  for (let n = s.eingang + 1; ; n = s.eingang + 1) {
    const e = nachNummer.get(n);
    if (!e) break;
    const fehlend = vorgangFehlendeBloecke(e.vorgang);
    if (fehlend.length > 0) {
      blockWartet = { eingang: n, bloecke: fehlend };
      break;
    }
    nachNummer.delete(n);
    const r = vorgangAnwenden(s, e.vorgang, n, kontextFuer(e));
    s = r.stand;
    ergebnisse.push(...r.ergebnisse);
  }
  return {
    stand: s,
    ergebnisse,
    wartend: [...nachNummer.values()].sort((a, b) => a.eingang - b.eingang),
    ...(blockWartet !== undefined ? { blockWartet } : {}),
  };
}

/**
 * A receipt number whose package cannot be read (not decryptable, not an envelope, a transaction that does
 * not parse, a block that does not fit its head): the number is used up, nothing is applied, the chain
 * moves on and a note says why. Every device that sees the same package takes the same step, so the
 * states stay equal; `paketKennung` is the server's id of the package (its SHA-256).
 */
export function eingangUeberspringen(
  stand: AnwendStand,
  eingangsnr: number,
  paketKennung: string,
  grund: string,
): AnwendStand {
  if (!Number.isSafeInteger(eingangsnr) || eingangsnr !== stand.eingang + 1)
    throw new VorgangFehler(`Eingang ${eingangsnr} folgt nicht auf ${stand.eingang}`);
  const kette = sha256Hex(stand.kette + sha256Hex(`ungueltig:${paketKennung}`));
  return {
    ...stand,
    eingang: eingangsnr,
    kette,
    ketten: [...stand.ketten, kette],
    meldungen: [...stand.meldungen, `Eingang ${eingangsnr}: Paket nicht lesbar (${grund})`],
  };
}

// ---- fingerprints ---------------------------------------------------------------------------------

/** The stock in canonical form (objects by id, log in order). */
export function bestandKanonisch(b: Bestand): unknown {
  return {
    objekte: [...b.objekte.values()].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0)),
    protokoll: b.protokoll,
  };
}

const sortiert = <T>(m: ReadonlyMap<string | number, T>): [string | number, T][] =>
  [...m.entries()].sort((a, b) =>
    String(a[0]) < String(b[0]) ? -1 : String(a[0]) > String(b[0]) ? 1 : 0,
  );

/**
 * SHA-256 over the canonical state: stock, receipt number and chain value, uniqueness keys, device
 * numbering, held-back transactions, outcomes, groups and notes. Every device that applied the same
 * packages has the same value (compared with the marks of other devices, § 3.3).
 */
export function standPruefwert(s: AnwendStand): string {
  return sha256Hex(
    kanonisch({
      bestand: bestandKanonisch(s.bestand),
      eingang: s.eingang,
      kette: s.kette,
      eindeutig: sortiert(s.eindeutig),
      geraete: sortiert(s.geraete).map(([g, n]) => [
        g,
        n.letzteNr,
        sortiert(n.koepfe),
        n.verdaechtig ?? null,
      ]),
      zurueck: sortiert(s.zurueck).map(([key, z]) => [key, z.kopfPruef, z.eingang]),
      ausgaenge: sortiert(s.ausgaenge),
      gruppen: [...s.gruppen].sort(),
      meldungen: s.meldungen,
    }),
  );
}
