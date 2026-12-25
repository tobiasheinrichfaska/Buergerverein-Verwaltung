// Creating a member and recording a leaving: a new person with address, contacts and an
// individual membership (number = next free one), and the leaving of a whole membership with its
// participations. Everything runs through `aendern`, so every step is in the log with the field before
// and after; nothing is ever removed — a withdrawn leaving is a correcting entry.
import { endenAm, eintragErsetzen, neuerWertAb } from './bearbeiten';
import { aendern, BestandFehler, objektAnlegen, type Wer } from './bestand';
import { eintragAm, gleich, istTag, wertAm } from './eintraege';
import type { Kennungen } from './familie';
import { namePerson } from './person';
import { tagPlus } from './tage';
import { KENNUNG_FELD, VEREIN_OBJEKT } from './verein';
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

const tagVon = (wer: Pick<Wer, 'am'>): Tag => wer.am.slice(0, 10);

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

/** Is some entry still open after that day? */
const offenNach = (rolle: Feld, tag: Tag) =>
  rolle.some((e) => e.gueltigBis === undefined || e.gueltigBis > tag);

/** The role list with nothing after that day. */
const hoechstensBis = (rolle: Feld, tag: Tag, wer: Wer) =>
  offenNach(rolle, tag) ? endenAm(rolle, tag, wer) : rolle;

/** The days on which the value of the fields may change, oldest first ('' = from the beginning). */
const wechseltage = (...felder: Feld[]): Tag[] =>
  [
    ...new Set([
      '',
      ...felder
        .flat()
        .flatMap((e) => [e.gueltigAb ?? '', e.gueltigBis ? tagPlus(e.gueltigBis, 1) : '']),
    ]),
  ].sort();

/** The first day on which two fields have different values (an emptied one counts as none). */
const unterschiedAb = (a: Feld, b: Feld) =>
  wechseltage(a, b).find((t) => (wertAm(a, t) || null) !== (wertAm(b, t) || null));

/** The first change planned for after that day; an end on the day itself is none. */
const vorgemerktNach = (feld: Feld, tag: Tag) =>
  wechseltage(feld).find((t) => {
    if (t <= tag) return false;
    const [davor, dann] = [wertAm(feld, tagPlus(t, -1)), wertAm(feld, t)];
    return davor !== dann && !(dann === null && t === tagPlus(tag, 1));
  });

/**
 * The changes made in the app, oldest first. When a club moves to its server, its older lines are handed
 * over grouped by object, after the stock itself: they are put back in the order of their time, a leaving
 * before the roles it ended. The lines that wrote the stock then are no changes, also without any history.
 */
function aenderungenDerApp(b: Bestand): Aenderung[] {
  const istUebergeben = (a: Aenderung) =>
    a.vorgang !== undefined && !a.id.startsWith(`${a.vorgang}:`);
  const rang = (a: Aenderung) => (a.feld === 'austritt' ? 0 : 1);
  const uebergeben = b.protokoll
    .filter(istUebergeben)
    .sort((x, y) => x.erfasstAm.localeCompare(y.erfasstAm) || rang(x) - rang(y));
  // the founding writes every field from nothing, at the time and device of the club's id
  const id = b.protokoll.find((a) => a.objektId === VEREIN_OBJEKT && a.feld === KENNUNG_FELD);
  const istGruendung = (a: Aenderung) =>
    a.vorher.length === 0 && a.erfasstAm === id?.erfasstAm && a.geraet === id.geraet;
  const danach = b.protokoll.map((a) => istUebergeben(a) || istGruendung(a)).lastIndexOf(true) + 1;
  return [...uebergeben, ...b.protokoll.slice(danach)].filter(
    (a) => a.status === 'angewendet' && a.quelle === 'app',
  );
}

const tagDeutsch = (t: Tag) => t.split('-').reverse().join('.');

/**
 * The role lists as they were before the leaving of a family (in force: `alt`) was recorded, for the
 * participations it ended. Refused when they are not all there is to restore (the owner's rule): somebody
 * or something (role, end, payer) changed since, or was planned already for after the leaving day. Moving
 * the leaving is no change, nor is a change that was undone again: the values of every day count. A leaving
 * that came with the data (no line of the app sets it) ended whatever ends on its day.
 */
function standVorAustritt(
  b: Bestand,
  m: Objekt,
  alt: Tag,
  nun: Tag | undefined,
  wer: Wer,
): Map<string, Feld> {
  const zeilen = aenderungenDerApp(b);
  const istAustritt = (a: Aenderung) => a.objektId === m.id && a.feld === 'austritt';
  const amTag = (feld: Feld, a: Aenderung) =>
    String(wertAm(feld, tagVon({ am: a.erfasstAm })) ?? '');
  const erfassung = zeilen
    .map((a) => istAustritt(a) && amTag(a.vorher, a) === '')
    .lastIndexOf(true);
  const seitdem = zeilen.slice(erfassung + 1);
  const erfasst = zeilen[erfassung];
  const verschoben = seitdem.find(istAustritt);
  const zuerst = erfasst
    ? amTag(erfasst.nachher, erfasst)
    : verschoben
      ? amTag(verschoben.vorher, verschoben)
      : alt;
  // the first change of a field since: it has the list from before
  const erste = (id: string, feld: string) =>
    seitdem.find((a) => a.objektId === id && a.feld === feld);
  // the day to name is the one of the last change: the first line is often the leaving's own
  const mitAustritt = new Set(zeilen.filter(istAustritt).map((a) => a.erfasstAm));
  const geaendertAm = (a: Aenderung) =>
    seitdem
      .filter((x) => x.objektId === a.objektId && x.feld === a.feld)
      .filter((x) => !mitAustritt.has(x.erfasstAm))
      .at(-1)?.erfasstAm ?? a.erfasstAm;

  const seither: string[] = [];
  const vorgemerkt: string[] = [];
  let umkehrbar = true;
  const pruefen = (
    was: string,
    davor: Feld,
    soll: Feld,
    ist: Feld,
    a: Aenderung | undefined,
    zurueck: (tag: Tag) => boolean,
  ) => {
    const geplant = vorgemerktNach(davor, zuerst);
    if (geplant !== undefined)
      vorgemerkt.push(
        wertAm(davor, geplant) === null
          ? `${was} (letzter Tag ${tagDeutsch(tagPlus(geplant, -1))})`
          : `${was} (ab ${tagDeutsch(geplant)})`,
      );
    const ab = a && unterschiedAb(soll, ist);
    if (!a || ab === undefined) return;
    const gilt = ab === '' ? '' : `, gilt ab ${tagDeutsch(ab)}`;
    seither.push(`${was} (eingetragen am ${tagDeutsch(tagVon({ am: geaendertAm(a) }))}${gilt})`);
    umkehrbar &&= zurueck(ab);
  };

  const stand = new Map<string, Feld>();
  for (const t of teilnahmen(b, m.id)) {
    const ist = t.felder.rolle ?? [];
    const a = erste(t.id, 'rolle');
    let davor = a?.vorher ?? ist;
    if (!erfasst && davor.length > 0 && !offenNach(davor, zuerst))
      davor.forEach((e, i) => {
        if (e.gueltigBis === zuerst && e.wert !== null)
          davor = eintragErsetzen(davor, i, { gueltigBis: null }, wer);
      });
    const soll = hoechstensBis(davor, alt, wer);
    const person = t.bezug.personId ?? '';
    const name = namePerson(b, person, alt);
    // „Hauptmitglied wechseln …“ gives the former head the role partner: only then the way back is exact;
    // the page offers it only while the family runs
    const getauscht = (tag: Tag) =>
      tagVon(wer) <= alt &&
      [soll, ist].every((l) => ['haupt', 'partner'].includes(String(wertAm(l, tag))));
    const was =
      davor.length > 0
        ? 'Teilnahme von'
        : t.bezug.kopiertVon
          ? 'zusammengeführte Person'
          : 'Aufnahme von';
    pruefen(`${was} ${name}`, davor, soll, ist, a, (ab) => getauscht(ab) && getauscht(alt));
    if (!offenNach(davor, alt)) continue;
    stand.set(t.id, davor);
    // who joined another membership since would be in both
    if (nun !== undefined && nun < alt) continue;
    for (const o of b.objekte.values()) {
      if (o.art !== 'teilnahme' || o.bezug.personId !== person) continue;
      if (o.bezug.mitgliedschaftId === m.id || erste(o.id, 'rolle')?.vorher.length !== 0) continue;
      const rolle = o.felder.rolle ?? [];
      const ab = offenNach(rolle, alt) ? unterschiedAb([], rolle) : undefined;
      if (ab === undefined) continue;
      seither.push(`${name} in einer anderen Mitgliedschaft (ab ${tagDeutsch(ab)})`);
      umkehrbar = false;
    }
  }
  const zahler = m.felder.zahlerPersonId ?? [];
  const a = erste(m.id, 'zahlerPersonId');
  const davor = a?.vorher ?? zahler;
  pruefen('Zahler', davor, davor, zahler, a, () => true);
  if (seither.length + vorgemerkt.length === 0) return stand;

  const spaeter = nun === undefined || nun > alt;
  throw new BestandFehler(
    [
      `Der Austritt dieser Familie zum ${tagDeutsch(alt)} lässt sich nicht ${nun === undefined ? 'zurücknehmen' : 'verschieben'}: Es ist nicht eindeutig, was danach gelten soll.`,
      seither.length > 0 ? `Seit dem Erfassen geändert: ${seither.join('; ')}.` : '',
      vorgemerkt.length > 0
        ? `Beim Erfassen schon für später vorgemerkt: ${vorgemerkt.join('; ')}.`
        : '',
      umkehrbar && vorgemerkt.length === 0
        ? 'Ändern Sie das zum selben Tag zurück („Hauptmitglied wechseln …“, beim Zahler „Ändern / Verlauf“) und versuchen Sie es noch einmal.'
        : spaeter
          ? `Lassen Sie den Austritt stehen und führen Sie die Familie ab dem ${tagDeutsch(tagPlus(alt, 1))} als neue Mitgliedschaft weiter; die Schritte stehen in der Hilfe „Austritt erfassen, ändern oder zurücknehmen“.`
          : 'Der erfasste Austrittstag bleibt.',
    ]
      .filter((satz) => satz !== '')
      .join(' '),
  );
}

/** Is the membership a family one on that day? */
const istFamilie = (m: Objekt, tag: Tag) => wertAm(m.felder.art, tag) === 'familie';

/**
 * The participations of a family once its leaving day changed from `alt` (none: no leaving before) to
 * `nun` (none: taken back). `vorher` is the stock before the change, `r0` the one with the new leaving
 * day. What the leaving had ended is as before it again, and ends on the new day; see `standVorAustritt`
 * for when that is refused. Saving the same day again (to add the cancellation date, say) leaves them
 * alone: cutting them then would hide what was changed since.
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
  if (alt !== undefined && alt === nun) return r0;
  const davor =
    alt !== undefined && istFamilie(m, alt)
      ? standVorAustritt(vorher, m, alt, nun, wer)
      : new Map<string, Feld>();
  let r = r0;
  for (const t of teilnahmen(r0, m.id)) {
    const jetzt = t.felder.rolle ?? [];
    const offen = davor.get(t.id) ?? jetzt;
    const rolle = nun !== undefined && istFamilie(m, nun) ? hoechstensBis(offen, nun, wer) : offen;
    if (!gleich(rolle, jetzt)) r = aendern(r, `mit-${neu()}`, t.id, 'rolle', rolle, wer);
  }
  return r;
}

/**
 * Records the leaving of a whole membership: sets or changes `kuendigungAm`, `kuendigungsgrund` (when
 * given) and `austritt` as new entries (the log keeps the list before and after). For a family the
 * leaving ends every participation on the leaving day; a changed day takes them along, or is refused when
 * that is not unambiguous (`standVorAustritt`).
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

  return teilnahmenNachziehen(b, r, neu, m, alt, p.austritt, wer);
}

/**
 * Makes a recorded leaving open again with a correcting entry (the value becomes empty from today; the
 * old entry stays, ended the day before). For a family the participations are as before the leaving again,
 * or it is refused when that is not unambiguous (`standVorAustritt`). The cancellation date and reason are
 * left as they are.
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
  return istTag(String(alt)) ? teilnahmenNachziehen(b, r, neu, m, String(alt), undefined, wer) : r;
}

/**
 * After the field `austritt` of a membership was edited („Ändern / Verlauf“, `vorher` → `b`): when the
 * leaving day in force today changed, a family's participations follow, or it is refused, as when the
 * leaving is recorded, changed or taken back in its box. A day before the entry is refused, as there, and
 * so is a change that only comes into force on a later day.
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
  if (!istFamilie(m, nun || bisher) && !istFamilie(m, bisher)) return b;
  if (nun !== '' && nun < eintrittAm(jetzt, tagVon(wer)))
    throw new BestandFehler('Der Austritt liegt vor dem Eintritt');
  const alt = istTag(bisher) ? bisher : undefined;
  return teilnahmenNachziehen(vorher, b, neu, m, alt, nun || undefined, wer);
}
