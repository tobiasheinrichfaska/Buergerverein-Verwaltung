// Birthday list (first report): active members whose birthday falls in a period, with the
// age they turn and what to do about it, decided by rules per age group. The rules are data (stored in
// the stock as object `auswertung:geburtstage`, field `regeln`, a JSON text with validity), not code.
import { aendern, objektAnlegen, type Wer } from '../modell/bestand';
import { istTag, wertAm } from '../modell/eintraege';
import { neuerWertAb } from '../modell/bearbeiten';
import type { Bestand, Tag } from '../modell/typen';
import { heute } from '../zeit';
import { einwilligungsPruefer, ZWECK_GEBURTSTAG } from '../datenschutz/einwilligungen';
import { csvZelle } from './csv';
import { mitgliederliste, type Mitgliedszeile } from './mitgliederliste';

export type Aktion = 'glueckwunsch' | 'vereinsheft' | 'ehrung' | 'keine';
export const AKTIONEN: readonly Aktion[] = ['glueckwunsch', 'vereinsheft', 'ehrung', 'keine'];

/**
 * One rule for an age group: applies to ages `ab` … `bis` (open end when `bis` is missing).
 * Inside the group it applies to every age, unless narrowed: `alter` lists the exact ages, `jahrestakt`
 * means every n-th year counted from `ab`. The first rule (in list order) that applies wins; an age
 * no rule covers gets `keine`.
 */
export interface Regel {
  readonly ab: number;
  readonly bis?: number;
  readonly bezeichnung: string;
  readonly aktion: Aktion;
  readonly alter?: readonly number[];
  readonly jahrestakt?: number;
}

/** Proposal (extended): changeable by the club, never wired into code. */
export const STANDARDREGELN: readonly Regel[] = [
  { ab: 90, bezeichnung: 'ab 90: Ehrung jedes Jahr', aktion: 'ehrung', jahrestakt: 1 },
  { ab: 80, bis: 89, bezeichnung: 'ab 80: jedes Jahr im Vereinsheft', aktion: 'vereinsheft' },
  { ab: 70, bis: 79, bezeichnung: '70 und 75', aktion: 'vereinsheft', alter: [70, 75] },
  {
    ab: 18,
    bis: 69,
    bezeichnung: 'runde Geburtstage',
    aktion: 'vereinsheft',
    alter: [18, 30, 40, 50, 60, 65],
  },
  { ab: 0, bis: 17, bezeichnung: 'Kinder und Jugendliche: nie veröffentlichen', aktion: 'keine' },
];

export const OBJEKT_ID = 'auswertung:geburtstage';
export const REGELN_FELD = 'regeln';

export class GeburtstageFehler extends Error {}

const ganz = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0;

/** Checks rules; throws `GeburtstageFehler` naming the first problem (rule numbers count from 1). */
export function regelnPruefen(regeln: readonly Regel[]): void {
  regeln.forEach((r, i) => {
    const wo = `Regel ${i + 1}`;
    if (!ganz(r.ab)) throw new GeburtstageFehler(`${wo}: „ab“ muss eine ganze Zahl ab 0 sein`);
    if (r.bis !== undefined && (!ganz(r.bis) || r.bis < r.ab))
      throw new GeburtstageFehler(
        `${wo}: „bis“ muss eine ganze Zahl und nicht kleiner als „ab“ sein`,
      );
    if (typeof r.bezeichnung !== 'string') throw new GeburtstageFehler(`${wo}: Bezeichnung fehlt`);
    if (!AKTIONEN.includes(r.aktion)) throw new GeburtstageFehler(`${wo}: Aktion unbekannt`);
    if (r.alter !== undefined && !(Array.isArray(r.alter) && r.alter.every(ganz)))
      throw new GeburtstageFehler(`${wo}: „alter“ muss eine Liste ganzer Zahlen sein`);
    if (r.jahrestakt !== undefined && !(ganz(r.jahrestakt) && r.jahrestakt >= 1))
      throw new GeburtstageFehler(`${wo}: „jahrestakt“ muss eine ganze Zahl ab 1 sein`);
  });
}

/** The first rule covering an age, or undefined. */
export function regelFuer(alter: number, regeln: readonly Regel[]): Regel | undefined {
  return regeln.find((r) => {
    if (alter < r.ab || (r.bis !== undefined && alter > r.bis)) return false;
    if (r.alter) return r.alter.includes(alter);
    if (r.jahrestakt) return (alter - r.ab) % r.jahrestakt === 0;
    return true;
  });
}

export interface Geburtstag {
  readonly personId: string;
  readonly nummer: string;
  readonly nachname: string;
  readonly vorname: string;
  /** The day the birthday is celebrated this year (29.2. → 28.2. in a non-leap year). */
  readonly datum: Tag;
  /** Age turned on that day. */
  readonly alter: number;
  readonly aktion: Aktion;
  readonly regel: string;
  /** Set when the rule says `vereinsheft` but there is no valid consent: the action is `keine` then. */
  readonly ohneEinwilligung?: boolean;
}

export interface GeburtstageErgebnis {
  /** Sorted by day, then name. */
  readonly eintraege: readonly Geburtstag[];
  /** Active members on `von` with no (valid) birth date: not in the list, reported. */
  readonly ohneGeburtsdatum: number;
}

const schaltjahr = (j: number) => (j % 4 === 0 && j % 100 !== 0) || j % 400 === 0;
const z = (n: number, l = 2) => String(n).padStart(l, '0');

/**
 * Day of a birthday in a year. Born on 29 February: celebrated on 28 February in a non-leap year
 * (documented choice; the other usual one, 1 March, is not used).
 */
export function geburtstagImJahr(geburt: Tag, jahr: number): Tag {
  const m = Number(geburt.slice(5, 7));
  const t = Number(geburt.slice(8, 10));
  const tag = m === 2 && t === 29 && !schaltjahr(jahr) ? 28 : t;
  return `${z(jahr, 4)}-${z(m)}-${z(tag)}`;
}

/**
 * Active members (on the birthday: entered, not left, not deleted) with a birthday from `von` to
 * `bis` inclusive. Several memberships of one person count once. Rules decide the action; entries with
 * action `keine` stay in the list (see `auswahl`). The club magazine only gets persons who consented to
 * publishing their birthday: on the birthday and, for one that is over, still on `jetzt` (a consent that
 * was withdrawn since must not be used any more).
 */
export function geburtstageImZeitraum(
  b: Bestand,
  von: Tag,
  bis: Tag,
  regeln: readonly Regel[],
  jetzt: Tag = heute(),
): GeburtstageErgebnis {
  if (!istTag(von) || !istTag(bis)) throw new GeburtstageFehler('Zeitraum: kein gültiger Tag');
  if (von > bis) throw new GeburtstageFehler('Zeitraum: „von“ liegt nach „bis“');
  regelnPruefen(regeln);
  const einwilligung = einwilligungsPruefer(b, ZWECK_GEBURTSTAG);
  const zeilenAm = new Map<Tag, Map<string, Mitgliedszeile>>();
  const aktiv = (tag: Tag, id: string): Mitgliedszeile | undefined => {
    let m = zeilenAm.get(tag);
    if (!m) {
      m = new Map();
      for (const x of mitgliederliste(b, tag))
        if (x.aktiv && !m.has(x.personId)) m.set(x.personId, x);
      zeilenAm.set(tag, m);
    }
    return m.get(id);
  };
  const jahre: number[] = [];
  for (let j = Number(von.slice(0, 4)); j <= Number(bis.slice(0, 4)); j++) jahre.push(j);
  const eintraege: Geburtstag[] = [];
  let ohneGeburtsdatum = 0;
  for (const o of b.objekte.values()) {
    if (o.art !== 'person') continue;
    // the birth date as it stands on the first day of the period
    const g = wertAm(o.felder.geburtsdatum, von);
    if (typeof g !== 'string' || !istTag(g)) {
      if (aktiv(von, o.id)) ohneGeburtsdatum++;
      continue;
    }
    const geburtsjahr = Number(g.slice(0, 4));
    for (const j of jahre) {
      if (j < geburtsjahr) continue;
      const tag = geburtstagImJahr(g, j);
      if (tag < von || tag > bis) continue;
      const zeile = aktiv(tag, o.id);
      if (!zeile) continue;
      const alter = j - geburtsjahr;
      const regel = regelFuer(alter, regeln);
      const fehlt =
        regel?.aktion === 'vereinsheft' &&
        !(einwilligung(o.id, tag) && (tag >= jetzt || einwilligung(o.id, jetzt)));
      eintraege.push({
        personId: o.id,
        nummer: zeile.nummer,
        nachname: zeile.nachname,
        vorname: zeile.vorname,
        datum: tag,
        alter,
        aktion: fehlt ? 'keine' : (regel?.aktion ?? 'keine'),
        regel: fehlt
          ? `${regel?.bezeichnung ?? ''} (keine Einwilligung)`
          : (regel?.bezeichnung ?? ''),
        ...(fehlt ? { ohneEinwilligung: true } : {}),
      });
    }
  }
  eintraege.sort(
    (a, c) =>
      a.datum.localeCompare(c.datum) ||
      a.nachname.localeCompare(c.nachname, 'de') ||
      a.vorname.localeCompare(c.vorname, 'de') ||
      a.nummer.localeCompare(c.nummer),
  );
  return { eintraege, ohneGeburtsdatum };
}

/**
 * What the page shows and what it hands out (text, CSV). Without `auchKeine` only entries with an action;
 * persons without consent stay visible, but do not go into the text or the CSV for the club magazine.
 */
export function auswahl(
  eintraege: readonly Geburtstag[],
  auchKeine: boolean,
): { readonly gezeigt: readonly Geburtstag[]; readonly ausgabe: readonly Geburtstag[] } {
  const ausgabe = eintraege.filter((e) => auchKeine || e.aktion !== 'keine');
  const gezeigt = eintraege.filter((e) => auchKeine || e.aktion !== 'keine' || e.ohneEinwilligung);
  return { gezeigt, ausgabe };
}

/** Groups a sorted list by month (`JJJJ-MM`), in order. */
export function nachMonat(
  eintraege: readonly Geburtstag[],
): { readonly monat: string; readonly eintraege: readonly Geburtstag[] }[] {
  const aus: { monat: string; eintraege: Geburtstag[] }[] = [];
  for (const e of eintraege) {
    const monat = e.datum.slice(0, 7);
    const letzte = aus[aus.length - 1];
    if (letzte?.monat === monat) letzte.eintraege.push(e);
    else aus.push({ monat, eintraege: [e] });
  }
  return aus;
}

/** The stored rules on a day; the proposal when none are stored. Throws when stored text is unusable. */
export function regelnLesen(b: Bestand, tag: Tag): readonly Regel[] {
  const w = wertAm(b.objekte.get(OBJEKT_ID)?.felder[REGELN_FELD], tag);
  if (w === null) return STANDARDREGELN;
  let roh: unknown;
  try {
    roh = JSON.parse(String(w));
  } catch {
    throw new GeburtstageFehler('Gespeicherte Regeln sind kein gültiger JSON-Text');
  }
  if (!Array.isArray(roh)) throw new GeburtstageFehler('Gespeicherte Regeln sind keine Liste');
  const regeln = roh as Regel[];
  regelnPruefen(regeln);
  return regeln;
}

/** Stores the rules from a day on (a new entry; the open one ends the day before) via `aendern`. */
export function regelnSpeichern(
  b: Bestand,
  aenderungsId: string,
  regeln: readonly Regel[],
  ab: Tag,
  wer: Wer,
): Bestand {
  regelnPruefen(regeln);
  const mitObjekt = b.objekte.has(OBJEKT_ID) ? b : objektAnlegen(b, OBJEKT_ID, 'auswertung');
  const alt = mitObjekt.objekte.get(OBJEKT_ID)?.felder[REGELN_FELD] ?? [];
  const nachher = neuerWertAb(alt, JSON.stringify(regeln), ab, wer);
  return aendern(mitObjekt, aenderungsId, OBJEKT_ID, REGELN_FELD, nachher, wer);
}

const datumDe = (t: Tag) => `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`;
const AKTION_TEXT: Record<Aktion, string> = {
  glueckwunsch: 'Glückwunsch',
  vereinsheft: 'Vereinsheft',
  ehrung: 'Ehrung',
  keine: 'keine',
};
export const aktionText = (a: Aktion) => AKTION_TEXT[a];

/** Plain text, one line per birthday: `19.11.2026  Name, Vorname (65) – Vereinsheft`. */
export function alsText(eintraege: readonly Geburtstag[]): string {
  return eintraege
    .map(
      (e) =>
        `${datumDe(e.datum)}  ${e.nachname}${e.vorname ? `, ${e.vorname}` : ''} (${e.alter}) – ${aktionText(e.aktion)}${e.ohneEinwilligung ? ' (keine Einwilligung)' : ''}`,
    )
    .join('\n');
}

/** CSV, semicolon-separated, German dates, header line; the caller adds the BOM when saving. */
export function alsCsv(eintraege: readonly Geburtstag[]): string {
  const kopf = ['Datum', 'Nummer', 'Nachname', 'Vorname', 'Alter', 'Aktion', 'Regel'];
  const zeilen = eintraege.map((e) =>
    [
      datumDe(e.datum),
      e.nummer,
      e.nachname,
      e.vorname,
      String(e.alter),
      aktionText(e.aktion),
      e.regel,
    ]
      .map(csvZelle)
      .join(';'),
  );
  return [kopf.map(csvZelle).join(';'), ...zeilen].join('\r\n') + '\r\n';
}
