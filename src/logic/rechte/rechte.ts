// Rights per page (Verein decision 2026-11-20): every user has a read and a write right
// per page of the app plus the special right „manage users and rights“. Stored as data in the stock:
// one object `rechte:<user>` of kind `rechte` with the field `seiten` (JSON text with validity), so
// rights are versioned like everything else and can later travel signed in the exchange.
//
// Rules: writing implies reading. As long as NO rights object exists, every logged-in user may do
// everything (today's behaviour); the user who first creates rights gets all of them. Giving rights
// needs `rechteVerwalten`; nobody may give themselves more (taking away from oneself is fine); the
// last user who may manage rights cannot take it from themselves. Reading is a rule of the app, not
// encryption: whoever holds the device data can read everything (the UI says so).
import { aendern, objektAnlegen, type Wer } from '../modell/bestand';
import { eintragErsetzen, neuerWertAb } from '../modell/bearbeiten';
import { eintragAm, wertAm } from '../modell/eintraege';
import { tagPlus } from '../modell/tage';
import type { Bestand, Eintrag, Feld, Tag } from '../modell/typen';
import { kennungNormal } from '../benutzer/regeln';
import { RECHTE_SEITEN, istImmerOffen, istRechteSeite, type RechteSeitenId } from './seiten';
import { benutzerGesperrt } from './vertrauen';

export interface SeitenRecht {
  readonly lesen: boolean;
  readonly schreiben: boolean;
}

export interface Rechte {
  /** Pages with a right; a page not listed means no right. */
  readonly seiten: Readonly<Partial<Record<RechteSeitenId, SeitenRecht>>>;
  /** Special right: manage users and rights. */
  readonly rechteVerwalten: boolean;
}

export class RechteFehler extends Error {}

/**
 * One tick in the table of rights (browser finding 1): writing needs reading, so ticking „schreiben“ also
 * ticks „lesen“ and unticking „lesen“ also unticks „schreiben“ — but unticking only „schreiben“ keeps
 * „lesen“ (it removed the whole page before).
 */
export function seitenRechtUmschalten(
  alt: SeitenRecht | undefined,
  spalte: 'lesen' | 'schreiben',
  an: boolean,
): SeitenRecht {
  if (spalte === 'schreiben')
    return an ? { lesen: true, schreiben: true } : { lesen: alt?.lesen === true, schreiben: false };
  return an
    ? { lesen: true, schreiben: alt?.schreiben === true }
    : { lesen: false, schreiben: false };
}

export const KEINE_RECHTE: Rechte = { seiten: {}, rechteVerwalten: false };

/** All rights: every page read and write, and managing rights. */
export function alleRechte(): Rechte {
  return {
    seiten: Object.fromEntries(
      RECHTE_SEITEN.map((s) => [s, { lesen: true, schreiben: true }]),
    ) as Rechte['seiten'],
    rechteVerwalten: true,
  };
}

export const rechteObjektId = (benutzer: string) => `rechte:${kennungNormal(benutzer)}`;

/** Writing without reading makes no sense: writing includes reading. */
export function rechteNormalisieren(r: Rechte): Rechte {
  const seiten: Partial<Record<RechteSeitenId, SeitenRecht>> = {};
  for (const s of RECHTE_SEITEN) {
    const x = r.seiten[s];
    if (!x) continue;
    if (x.lesen || x.schreiben) seiten[s] = { lesen: true, schreiben: x.schreiben };
  }
  return { seiten, rechteVerwalten: r.rechteVerwalten };
}

const VERSION = 1;

/** The stored JSON text of rights: pages as `l` (read) or `ls` (read and write). */
export function rechteAlsText(r: Rechte): string {
  const n = rechteNormalisieren(r);
  const seiten: Record<string, string> = {};
  for (const s of RECHTE_SEITEN) {
    const x = n.seiten[s];
    if (x) seiten[s] = x.schreiben ? 'ls' : 'l';
  }
  return JSON.stringify({ v: VERSION, seiten, rechteVerwalten: n.rechteVerwalten });
}

/** Reads the stored text strictly; `undefined` when it is not usable (then no rights apply). */
export function rechteAusText(text: unknown): Rechte | undefined {
  if (typeof text !== 'string') return undefined;
  let roh: unknown;
  try {
    roh = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof roh !== 'object' || roh === null || Array.isArray(roh)) return undefined;
  const o = roh as Record<string, unknown>;
  if (o.v !== VERSION || typeof o.rechteVerwalten !== 'boolean') return undefined;
  if (typeof o.seiten !== 'object' || o.seiten === null || Array.isArray(o.seiten))
    return undefined;
  const seiten: Partial<Record<RechteSeitenId, SeitenRecht>> = {};
  for (const [k, v] of Object.entries(o.seiten)) {
    if (!istRechteSeite(k) || istImmerOffen(k)) return undefined;
    if (v !== 'l' && v !== 'ls') return undefined;
    seiten[k] = { lesen: true, schreiben: v === 'ls' };
  }
  return { seiten, rechteVerwalten: o.rechteVerwalten };
}

/** Is there any rights object? Without one, every logged-in user may do everything. */
export function rechteAktiv(b: Bestand): boolean {
  for (const o of b.objekte.values()) if (o.art === 'rechte') return true;
  return false;
}

/** The rights of a user on a day; none when nothing usable applies (fails closed once rights exist). */
export function rechteVon(b: Bestand, benutzer: string, tag: Tag): Rechte {
  const o = b.objekte.get(rechteObjektId(benutzer));
  return rechteAusText(wertAm(o?.felder.seiten, tag)) ?? KEINE_RECHTE;
}

export function darfSeiteLesen(b: Bestand, benutzer: string, seite: string, tag: Tag): boolean {
  if (istImmerOffen(seite) || !rechteAktiv(b)) return true;
  return istRechteSeite(seite) && rechteVon(b, benutzer, tag).seiten[seite]?.lesen === true;
}

export function darfSeiteSchreiben(b: Bestand, benutzer: string, seite: string, tag: Tag): boolean {
  if (istImmerOffen(seite) || !rechteAktiv(b)) return true;
  return istRechteSeite(seite) && rechteVon(b, benutzer, tag).seiten[seite]?.schreiben === true;
}

/** May the user manage users and rights? Without rights objects: yes (first start). */
export function darfRechteVerwalten(b: Bestand, benutzer: string, tag: Tag): boolean {
  return !rechteAktiv(b) || rechteVon(b, benutzer, tag).rechteVerwalten;
}

/** Is `neu` at most as much as `alt` (nothing added)? */
export function nurWeniger(alt: Rechte, neu: Rechte): boolean {
  const a = rechteNormalisieren(alt);
  const n = rechteNormalisieren(neu);
  if (n.rechteVerwalten && !a.rechteVerwalten) return false;
  for (const s of RECHTE_SEITEN) {
    const x = n.seiten[s];
    if (!x) continue;
    const y = a.seiten[s];
    if (!y || (x.lesen && !y.lesen) || (x.schreiben && !y.schreiben)) return false;
  }
  return true;
}

/** Every user that has a rights object (identifiers). */
export function benutzerMitRechten(b: Bestand): string[] {
  return [...b.objekte.values()]
    .filter((o) => o.art === 'rechte')
    .map((o) => o.id.slice('rechte:'.length));
}

/**
 * The users who may manage users and rights on a day and are not blocked: the club needs at least one of
 * them (a club without one could not change a right or unblock anybody any more).
 */
export function aktiveVerwalter(b: Bestand, tag: Tag): string[] {
  return benutzerMitRechten(b).filter(
    (k) => rechteVon(b, k, tag).rechteVerwalten && !benutzerGesperrt(b, k),
  );
}

function gleicheRechte(b: Bestand, ziel: string, ab: Tag, neu: Rechte): boolean {
  return rechteAlsText(rechteVon(b, ziel, ab)) === rechteAlsText(neu);
}

/** What both allow (for an entry that a backdated withdrawal must not let grant more). */
function schnittmenge(a: Rechte, b: Rechte): Rechte {
  const seiten: Partial<Record<RechteSeitenId, SeitenRecht>> = {};
  for (const s of RECHTE_SEITEN) {
    const x = a.seiten[s];
    const y = b.seiten[s];
    if (x && y && x.lesen && y.lesen)
      seiten[s] = { lesen: true, schreiben: x.schreiben && y.schreiben };
  }
  return { seiten, rechteVerwalten: a.rechteVerwalten && b.rechteVerwalten };
}

/**
 * The entries after a withdrawal from `ab` on that leaves `rest`: what starts later keeps only what the
 * withdrawal leaves. A later day that only added to what the user had (`davor`) is left out when the days
 * before it have just `rest` anyway, so that it does not end rights that are given back later.
 */
function nachEntzug(feld: Feld, ab: Tag, davor: Rechte, rest: Rechte, wer: Wer): Feld {
  const istSpaeter = (e: Eintrag) => e.gueltigAb !== undefined && e.gueltigAb > ab;
  const spaeter = feld
    .filter(istSpaeter)
    .sort((x, y) => (x.gueltigAb ?? '').localeCompare(y.gueltigAb ?? ''));
  let r: Feld = feld.filter((e) => !istSpaeter(e));
  let zuletzt = rechteAlsText(rest);
  for (const e of spaeter) {
    const rechte = rechteAusText(e.wert) ?? KEINE_RECHTE;
    if (nurWeniger(rechte, davor) && zuletzt === rechteAlsText(rest)) {
      // left out: the entry that ended for it lasts as long as it did
      const vortag = tagPlus(e.gueltigAb ?? ab, -1);
      const bisher = eintragAm(r, vortag);
      if (bisher?.gueltigBis === vortag) {
        const bis = { gueltigBis: e.gueltigBis ?? null };
        r = r.map((x) => (x === bisher ? (eintragErsetzen([x], 0, bis, wer)[0] as Eintrag) : x));
      }
      continue;
    }
    const wert = rechteAlsText(schnittmenge(rechte, rest));
    r = [...r, wert === e.wert ? e : (eintragErsetzen([e], 0, { wert }, wer)[0] as Eintrag)];
    zuletzt = wert;
  }
  return r;
}

function schreibeRechte(
  b: Bestand,
  aenderungsId: string,
  ziel: string,
  rechte: Rechte,
  ab: Tag,
  wer: Wer,
): Bestand {
  const id = rechteObjektId(ziel);
  const mit = b.objekte.has(id) ? b : objektAnlegen(b, id, 'rechte');
  const vorher = mit.objekte.get(id)?.felder.seiten ?? [];
  // owner decision 4 (MIT-3): a withdrawal (nothing added) also cancels rights scheduled for later, which would
  // otherwise come back by themselves. The later changes stay, planned ones too (they may take rights away),
  // but keep only what the withdrawal leaves
  const davor = rechteVon(mit, ziel, ab);
  const entzug =
    vorher.length > 0 && nurWeniger(davor, rechte) && !gleicheRechte(mit, ziel, ab, rechte);
  const alt = entzug ? nachEntzug(vorher, ab, davor, rechte, wer) : vorher;
  return aendern(
    mit,
    aenderungsId,
    id,
    'seiten',
    neuerWertAb(alt, rechteAlsText(rechte), ab, wer),
    wer,
  );
}

/**
 * Sets the rights of `ziel` from a day on (`akteur` = the logged-in user). Refused with a
 * `RechteFehler` (German text) unless the actor may manage rights; the actor cannot give themselves
 * more than they have (taking away is fine); the last manager cannot lose the right to manage.
 * The very first call (no rights object yet) first gives the actor all rights (change id
 * `<aenderungsId>.start`), then applies the change under the normal rules. The first grant must not begin in
 * the future (owner decision 4): the actor would have no rights until then, and nobody could change anything.
 * `heute` is the day of the call (omitted: not checked). Nothing is changed when it throws (the stock is
 * immutable).
 */
export function rechteSetzen(
  b: Bestand,
  aenderungsId: string,
  akteur: string,
  ziel: string,
  neu: Rechte,
  ab: Tag,
  wer: Wer,
  heute?: Tag,
): Bestand {
  let stand = b;
  if (!rechteAktiv(b)) {
    if (heute !== undefined && ab > heute)
      throw new RechteFehler(
        'Die erste Rechtevergabe muss ab heute oder früher gelten, sonst hätte niemand mehr Rechte.',
      );
    stand = schreibeRechte(b, `${aenderungsId}.start`, akteur, alleRechte(), ab, wer);
  }
  if (!darfRechteVerwalten(stand, akteur, ab))
    throw new RechteFehler('Nur wer Benutzer und Rechte verwalten darf, kann Rechte ändern.');
  const normal = rechteNormalisieren(neu);
  if (
    kennungNormal(akteur) === kennungNormal(ziel) &&
    !nurWeniger(rechteVon(stand, akteur, ab), normal)
  )
    throw new RechteFehler('Du kannst dir selbst keine Rechte geben, nur nehmen.');
  const danach = schreibeRechte(stand, aenderungsId, ziel, normal, ab, wer);
  const tagHeute = heute ?? wer.am.slice(0, 10);
  if (
    kennungNormal(akteur) === kennungNormal(ziel) &&
    !nurWeniger(rechteVon(stand, akteur, tagHeute), rechteVon(danach, akteur, tagHeute))
  )
    throw new RechteFehler('Du kannst dir selbst keine Rechte geben, nur nehmen.');
  const ohne = 'Mindestens ein Benutzer muss Benutzer und Rechte verwalten dürfen.';
  if (aktiveVerwalter(danach, ab).length === 0) throw new RechteFehler(ohne);
  const tag = tagOhneVerwalter(stand, danach, ab);
  if (tag !== undefined) throw new RechteFehler(`${ohne} ${keinenAm(tag)}`);
  return danach;
}

/**
 * The first day after `ab` on which `nachher` has nobody who may manage users and rights although `vorher`
 * had somebody (rights are planned ahead; days that had nobody before stay as they are).
 */
export function tagOhneVerwalter(vorher: Bestand, nachher: Bestand, ab: Tag): Tag | undefined {
  return wechselTage(nachher)
    .filter((t) => t > ab)
    .find((t) => aktiveVerwalter(nachher, t).length === 0 && aktiveVerwalter(vorher, t).length > 0);
}

/** The sentence that names such a day. */
export const keinenAm = (tag: Tag): string =>
  `Am ${tag.split('-').reverse().join('.')} gäbe es keinen.`;

/** The days on which some user's rights begin or have just ended, in order. */
function wechselTage(b: Bestand): Tag[] {
  const tage = new Set<Tag>();
  for (const o of b.objekte.values()) {
    if (o.art !== 'rechte') continue;
    for (const e of o.felder.seiten ?? []) {
      if (e.gueltigAb !== undefined) tage.add(e.gueltigAb);
      if (e.gueltigBis !== undefined) tage.add(tagPlus(e.gueltigBis, 1));
    }
  }
  return [...tage].sort();
}

/** The rights of every user that has a rights object, on a day (for the page). */
export function rechteTabelle(b: Bestand, tag: Tag): Map<string, Rechte> {
  return new Map(benutzerMitRechten(b).map((k) => [k, rechteVon(b, k, tag)]));
}
