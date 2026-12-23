// Creating a member and recording a leaving: a new person with address, contacts and an
// individual membership (number = next free one), and the leaving of a whole membership with its
// participations. Everything runs through `aendern`, so every step is in the log with the field before
// and after; nothing is ever removed — a withdrawn leaving is a correcting entry.
import { FELD_ZUSAMMENGEFUEHRT } from '../ansichten/dubletten';
import { endenAm, eintragErsetzen, neuerWertAb } from './bearbeiten';
import { aendern, BestandFehler, objektAnlegen, type Wer } from './bestand';
import { eintragAm, gleich, istTag, wertAm } from './eintraege';
import type { Kennungen } from './familie';
import { tagPlus } from './tage';
import type { Aenderung, Bestand, Eintrag, Feld, Objekt, Tag, Wert } from './typen';

export const KONTAKTARTEN = [
  'telefon',
  'telefonDienst',
  'mobil',
  'fax',
  'email',
  'homepage',
] as const;
export type Kontaktart = (typeof KONTAKTARTEN)[number];

/**
 * The contacts of a new member with a value still in the input (UI-16): typed but not taken with „Kontakt
 * übernehmen“, it was dropped silently on „Mitglied anlegen“; now it goes in.
 */
export function kontakteMitOffenem(
  kontakte: readonly { readonly art: Kontaktart; readonly wert: string }[],
  art: Kontaktart,
  offen: string | undefined,
): { art: Kontaktart; wert: string }[] {
  const wert = (offen ?? '').trim();
  return wert === '' ? [...kontakte] : [...kontakte, { art, wert }];
}
export const ANSCHRIFTSARTEN = ['haupt', 'post'] as const;
export type Anschriftsart = (typeof ANSCHRIFTSARTEN)[number];

export interface AnschriftDaten {
  readonly zusatz?: string;
  readonly strasse?: string;
  readonly hausnummer?: string;
  readonly plz?: string;
  readonly ort?: string;
  readonly land?: string;
}

export interface NeuesMitglied {
  /** `organisation`: `nachname` holds the name of the organisation. Default `natuerlich`. */
  readonly art?: 'natuerlich' | 'organisation';
  readonly anrede?: string | undefined;
  readonly titel?: string | undefined;
  readonly vorname?: string | undefined;
  readonly nachname: string;
  readonly geburtsdatum?: Tag | undefined;
  readonly geschlecht?: string | undefined;
  readonly anschrift?: AnschriftDaten;
  readonly kontakte?: readonly { readonly art: Kontaktart; readonly wert: string }[];
  readonly eintritt: Tag;
  /** Default: `naechsteMitgliedsnummer`. */
  readonly mitgliedsnummer?: string;
}

export interface AngelegtesMitglied {
  readonly bestand: Bestand;
  readonly personId: string;
  readonly mitgliedschaftId: string;
  readonly teilnahmeId: string;
  readonly mitgliedsnummer: string;
}

const leer = (s: string | undefined | null) => s === undefined || s === null || s.trim() === '';

/** Every number already taken: memberships and persons (a dependant keeps their SPG number). */
function vergebeneNummern(b: Bestand): Set<string> {
  const nummern = new Set<string>();
  for (const o of b.objekte.values()) {
    if (o.art === 'mitgliedschaft') {
      for (const e of o.felder.mitgliedsnummer ?? []) {
        if (e.wert !== null && String(e.wert).trim() !== '') nummern.add(String(e.wert).trim());
      }
    } else if (o.art === 'person' && o.bezug.spgMitgliedId) {
      nummern.add(o.bezug.spgMitgliedId.trim());
    }
  }
  return nummern;
}

/**
 * The next free membership number: the highest purely numeric one + 1, written in the format of the
 * existing ones (a highest number with leading zeros keeps its width: `0099` → `0100`). `1` if there is
 * none yet. Numbers that are not purely numeric are ignored.
 */
export function naechsteMitgliedsnummer(b: Bestand): string {
  let hoechste: bigint | undefined;
  let breite = 0;
  let nullen = false;
  for (const n of vergebeneNummern(b)) {
    if (!/^\d+$/.test(n)) continue;
    const wert = BigInt(n);
    if (hoechste === undefined || wert > hoechste) hoechste = wert;
    if (n.length > 1 && n.startsWith('0')) {
      nullen = true;
      breite = Math.max(breite, n.length);
    }
  }
  const nächste = ((hoechste ?? 0n) + 1n).toString();
  return nullen ? nächste.padStart(breite, '0') : nächste;
}

const eintrag = (wert: Wert, ab: Tag | undefined, wer: Wer): Eintrag => ({
  wert,
  ...(ab ? { gueltigAb: ab } : {}),
  erfasstAm: wer.am,
  quelle: wer.quelle ?? 'app',
  ...(wer.von !== undefined ? { erfasstVon: wer.von } : {}),
  ...(wer.geraet !== undefined ? { geraet: wer.geraet } : {}),
});

function setzen(
  b: Bestand,
  neu: Kennungen,
  objektId: string,
  feld: string,
  wert: Wert,
  ab: Tag | undefined,
  wer: Wer,
): Bestand {
  return aendern(b, `mit-${neu()}`, objektId, feld, [eintrag(wert, ab, wer)], wer);
}

function objektVon(b: Bestand, id: string): Objekt {
  const o = b.objekte.get(id);
  if (!o) throw new BestandFehler(`Objekt ${id} unbekannt`);
  return o;
}

function anschriftFelder(
  b: Bestand,
  neu: Kennungen,
  id: string,
  daten: AnschriftDaten,
  wer: Wer,
): Bestand {
  let r = b;
  for (const [feld, wert] of Object.entries(daten)) {
    if (!leer(wert)) r = setzen(r, neu, id, feld, wert.trim(), undefined, wer);
  }
  return r;
}

const hatAnschrift = (a: AnschriftDaten) => Object.values(a).some((w) => !leer(w));

/** A new address of a person (`anschrift:<art>:<id>`); at least one field must be filled. */
export function anschriftAnlegen(
  b: Bestand,
  neu: Kennungen,
  personId: string,
  art: Anschriftsart,
  daten: AnschriftDaten,
  wer: Wer,
): { readonly bestand: Bestand; readonly id: string } {
  if (objektVon(b, personId).art !== 'person') throw new BestandFehler('Keine Person');
  if (!ANSCHRIFTSARTEN.includes(art)) throw new BestandFehler(`Unbekannte Anschriftsart ${art}`);
  if (!hatAnschrift(daten)) throw new BestandFehler('Die Anschrift ist leer');
  const id = `anschrift:${art}:${neu()}`;
  const r = objektAnlegen(b, id, 'anschrift', { personId, art });
  return { bestand: anschriftFelder(r, neu, id, daten, wer), id };
}

/** A new contact (phone, e-mail …) of a person; the value must not be empty. */
export function kontaktAnlegen(
  b: Bestand,
  neu: Kennungen,
  personId: string,
  art: Kontaktart,
  wert: string,
  wer: Wer,
): { readonly bestand: Bestand; readonly id: string } {
  if (objektVon(b, personId).art !== 'person') throw new BestandFehler('Keine Person');
  if (!KONTAKTARTEN.includes(art)) throw new BestandFehler(`Unbekannte Kontaktart ${art}`);
  if (leer(wert)) throw new BestandFehler('Der Kontakt ist leer');
  const id = `kontakt:${neu()}`;
  const r = objektAnlegen(b, id, 'kontakt', { personId, art });
  return { bestand: setzen(r, neu, id, 'wert', wert.trim(), undefined, wer), id };
}

/**
 * Creates a member: person, optional main address, contacts, an individual membership (entry day, number),
 * the participation as head from the entry day and the person as payer. Required: last name (name of the
 * organisation) and a real entry day. A number already taken is refused. Nothing is changed when it throws.
 */
export function mitgliedAnlegen(
  b: Bestand,
  neu: Kennungen,
  daten: NeuesMitglied,
  wer: Wer,
): AngelegtesMitglied {
  const art = daten.art ?? 'natuerlich';
  if (art !== 'natuerlich' && art !== 'organisation') throw new BestandFehler('Unbekannte Art');
  if (leer(daten.nachname))
    throw new BestandFehler(art === 'organisation' ? 'Der Name fehlt' : 'Der Nachname fehlt');
  if (!istTag(daten.eintritt)) throw new BestandFehler('Das Eintrittsdatum ist kein echter Tag');
  if (!leer(daten.geburtsdatum) && !istTag(daten.geburtsdatum ?? ''))
    throw new BestandFehler('Das Geburtsdatum ist kein echter Tag');
  for (const k of daten.kontakte ?? []) {
    if (!KONTAKTARTEN.includes(k.art)) throw new BestandFehler(`Unbekannte Kontaktart ${k.art}`);
  }
  const nummer = leer(daten.mitgliedsnummer)
    ? naechsteMitgliedsnummer(b)
    : (daten.mitgliedsnummer ?? '').trim();
  const schluessel = (n: string) => (/^\d+$/.test(n) ? BigInt(n).toString() : n);
  if ([...vergebeneNummern(b)].some((n) => schluessel(n) === schluessel(nummer)))
    throw new BestandFehler(`Die Mitgliedsnummer ${nummer} ist schon vergeben`);

  const eintritt = daten.eintritt;
  const person = `person:${neu()}`;
  let r = objektAnlegen(b, person, 'person');
  r = setzen(r, neu, person, 'art', art, undefined, wer);
  const felder: [string, string | undefined][] = [
    ['anrede', daten.anrede],
    ['titel', daten.titel],
    ['vorname', daten.vorname],
    ['nachname', daten.nachname],
    ['geburtsdatum', daten.geburtsdatum],
    ['geschlecht', daten.geschlecht],
  ];
  for (const [feld, wert] of felder) {
    if (!leer(wert)) r = setzen(r, neu, person, feld, (wert ?? '').trim(), undefined, wer);
  }
  if (daten.anschrift && hatAnschrift(daten.anschrift)) {
    r = anschriftAnlegen(r, neu, person, 'haupt', daten.anschrift, wer).bestand;
  }
  for (const k of daten.kontakte ?? []) {
    if (!leer(k.wert)) r = kontaktAnlegen(r, neu, person, k.art, k.wert, wer).bestand;
  }
  const mid = `mitgliedschaft:${neu()}`;
  r = objektAnlegen(r, mid, 'mitgliedschaft');
  r = setzen(r, neu, mid, 'mitgliedsnummer', nummer, undefined, wer);
  r = setzen(r, neu, mid, 'art', 'einzel', eintritt, wer);
  r = setzen(r, neu, mid, 'eintritt', eintritt, eintritt, wer);
  r = setzen(r, neu, mid, 'zahlerPersonId', person, eintritt, wer);
  const tid = `teilnahme:${neu()}`;
  r = objektAnlegen(r, tid, 'teilnahme', { mitgliedschaftId: mid, personId: person });
  r = setzen(r, neu, tid, 'rolle', 'haupt', eintritt, wer);
  return {
    bestand: r,
    personId: person,
    mitgliedschaftId: mid,
    teilnahmeId: tid,
    mitgliedsnummer: nummer,
  };
}

export interface Austritt {
  readonly kuendigungAm?: Tag;
  readonly austritt: Tag;
  readonly grund?: string;
}

const tagVon = (wer: Wer): Tag => wer.am.slice(0, 10);

/**
 * The new entry list of a field with one value: the first entry has no validity (as in the import);
 * later ones end the open entries the day before and start on the day of the recording.
 */
function neuerStand(objekt: Objekt, feld: string, wert: Wert, wer: Wer) {
  const alt = objekt.felder[feld] ?? [];
  return alt.length === 0
    ? [eintrag(wert, undefined, wer)]
    : neuerWertAb(alt, wert, tagVon(wer), wer);
}

function mitgliedschaft(b: Bestand, id: string): Objekt {
  const m = objektVon(b, id);
  if (m.art !== 'mitgliedschaft') throw new BestandFehler('Keine Mitgliedschaft');
  return m;
}

const teilnahmen = (b: Bestand, mitgliedschaftId: string) =>
  [...b.objekte.values()].filter(
    (o) => o.art === 'teilnahme' && o.bezug.mitgliedschaftId === mitgliedschaftId,
  );

/**
 * The entry day of a membership as seen on `tag`, '' when unknown. The app stores it as valid from the
 * entry day itself, so before that day no entry applies: the earliest one then tells the (future) day.
 */
export function eintrittAm(m: Objekt, tag: Tag): string {
  const feld = m.felder.eintritt ?? [];
  const fruehester = [...feld].sort((x, y) =>
    (x.gueltigAb ?? '').localeCompare(y.gueltigAb ?? ''),
  )[0];
  return String((eintragAm(feld, tag) ?? fruehester)?.wert ?? '');
}

/**
 * After the field `eintritt` of a membership changed (`vorher` → `b`) to an earlier day: what began on the
 * old entry day begins on the new one (kind of membership, payer, the roles of who joined then). Who has an
 * own later start keeps it, as does who was in another membership on or after the new day (split off,
 * re-hung, joined later): an earlier start would count the person twice. A later entry day changes nothing
 * else.
 */
export function eintrittNachziehen(
  vorher: Bestand,
  b: Bestand,
  neu: Kennungen,
  mitgliedschaftId: string,
  wer: Wer,
): Bestand {
  const alt = vorher.objekte.get(mitgliedschaftId);
  const jetzt = b.objekte.get(mitgliedschaftId);
  if (alt?.art !== 'mitgliedschaft' || !jetzt) return b;
  const bisher = eintrittAm(alt, tagVon(wer));
  const ab = eintrittAm(jetzt, tagVon(wer));
  if (!istTag(bisher) || !istTag(ab) || ab >= bisher) return b;
  let r = b;
  const vorziehen = (id: string, feld: string) => {
    const eintraege = r.objekte.get(id)?.felder[feld] ?? [];
    const i = eintraege.findIndex((e) => e.gueltigAb === bisher);
    if (i < 0 || eintraege.some((e) => (e.gueltigAb ?? '') < bisher && e.gueltigAb !== undefined))
      return;
    const nachher = eintragErsetzen(eintraege, i, { gueltigAb: ab }, wer);
    r = aendern(r, `mit-${neu()}`, id, feld, nachher, wer);
  };
  vorziehen(mitgliedschaftId, 'art');
  vorziehen(mitgliedschaftId, 'zahlerPersonId');
  for (const t of teilnahmen(r, mitgliedschaftId))
    if (!warAnderswo(r, t, ab, bisher)) vorziehen(t.id, 'rolle');
  return r;
}

/** Did a participation of the person in another membership end from `von` on and before `bis`? */
const warAnderswo = (b: Bestand, t: Objekt, von: Tag, bis: Tag) =>
  [...b.objekte.values()].some(
    (o) =>
      o.art === 'teilnahme' &&
      o.id !== t.id &&
      o.bezug.personId === t.bezug.personId &&
      (o.felder.rolle ?? []).some(
        (e) =>
          e.wert !== null &&
          e.gueltigBis !== undefined &&
          e.gueltigBis >= von &&
          e.gueltigBis < bis,
      ),
  );

/** Does the person's participation continue in another membership from that day (split off, moved)? */
const gehtWeiter = (b: Bestand, t: Objekt, ab: Tag) =>
  [...b.objekte.values()].some(
    (o) =>
      o.art === 'teilnahme' &&
      o.id !== t.id &&
      o.bezug.personId === t.bezug.personId &&
      (o.felder.rolle ?? []).some((e) => e.gueltigAb === ab),
  );

/** Does the participation end on that day: nothing of it goes on, and a role lasts until then? */
const endetAm = (rolle: Feld, tag: Tag) =>
  rolle.every((e) => e.gueltigBis !== undefined && e.gueltigBis <= tag) &&
  rolle.some((e) => e.wert !== null && e.gueltigBis === tag);

/** Is some entry still open after that day? */
const offenNach = (rolle: Feld, tag: Tag) =>
  rolle.some((e) => e.gueltigBis === undefined || e.gueltigBis > tag);

/** The last day of a role list, `undefined` when it is open. */
const letzterTag = (rolle: Feld): Tag | undefined =>
  rolle.every((e) => e.gueltigBis !== undefined)
    ? rolle
        .map((e) => e.gueltigBis ?? '')
        .sort()
        .at(-1)
    : undefined;

/** What the log tells about a participation up to a point; see `austrittsEnde`. */
interface Verlauf {
  readonly durch: boolean;
  readonly davor?: Feld | undefined;
  /** The list was changed while a leaving was noted, into one that leaving does not end. */
  readonly seitAustritt?: boolean;
  /** `davor` was renewed after a change: it counts also for a participation that came already ended. */
  readonly erneuert?: boolean;
  readonly seitherGeaendert?: boolean;
  readonly seitdem?: Ende['seitdem'];
}

/** `v` after a change of the role list, made while the membership's leaving day was `dann`. */
function weiter(v: Verlauf, a: Aenderung, dann: string, mitgebracht: boolean, wer: Wer): Verlauf {
  const { durch } = v;
  // not ended by the leaving day of that moment: whatever was before no longer matters
  if (!endetAm(a.nachher, dann)) return { durch, seitAustritt: dann !== '' };
  if (endetAm(a.vorher, dann)) return { ...v, seitherGeaendert: true, seitdem: undefined };
  if (!offenNach(a.vorher, dann)) {
    // extended past an end that was planned before the leaving: that end was dropped, don't keep it
    const geplant = v.davor ? letzterTag(v.davor) : undefined;
    if (geplant === undefined || geplant >= dann) return v;
    const davor = ohneAustritt(a.nachher, { seitherGeaendert: true }, dann, undefined, wer);
    return { durch, davor, erneuert: true };
  }
  const bisher = letzterTag(a.vorher);
  // only an end the leaving made (or one that came with the data) may be opened again
  if (v.seitherGeaendert && bisher !== undefined && (v.davor || mitgebracht)) {
    const vorEnde = v.davor && (!mitgebracht || v.erneuert) ? { davor: v.davor } : {};
    const ende = { ...vorEnde, seitherGeaendert: true };
    const davor = mitGeplantem(a.vorher, ende, bisher, undefined, wer);
    return { durch, davor, erneuert: true, seitdem: { rolle: a.vorher, alt: bisher } };
  }
  if (v.davor) return v;
  // changed since a leaving was recorded: nothing of it was planned before, so all of it stays
  if (v.seitAustritt || v.seitherGeaendert)
    return {
      durch,
      davor: a.vorher,
      erneuert: true,
      seitdem: { rolle: a.vorher, alt: bisher ?? '' },
    };
  return { durch, davor: a.vorher };
}

/** The participation and, for a copy made by a merge, what it was copied from, back to the first one. */
function kopiertAus(b: Bestand, t: Objekt): Map<string, Objekt> {
  const kette = new Map([[t.id, t]]);
  let q = b.objekte.get(t.bezug.kopiertVon ?? '');
  while (q && !kette.has(q.id)) {
    kette.set(q.id, q);
    q = b.objekte.get(q.bezug.kopiertVon ?? '');
  }
  return kette;
}

/**
 * Did the leaving on `tag` end the participation, and not a removal of its own noted for the same day?
 * `undefined` when not. Told by the log: when the participation came to end that day, the membership's
 * leaving day was `tag` already. Without a recorded change of the leaving day (it came with the data) the
 * leaving counts. `davor` is the role list as it was before the leaving shortened it, when the log has it;
 * `seitherGeaendert` says that the role was changed after that (a head change, an earlier entry day). A
 * list changed since and shortened again gives a new `davor` with those changes (and the planned entries
 * from before); `seitdem` then keeps that list without the planned ones, with its last day `alt` ('' when
 * it is open). A copy made by a merge goes on from what is known of its source.
 */
function austrittsEnde(b: Bestand, m: Objekt, t: Objekt, tag: Tag, wer: Wer): Ende | undefined {
  if (!endetAm(t.felder.rolle ?? [], tag)) return undefined;
  // the leaving day field as the log goes along, starting with what it was before its first change
  const erste = b.protokoll.find(
    (a) => a.status === 'angewendet' && a.objektId === m.id && a.feld === 'austritt',
  );
  if (!erste) return {};
  let feld = erste.vorher;
  let am = erste.erfasstAm;
  const austritt = () => wertAm(feld, tagVon({ am }));
  const kette = kopiertAus(b, t);
  // a participation that came with the data already ended by its leaving: nothing is known of before
  const erster = [...kette.values()].at(-1) ?? t;
  const erstRolle = b.protokoll.find(
    (a) => a.status === 'angewendet' && a.objektId === erster.id && a.feld === 'rolle',
  );
  const mitgebracht = endetAm(erstRolle?.vorher ?? erster.felder.rolle ?? [], String(austritt()));
  const anfang: Verlauf = { durch: austritt() === tag };
  const verlauf = new Map<string, Verlauf>();
  for (const a of b.protokoll) {
    if (a.status !== 'angewendet') continue;
    if (a.objektId === m.id && a.feld === 'austritt') [feld, am] = [a.nachher, a.erfasstAm];
    const o = a.feld === 'rolle' ? kette.get(a.objektId) : undefined;
    if (!o) continue;
    // the first entry of a copy takes over its source as it is at that moment
    const quelle = a.vorher.length === 0 ? o.bezug.kopiertVon : undefined;
    if (quelle !== undefined) {
      verlauf.set(o.id, verlauf.get(quelle) ?? anfang);
      continue;
    }
    let v = verlauf.get(o.id) ?? anfang;
    if (!endetAm(a.vorher, tag) && endetAm(a.nachher, tag)) v = { ...v, durch: austritt() === tag };
    verlauf.set(o.id, weiter(v, a, String(austritt() ?? ''), mitgebracht, wer));
  }
  const { durch, davor, erneuert, seitherGeaendert = false, seitdem } = verlauf.get(t.id) ?? anfang;
  if (!durch) return undefined;
  if (!davor || (mitgebracht && !erneuert)) return {};
  return { davor, seitherGeaendert, ...(seitdem ? { seitdem } : {}) };
}

/**
 * The role list of a participation the leaving on `alt` ended, once it ends with `neu` instead (no `neu`:
 * the leaving is taken back). Unchanged since the leaving, it is the list from before again (planned
 * entries included), cut at `neu`; else only the end moves. An end planned before the leaving was
 * recorded stays the latest one either way.
 */
function ohneAustritt(rolle: Feld, ende: Ende, alt: Tag, neu: Tag | undefined, wer: Wer): Feld {
  if (ende.davor && !ende.seitherGeaendert)
    return neu !== undefined && offenNach(ende.davor, neu)
      ? endenAm(ende.davor, neu, wer)
      : ende.davor;
  const geplant = ende.davor ? letzterTag(ende.davor) : undefined;
  const bis = geplant !== undefined && (neu === undefined || geplant < neu) ? geplant : neu;
  let r = rolle;
  rolle.forEach((e, i) => {
    if (e.gueltigBis === alt && e.wert !== null)
      r = eintragErsetzen(r, i, { gueltigBis: bis ?? null }, wer);
  });
  return r;
}

type Ende = {
  readonly davor?: Feld;
  readonly seitherGeaendert?: boolean;
  readonly seitdem?: { readonly rolle: Feld; readonly alt: Tag };
};

/**
 * `ohneAustritt`, and a participation changed since the leaving gets the entries back that were planned for
 * after the leaving day (a head change), too.
 */
function mitGeplantem(rolle: Feld, ende: Ende, alt: Tag, neu: Tag | undefined, wer: Wer): Feld {
  const geplant = ende.davor?.filter((e) => (e.gueltigAb ?? '') > alt) ?? [];
  if (!ende.seitherGeaendert || geplant.length === 0)
    return ohneAustritt(rolle, ende, alt, neu, wer);
  const bisher = eintragAm(ende.davor ?? [], alt);
  let r = rolle;
  rolle.forEach((e, i) => {
    if (e.gueltigBis === alt && e.wert !== null)
      r = eintragErsetzen(r, i, { gueltigBis: bisher ? (bisher.gueltigBis ?? null) : alt }, wer);
  });
  r = [...r, ...geplant];
  return neu !== undefined && offenNach(r, neu) ? endenAm(r, neu, wer) : r;
}

/** Whom an entry naming `id` means today: the person kept when it was merged, over several merges. */
function behaltenePerson(b: Bestand, id: Wert): Wert {
  const gesehen = new Set<Wert>();
  let person = id;
  while (!gesehen.has(person)) {
    gesehen.add(person);
    const ziel = b.objekte.get(String(person))?.felder[FELD_ZUSAMMENGEFUEHRT]?.at(-1)?.wert;
    if (!ziel) break;
    person = ziel;
  }
  return person;
}

/**
 * Opens the participations again that the leaving on `alt` ended, up to `neu`. A head change planned before
 * the leaving comes back with them, unless the family would then not have exactly one head: who was made
 * head since stays, as does the old head when the planned one is not in the family any more. The payer
 * planned with that change goes, too, and so does a leaving of the old head planned with it. No payer
 * planned for after the leaving day stays who is not in the family on that day.
 */
function wiederOeffnen(
  r0: Bestand,
  neu: Kennungen,
  m: Objekt,
  offene: ReadonlyMap<string, Ende>,
  alt: Tag,
  nun: Tag | undefined,
  wer: Wer,
): Bestand {
  // participations of a person merged into another one are shown nowhere
  const alle = teilnahmen(r0, m.id).filter(
    (t) => !r0.objekte.get(t.bezug.personId ?? '')?.felder[FELD_ZUSAMMENGEFUEHRT]?.length,
  );
  const rolleVon = (t: Objekt) => t.felder.rolle ?? [];
  // the days on which something planned or recorded before the leaving is missing now
  const tage = new Set<Tag>();
  for (const t of alle)
    for (const e of offene.get(t.id)?.davor ?? [])
      if (
        e.gueltigAb !== undefined &&
        !rolleVon(t).some((x) => x.gueltigAb === e.gueltigAb && x.wert === e.wert)
      )
        tage.add(e.gueltigAb);
  const haeupter = (liste: (t: Objekt, ende: Ende) => Feld, tag: Tag) =>
    alle.filter((t) => {
      const ende = offene.get(t.id);
      return wertAm(ende ? liste(t, ende) : rolleVon(t), tag) === 'haupt';
    });
  const zurueck = (t: Objekt, ende: Ende) => mitGeplantem(rolleVon(t), ende, alt, undefined, wer);
  const widerspruch = [...tage].some((tag) => haeupter(zurueck, tag).length !== 1);
  // Without the planned entries only the end moves, in the present list or in the one `seitdem` keeps.
  let mitSeitdem = true;
  const standVon = (t: Objekt, ende: Ende) =>
    (mitSeitdem && ende.seitdem) || { rolle: rolleVon(t), alt };
  const nurEnde = (t: Objekt, ende: Ende) => {
    const stand = standVon(t, ende);
    return ohneAustritt(
      stand.rolle,
      { ...ende, seitherGeaendert: true },
      stand.alt,
      undefined,
      wer,
    );
  };
  // An end the old head got with a head change (planned to be something else than head when leaving) is
  // dropped with that change: when nobody else is head by then, nobody would be after it.
  const bleibt = (t: Objekt, ende: Ende) => {
    const stand = standVon(t, ende);
    const davor = ende.davor ?? [];
    const bis = letzterTag(davor);
    const abgegeben =
      wertAm(stand.rolle, stand.alt) === 'haupt' &&
      bis !== undefined &&
      wertAm(davor, bis) !== 'haupt' &&
      !alle.some((u) => {
        const andere = offene.get(u.id);
        return u !== t && wertAm(andere ? nurEnde(u, andere) : rolleVon(u), bis) === 'haupt';
      });
    return abgegeben
      ? ohneAustritt(stand.rolle, { seitherGeaendert: true }, stand.alt, undefined, wer)
      : nurEnde(t, ende);
  };

  // What `seitdem` keeps may be superseded by a head chosen later, or may hand over to somebody who has
  // left since: when that does not give exactly one head, only the present lists count
  if (widerspruch && [...tage].some((tag) => haeupter(bleibt, tag).length !== 1))
    mitSeitdem = false;

  let r = r0;
  for (const t of alle) {
    const ende = offene.get(t.id);
    if (!ende) continue;
    let rolle = widerspruch ? bleibt(t, ende) : mitGeplantem(rolleVon(t), ende, alt, nun, wer);
    if (widerspruch && nun !== undefined && offenNach(rolle, nun)) rolle = endenAm(rolle, nun, wer);
    if (!gleich(rolle, rolleVon(t))) r = aendern(r, `mit-${neu()}`, t.id, 'rolle', rolle, wer);
  }
  // The payers: one planned with a dropped head change goes, and so does one planned for after the leaving
  // day who is not in the family then (a successor who has left since)
  const listen = widerspruch ? bleibt : zurueck;
  const dabei = (person: Wert, tag: Tag) =>
    alle.some((t) => {
      const ende = offene.get(t.id);
      return (
        t.bezug.personId === person && wertAm(ende ? listen(t, ende) : rolleVon(t), tag) !== null
      );
    });
  const personen = new Set<Wert>(teilnahmen(r0, m.id).map((t) => t.bezug.personId ?? ''));
  const vorher = r.objekte.get(m.id)?.felder.zahlerPersonId ?? [];
  let zahler = vorher;
  for (const tag of vorher.flatMap((e) => e.gueltigAb ?? []).sort()) {
    const i = zahler.findIndex((e) => e.gueltigAb === tag && personen.has(e.wert));
    const weg = zahler[i];
    const haupt = haeupter(listen, tag)[0]?.bezug.personId;
    if (haupt === undefined || !weg) continue;
    // a merge leaves the payer entry as it is: it means the person kept
    const zahlt = behaltenePerson(r0, weg.wert);
    const verworfen = widerspruch && tage.has(tag) && zahlt !== haupt;
    const fremd = tag > alt && !dabei(zahlt, tag);
    if (!verworfen && !fremd) continue;
    zahler.forEach((e, j) => {
      if (e.gueltigBis === tagPlus(tag, -1))
        zahler = eintragErsetzen(zahler, j, { gueltigBis: weg.gueltigBis ?? null }, wer);
    });
    zahler = zahler.filter((_, j) => j !== i);
  }
  return zahler === vorher ? r : aendern(r, `mit-${neu()}`, m.id, 'zahlerPersonId', zahler, wer);
}

/** Is the membership a family one on that day? */
const istFamilie = (m: Objekt, tag: Tag) => wertAm(m.felder.art, tag) === 'familie';

/**
 * The participations of a family once its leaving day changed from `alt` (none: no leaving before) to
 * `nun` (none: taken back). `vorher` is the stock before the change, `r` the one with the new leaving day.
 * Participations still open after the new day end on it. Those the leaving had ended go with a later day,
 * or open again; not who was removed on their own, split off or moved.
 */
function teilnahmenNachziehen(
  vorher: Bestand,
  r0: Bestand,
  neu: Kennungen,
  m: Objekt,
  alt: Tag | undefined,
  nun: Tag | undefined,
  wer: Wer,
): Bestand {
  let r = r0;
  const offene = new Map<string, Ende>();
  for (const t of teilnahmen(r0, m.id)) {
    const rolle = t.felder.rolle ?? [];
    if (nun !== undefined && offenNach(rolle, nun)) {
      r = aendern(r, `mit-${neu()}`, t.id, 'rolle', endenAm(rolle, nun, wer), wer);
    } else if (alt !== undefined && (nun === undefined || alt < nun)) {
      if (gehtWeiter(r, t, tagPlus(alt, 1))) continue;
      const ende = austrittsEnde(vorher, m, t, alt, wer);
      if (ende) offene.set(t.id, ende);
    }
  }
  return alt === undefined || offene.size === 0
    ? r
    : wiederOeffnen(r, neu, m, offene, alt, nun, wer);
}

/**
 * Records the leaving of a whole membership: sets or changes `kuendigungAm`, `kuendigungsgrund` (when
 * given) and `austritt` as new entries (the log keeps the list before and after). For a family the
 * leaving ends every participation on the leaving day; a change to a later day takes the participations
 * that the leaving ended on the old day along (not who was removed on their own, split off or moved).
 */
export function austrittErfassen(
  b: Bestand,
  neu: Kennungen,
  mitgliedschaftId: string,
  p: Austritt,
  wer: Wer,
): Bestand {
  const m = mitgliedschaft(b, mitgliedschaftId);
  if (!istTag(p.austritt)) throw new BestandFehler('Das Austrittsdatum ist kein echter Tag');
  if (p.kuendigungAm !== undefined && p.kuendigungAm !== '' && !istTag(p.kuendigungAm))
    throw new BestandFehler('Das Kündigungsdatum ist kein echter Tag');
  const eintritt = m.felder.eintritt?.at(-1)?.wert;
  if (typeof eintritt === 'string' && eintritt !== '' && p.austritt < eintritt)
    throw new BestandFehler('Der Austritt liegt vor dem Eintritt');

  const stand = (feld: string, wert: Wert, r: Bestand) => {
    const o = objektVon(r, mitgliedschaftId);
    if (wertAm(o.felder[feld], tagVon(wer)) === wert && o.felder[feld]?.length) return r;
    return aendern(r, `mit-${neu()}`, mitgliedschaftId, feld, neuerStand(o, feld, wert, wer), wer);
  };
  const bisher = wertAm(m.felder.austritt, tagVon(wer));
  const alt = typeof bisher === 'string' && istTag(bisher) ? bisher : undefined;
  let r = b;
  if (p.kuendigungAm !== undefined && p.kuendigungAm !== '')
    r = stand('kuendigungAm', p.kuendigungAm, r);
  if (!leer(p.grund)) r = stand('kuendigungsgrund', (p.grund ?? '').trim(), r);
  r = stand('austritt', p.austritt, r);

  return istFamilie(m, p.austritt) ? teilnahmenNachziehen(b, r, neu, m, alt, p.austritt, wer) : r;
}

/**
 * Makes a recorded leaving open again with a correcting entry (the value becomes empty from today; the
 * old entry stays, ended the day before). For a family the participations that the leaving ended are
 * open again, up to an end that was planned before it. The cancellation date and reason are left as they
 * are.
 */
export function austrittZuruecknehmen(
  b: Bestand,
  neu: Kennungen,
  mitgliedschaftId: string,
  wer: Wer,
): Bestand {
  const m = mitgliedschaft(b, mitgliedschaftId);
  const heute = tagVon(wer);
  const alt = wertAm(m.felder.austritt, heute);
  if (alt === null || alt === '')
    throw new BestandFehler('Für diese Mitgliedschaft ist kein Austritt erfasst');
  const r = aendern(
    b,
    `mit-${neu()}`,
    mitgliedschaftId,
    'austritt',
    neuerWertAb(m.felder.austritt ?? [], null, heute, wer),
    wer,
  );
  return istFamilie(m, String(alt))
    ? teilnahmenNachziehen(b, r, neu, m, String(alt), undefined, wer)
    : r;
}

/**
 * After the field `austritt` of a membership was edited („Ändern / Verlauf“, `vorher` → `b`): when the
 * leaving day in force today changed, a family's participations follow, as when the leaving is recorded,
 * changed or taken back in its box. A day before the entry is refused, as there, and so is a change that
 * only comes into force on a later day.
 */
export function austrittNachziehen(
  vorher: Bestand,
  b: Bestand,
  neu: Kennungen,
  mitgliedschaftId: string,
  wer: Wer,
): Bestand {
  const m = vorher.objekte.get(mitgliedschaftId);
  const jetzt = b.objekte.get(mitgliedschaftId);
  if (m?.art !== 'mitgliedschaft' || !jetzt) return b;
  const heute = tagVon(wer);
  const tagIn = (o: Objekt, am: Tag = heute) => String(wertAm(o.felder.austritt, am) ?? '');
  const [bisher, nun] = [tagIn(m), tagIn(jetzt)];
  // the participations cannot follow a change that only comes into force on a later day
  const spaeter = (jetzt.felder.austritt ?? [])
    .flatMap((e) => [e.gueltigAb, e.gueltigBis && tagPlus(e.gueltigBis, 1)])
    .filter((t): t is Tag => t !== undefined && t > heute);
  if (
    spaeter.some(
      (t) => istFamilie(m, t) && tagIn(jetzt, t) !== nun && tagIn(jetzt, t) !== tagIn(m, t),
    )
  )
    throw new BestandFehler(
      'Bei einer Familie kann sich der Austrittstag nicht erst an einem späteren Tag ändern: Die Teilnehmer gingen dann nicht mit. Ändern Sie ihn ab heute (ohne späteres „gilt ab“ oder „gilt bis“) oder im Kasten „Austritt“.',
    );
  if (bisher === nun || (nun !== '' && !istTag(nun))) return b;
  if (!istFamilie(m, nun || bisher)) return b;
  if (nun !== '' && nun < eintrittAm(jetzt, tagVon(wer)))
    throw new BestandFehler('Der Austritt liegt vor dem Eintritt');
  const alt = istTag(bisher) ? bisher : undefined;
  return teilnahmenNachziehen(vorher, b, neu, m, alt, nun || undefined, wer);
}
