// Duplicate search (page „Dubletten“): pairs of persons that look like the same human, with a score and
// the reasons. Pure logic over the stock; nothing is changed here.
import { wertAm } from '../modell/eintraege';
import type { Bestand, Objekt, Tag, Wert } from '../modell/typen';

/** Field on a person that marks it as merged into another one (value = the kept person's id). */
export const FELD_ZUSAMMENGEFUEHRT = 'zusammengefuehrtMit';
/** Field on a person: every entry's value is the id of a person that was judged „not a duplicate“. */
export const FELD_KEINE_DUBLETTE = 'keineDublette';

export type Grund =
  | 'geburtsdatum-abweichend'
  | 'name'
  | 'name-aehnlich'
  | 'geburtsdatum'
  | 'iban'
  | 'email'
  | 'anschrift';

export interface Treffer {
  readonly art: Grund;
  readonly text: string;
  readonly punkte: number;
}

export interface Fund {
  /** The two person ids, `a` < `b`. */
  readonly a: string;
  readonly b: string;
  readonly punkte: number;
  readonly gruende: readonly Treffer[];
}

export interface DublettenOptionen {
  /** Smallest score that is reported. */
  readonly mindestPunkte?: number;
  /** Persons sharing a membership on the day (a family) are never paired. Default: true. */
  readonly familienAusnehmen?: boolean;
  /** Deleted and merged persons are left out. Default: true. */
  readonly geloeschteAusnehmen?: boolean;
}

/** Points per reason (a name match alone reaches the default minimum, a birthday alone does not). */
export const PUNKTE: Readonly<Record<Grund, number>> = {
  name: 50,
  'name-aehnlich': 35,
  geburtsdatum: 30,
  iban: 40,
  email: 30,
  anschrift: 15,
  /** Both birthdays known and different: father and son, namesakes. */
  'geburtsdatum-abweichend': -25,
};
export const MINDESTPUNKTE = 50;

/** Lower case, German umlauts spelled out, accents and everything but letters and digits removed. */
export function normalisieren(s: string): string {
  return s
    .toLocaleLowerCase('de')
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** Levenshtein distance, giving up above `grenze` (returns `grenze + 1`). */
export function levenshtein(a: string, b: string, grenze = 2): number {
  if (Math.abs(a.length - b.length) > grenze) return grenze + 1;
  let vor = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const jetzt = [i];
    let kleinste = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(
        (vor[j] ?? 0) + 1,
        (jetzt[j - 1] ?? 0) + 1,
        (vor[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      jetzt.push(v);
      if (v < kleinste) kleinste = v;
    }
    if (kleinste > grenze) return grenze + 1;
    vor = jetzt;
  }
  return vor[b.length] ?? grenze + 1;
}

const text = (w: Wert | undefined) => (w === null || w === undefined ? '' : String(w));

interface Merkmale {
  readonly id: string;
  readonly nachname: string;
  readonly vorname: string;
  readonly name: string;
  readonly geburtsdatum: string;
  readonly ibans: Set<string>;
  readonly emails: Set<string>;
  readonly anschriften: Set<string>;
  readonly mitgliedschaften: Set<string>;
  readonly keine: Set<string>;
}

const iban = (s: string) => s.replace(/\s+/g, '').toUpperCase();

/** Keys within edit distance 1 share at least one: the string itself or itself minus one character. */
function naehe(s: string): string[] {
  const r = new Set([s]);
  for (let i = 0; i < s.length; i++) r.add(s.slice(0, i) + s.slice(i + 1));
  return [...r];
}

/**
 * Pairs of persons that look alike on a day, best first (then by ids: the order is deterministic).
 * Reasons: same last and first name (umlauts, case, spaces and hyphens ignored), names one typo apart,
 * same birthday, same IBAN, same e-mail, same address (street, house number, zip, place).
 */
export function dublettenFinden(b: Bestand, tag: Tag, opt: DublettenOptionen = {}): Fund[] {
  const mindest = opt.mindestPunkte ?? MINDESTPUNKTE;
  const familien = opt.familienAusnehmen ?? true;
  const geloescht = opt.geloeschteAusnehmen ?? true;

  // memberships deleted on the day (as the member list reads them: a value, not empty)
  const geloeschteMitgliedschaften = new Set<string>();
  // persons' memberships (through their participations, whatever the role)
  const mitgliedschaftenVon = new Map<string, Set<string>>();
  for (const o of b.objekte.values()) {
    if (o.art === 'mitgliedschaft' && text(wertAm(o.felder.geloescht, tag)) !== '')
      geloeschteMitgliedschaften.add(o.id);
    if (o.art === 'teilnahme' && o.bezug.mitgliedschaftId) {
      const pid = o.bezug.personId ?? '';
      const l = mitgliedschaftenVon.get(pid) ?? new Set<string>();
      l.add(o.bezug.mitgliedschaftId);
      mitgliedschaftenVon.set(pid, l);
    }
  }
  // a person whose every membership is deleted on the day is left out like a deleted person
  const nurGeloeschteMitgliedschaften = (id: string): boolean => {
    const l = mitgliedschaftenVon.get(id);
    return l !== undefined && [...l].every((m) => geloeschteMitgliedschaften.has(m));
  };

  const personen = new Map<string, Merkmale>();
  for (const o of b.objekte.values()) {
    if (o.art !== 'person') continue;
    if (
      geloescht &&
      (wertAm(o.felder.geloescht, tag) !== null ||
        merged(o, tag) ||
        nurGeloeschteMitgliedschaften(o.id))
    )
      continue;
    const nachname = normalisieren(text(wertAm(o.felder.nachname, tag)));
    const vorname = normalisieren(text(wertAm(o.felder.vorname, tag)));
    personen.set(o.id, {
      id: o.id,
      nachname,
      vorname,
      name: nachname || vorname ? `${nachname}|${vorname}` : '',
      geburtsdatum: text(wertAm(o.felder.geburtsdatum, tag)),
      ibans: new Set(),
      emails: new Set(),
      anschriften: new Set(),
      mitgliedschaften: new Set(),
      keine: new Set((o.felder[FELD_KEINE_DUBLETTE] ?? []).map((e) => text(e.wert))),
    });
  }
  for (const o of b.objekte.values()) {
    const p = personen.get(o.bezug.personId ?? '');
    if (!p) continue;
    if (o.art === 'bankverbindung') {
      const i = iban(text(wertAm(o.felder.iban, tag)));
      if (i) p.ibans.add(i);
    } else if (o.art === 'kontakt' && o.bezug.art === 'email') {
      const e = normalisieren(text(wertAm(o.felder.wert, tag)));
      if (e) p.emails.add(e);
    } else if (o.art === 'anschrift') {
      const s = normalisieren(text(wertAm(o.felder.strasse, tag)));
      const plz = normalisieren(text(wertAm(o.felder.plz, tag)));
      // a street and a zip are the least that makes an address comparable
      if (s && plz) {
        const hn = normalisieren(text(wertAm(o.felder.hausnummer, tag)));
        const ort = normalisieren(text(wertAm(o.felder.ort, tag)));
        p.anschriften.add(`${s}|${hn}|${plz}|${ort}`);
      }
    } else if (o.art === 'teilnahme' && wertAm(o.felder.rolle, tag) !== null) {
      p.mitgliedschaften.add(o.bezug.mitgliedschaftId ?? '');
    }
  }

  // candidate pairs through indexes (no all-against-all comparison)
  const index = new Map<string, string[]>();
  const merke = (schluessel: string, id: string) => {
    const l = index.get(schluessel);
    if (l) l.push(id);
    else index.set(schluessel, [id]);
  };
  for (const p of personen.values()) {
    if (p.name) for (const k of naehe(p.name)) merke(`n:${k}`, p.id);
    if (p.geburtsdatum) merke(`g:${p.geburtsdatum}`, p.id);
    for (const i of p.ibans) merke(`i:${i}`, p.id);
    for (const e of p.emails) merke(`e:${e}`, p.id);
    for (const a of p.anschriften) merke(`a:${a}`, p.id);
  }
  const kandidaten = new Set<string>();
  // a birthday or address shared by very many persons (a placeholder) cannot reach the minimum alone
  // (30 + 15 points) and would only make the candidate set quadratic: such keys are skipped
  const KEY_OBERGRENZE = 150;
  for (const [schluessel, ids] of index) {
    if (mindest > 45 && ids.length > KEY_OBERGRENZE && /^[ga]:/.test(schluessel)) continue;
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const x = ids[i] as string;
        const y = ids[j] as string;
        if (x !== y) kandidaten.add(x < y ? `${x}\u0000${y}` : `${y}\u0000${x}`);
      }
    }
  }

  const funde: Fund[] = [];
  for (const k of kandidaten) {
    const [ia, ib] = k.split('\u0000') as [string, string];
    const a = personen.get(ia) as Merkmale;
    const c = personen.get(ib) as Merkmale;
    if (a.keine.has(c.id) || c.keine.has(a.id)) continue;
    if (familien && [...a.mitgliedschaften].some((m) => c.mitgliedschaften.has(m))) continue;
    const gruende: Treffer[] = [];
    if (a.name && c.name) {
      if (a.name === c.name) {
        gruende.push({ art: 'name', text: 'gleicher Name', punkte: PUNKTE.name });
      } else if (levenshtein(a.name, c.name, 1) <= 1) {
        gruende.push({
          art: 'name-aehnlich',
          text: 'Name unterscheidet sich um einen Buchstaben',
          punkte: PUNKTE['name-aehnlich'],
        });
      }
    }
    if (a.geburtsdatum && a.geburtsdatum === c.geburtsdatum)
      gruende.push({
        art: 'geburtsdatum',
        text: 'gleiches Geburtsdatum',
        punkte: PUNKTE.geburtsdatum,
      });
    if (a.geburtsdatum && c.geburtsdatum && a.geburtsdatum !== c.geburtsdatum)
      gruende.push({
        art: 'geburtsdatum-abweichend',
        text: 'Geburtsdatum weicht ab',
        punkte: PUNKTE['geburtsdatum-abweichend'],
      });
    if ([...a.ibans].some((i) => c.ibans.has(i)))
      gruende.push({ art: 'iban', text: 'gleiche IBAN', punkte: PUNKTE.iban });
    if ([...a.emails].some((e) => c.emails.has(e)))
      gruende.push({ art: 'email', text: 'gleiche E-Mail', punkte: PUNKTE.email });
    if ([...a.anschriften].some((s) => c.anschriften.has(s)))
      gruende.push({ art: 'anschrift', text: 'gleiche Anschrift', punkte: PUNKTE.anschrift });
    const punkte = gruende.reduce((s, g) => s + g.punkte, 0);
    if (punkte < mindest) continue;
    funde.push({ a: a.id < c.id ? a.id : c.id, b: a.id < c.id ? c.id : a.id, punkte, gruende });
  }
  return funde.sort(
    (x, y) => y.punkte - x.punkte || x.a.localeCompare(y.a) || x.b.localeCompare(y.b),
  );
}

/** Is the person merged into another one on the day? */
export function merged(o: Objekt, tag: Tag): boolean {
  return text(wertAm(o.felder[FELD_ZUSAMMENGEFUEHRT], tag)) !== '';
}
