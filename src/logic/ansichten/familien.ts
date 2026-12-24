// Overview of the family memberships (page „Familien“): head, participants with role and age, fee,
// payer, mandate, and notes that need a look — above all a child who comes of age (then „Abtrennen
// prüfen“: an adult dependant may split off with an own membership, see `modell/familie.ts`).
// Pure logic over the stock.
import { standAm } from '../modell/bestand';
import { istTag, wertAm } from '../modell/eintraege';
import { beendetAm, inCent } from '../modell/beitraege';
import type { Bestand, Objekt, Tag } from '../modell/typen';
import { mitgliedschaftAktivAm, satzAm, zaehlendeZuordnungen } from './beitragsarten';
import { FELD_ZUSAMMENGEFUEHRT } from './dubletten';
import { nimmtTeil } from './mitgliedDetail';
import { geburtstagImJahr } from './geburtstage';

/** Age of full years on a day; `null` without a real birth date. A 29 February counts on 28 February. */
export function alterAm(geburt: string | null | undefined, tag: Tag): number | null {
  if (typeof geburt !== 'string' || !istTag(geburt) || !istTag(tag)) return null;
  // born after the day: no age yet (not −1)
  if (geburt > tag) return null;
  const jahr = Number(tag.slice(0, 4));
  const j = jahr - Number(geburt.slice(0, 4));
  if (j < 0) return null;
  return tag < geburtstagImJahr(geburt, jahr) ? j - 1 : j;
}

/** The 18th birthday as a day (29 February → 28 February in a non-leap year); `null` without a birth date. */
export function volljaehrigAb(geburt: string | null | undefined): Tag | null {
  if (typeof geburt !== 'string' || !istTag(geburt)) return null;
  return geburtstagImJahr(geburt, Number(geburt.slice(0, 4)) + 18);
}

const tagPlus = (t: Tag, tage: number): Tag => {
  const d = new Date(`${t}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
};

export const VORSCHAU_TAGE = 90;
export const VOLLJAEHRIG = 18;

export type HinweisArt =
  | 'ohne-haupt'
  | 'mehrere-haupt'
  | 'nur-eine-person'
  | 'ruhendes-mandat'
  | 'kind-volljaehrig'
  | 'kind-wird-volljaehrig'
  | 'doppelte-mitgliedschaft'
  | 'ohne-rolle';

export const HINWEIS_ARTEN: Readonly<Record<HinweisArt, string>> = {
  'ohne-haupt': 'Ohne Hauptmitglied',
  'mehrere-haupt': 'Mehrere Hauptmitglieder',
  'nur-eine-person': 'Nur eine Person',
  'ruhendes-mandat': 'Eigenes ruhendes Mandat',
  'kind-volljaehrig': 'Kind volljährig',
  'kind-wird-volljaehrig': 'Kind wird volljährig',
  'doppelte-mitgliedschaft': 'In zwei Mitgliedschaften',
  'ohne-rolle': 'Teilnahme ohne Rolle',
};

export interface FamilienHinweis {
  readonly art: HinweisArt;
  /** The memberships concerned (usually one). */
  readonly mitgliedschaftIds: readonly string[];
  readonly nummer: string;
  /** The person concerned, if one; the page opens this member. */
  readonly personId?: string;
  readonly name?: string;
  /** Day that matters (18th birthday). */
  readonly datum?: Tag;
  readonly text: string;
}

export interface FamilienTeilnehmer {
  readonly personId: string;
  readonly name: string;
  /** Role on the day (`''` = none entered). */
  readonly rolle: string;
  readonly geburtsdatum: string;
  /** Full years on the day, `null` = no birth date. */
  readonly alter: number | null;
}

export interface Familie {
  readonly mitgliedschaftId: string;
  readonly nummer: string;
  readonly hauptPersonId?: string;
  readonly hauptName: string;
  readonly teilnehmer: readonly FamilienTeilnehmer[];
  /** Fee types of the family with their yearly rate in euro. */
  readonly beitraege: readonly { readonly bezeichnung: string; readonly betrag: number | null }[];
  /** Yearly sum of the assignments in cent. */
  readonly jahressummeCent: number;
  readonly zahlerPersonId: string;
  readonly zahlerName: string;
  /** A SEPA mandate belongs to the membership. */
  readonly mandat: boolean;
  readonly hinweise: readonly FamilienHinweis[];
}

export interface FamilienOptionen {
  /** How many days ahead a coming of age is reported. Default 90. */
  readonly vorschauTage?: number;
}

const t = (w: unknown) => (w === null || w === undefined ? '' : String(w));
const text = (o: Objekt | undefined, feld: string, tag: Tag) =>
  o ? t(wertAm(o.felder[feld], tag)) : '';

const nameVon = (b: Bestand, id: string, tag: Tag): string => {
  const o = b.objekte.get(id);
  if (!o) return id;
  const n = [text(o, 'vorname', tag), text(o, 'nachname', tag)].filter(Boolean).join(' ');
  return n || o.bezug.spgMitgliedId || id;
};

const datumDe = (d: Tag) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

interface Gruppe {
  readonly m: Objekt;
  readonly teilnehmer: FamilienTeilnehmer[];
}

/** Active memberships with the people taking part on the day (merged persons left out). */
function gruppen(b: Bestand, tag: Tag): Map<string, Gruppe> {
  const r = new Map<string, Gruppe>();
  for (const m of b.objekte.values()) {
    if (m.art === 'mitgliedschaft' && mitgliedschaftAktivAm(b, m.id, tag))
      r.set(m.id, { m, teilnehmer: [] });
  }
  const stand = standAm(b, tag);
  for (const o of b.objekte.values()) {
    if (o.art !== 'teilnahme' || !nimmtTeil(o, tag)) continue;
    const g = r.get(o.bezug.mitgliedschaftId ?? '');
    if (!g) continue;
    const pid = o.bezug.personId ?? '';
    const person = b.objekte.get(pid);
    if (person && t(stand.get(pid)?.werte[FELD_ZUSAMMENGEFUEHRT]) !== '') continue;
    const geburt = text(person, 'geburtsdatum', tag);
    g.teilnehmer.push({
      personId: pid,
      name: nameVon(b, pid, tag),
      rolle: text(o, 'rolle', tag),
      geburtsdatum: geburt,
      alter: alterAm(geburt, tag),
    });
  }
  for (const g of r.values())
    g.teilnehmer.sort(
      (x, y) =>
        (x.rolle === 'haupt' ? 0 : 1) - (y.rolle === 'haupt' ? 0 : 1) ||
        x.name.localeCompare(y.name, 'de') ||
        x.personId.localeCompare(y.personId),
    );
  return r;
}

const nummerVon = (m: Objekt, tag: Tag) => text(m, 'mitgliedsnummer', tag);

function hinweiseAus(
  b: Bestand,
  tag: Tag,
  alle: ReadonlyMap<string, Gruppe>,
  vorschauTage: number,
): FamilienHinweis[] {
  const r: FamilienHinweis[] = [];
  const bis = tagPlus(tag, vorschauTage);
  const ruhend = new Map<string, number>();
  for (const o of b.objekte.values())
    if (o.art === 'mandat' && o.bezug.mitgliedschaftId === undefined && o.bezug.personId)
      ruhend.set(o.bezug.personId, (ruhend.get(o.bezug.personId) ?? 0) + 1);

  // a person in two active memberships at once (individual ones included)
  const inMitgliedschaften = new Map<string, string[]>();
  for (const g of alle.values())
    for (const p of g.teilnehmer) {
      const l = inMitgliedschaften.get(p.personId) ?? [];
      if (!l.includes(g.m.id)) l.push(g.m.id);
      inMitgliedschaften.set(p.personId, l);
    }
  for (const [pid, ids] of inMitgliedschaften) {
    if (ids.length < 2) continue;
    const nummern = ids.map((id) => {
      const m = alle.get(id)?.m;
      return m ? nummerVon(m, tag) : id;
    });
    r.push({
      art: 'doppelte-mitgliedschaft',
      mitgliedschaftIds: ids,
      nummer: nummern[0] ?? '',
      personId: pid,
      name: nameVon(b, pid, tag),
      text: `${nameVon(b, pid, tag)} gehört zugleich zu den Mitgliedschaften ${nummern.join(', ')}.`,
    });
  }

  for (const g of alle.values()) {
    if (text(g.m, 'art', tag) !== 'familie') continue;
    const nummer = nummerVon(g.m, tag);
    const ids = [g.m.id];
    const haupt = g.teilnehmer.filter((p) => p.rolle === 'haupt');
    if (haupt.length === 0)
      r.push({
        art: 'ohne-haupt',
        mitgliedschaftIds: ids,
        nummer,
        text: `Die Familie ${nummer} hat kein Hauptmitglied.`,
      });
    if (haupt.length > 1)
      r.push({
        art: 'mehrere-haupt',
        mitgliedschaftIds: ids,
        nummer,
        text: `Die Familie ${nummer} hat ${haupt.length} Hauptmitglieder: ${haupt.map((p) => p.name).join(', ')}.`,
      });
    if (g.teilnehmer.length === 1)
      r.push({
        art: 'nur-eine-person',
        mitgliedschaftIds: ids,
        nummer,
        ...(g.teilnehmer[0]
          ? { personId: g.teilnehmer[0].personId, name: g.teilnehmer[0].name }
          : {}),
        text: `Die Familie ${nummer} hat nur eine Person – sollte eine Einzelmitgliedschaft sein.`,
      });
    for (const p of g.teilnehmer) {
      const basis = { mitgliedschaftIds: ids, nummer, personId: p.personId, name: p.name };
      if (p.rolle === '')
        r.push({
          ...basis,
          art: 'ohne-rolle',
          text: `${p.name} nimmt an der Familie ${nummer} ohne Rolle teil.`,
        });
      if (p.rolle !== 'haupt' && (ruhend.get(p.personId) ?? 0) > 0)
        r.push({
          ...basis,
          art: 'ruhendes-mandat',
          text: `${p.name} hat ein eigenes SEPA-Mandat, das ruht, solange die Person zur Familie ${nummer} gehört.`,
        });
      if (p.rolle === 'kind') {
        const ab = volljaehrigAb(p.geburtsdatum);
        if (ab !== null && ab <= tag)
          r.push({
            ...basis,
            art: 'kind-volljaehrig',
            datum: ab,
            text: `${p.name} ist seit ${datumDe(ab)} volljährig. Abtrennen prüfen.`,
          });
        else if (ab !== null && ab <= bis)
          r.push({
            ...basis,
            art: 'kind-wird-volljaehrig',
            datum: ab,
            text: `${p.name} wird am ${datumDe(ab)} volljährig. Abtrennen prüfen.`,
          });
      }
    }
  }
  const rang = Object.keys(HINWEIS_ARTEN);
  return r.sort(
    (x, y) =>
      (x.datum ?? '9999').localeCompare(y.datum ?? '9999') ||
      rang.indexOf(x.art) - rang.indexOf(y.art) ||
      x.nummer.localeCompare(y.nummer, 'de', { numeric: true }) ||
      (x.personId ?? '').localeCompare(y.personId ?? ''),
  );
}

/** Notes on the families (and double memberships) on a day, see `HinweisArt`. */
export function familienHinweise(
  b: Bestand,
  tag: Tag,
  opt: FamilienOptionen = {},
): FamilienHinweis[] {
  return hinweiseAus(b, tag, gruppen(b, tag), opt.vorschauTage ?? VORSCHAU_TAGE);
}

/** One row per family membership (`art` = familie on the day, active), sorted by number. */
export function familien(b: Bestand, tag: Tag, opt: FamilienOptionen = {}): Familie[] {
  const alle = gruppen(b, tag);
  const hinweise = hinweiseAus(b, tag, alle, opt.vorschauTage ?? VORSCHAU_TAGE);
  const zuordnungen = zaehlendeZuordnungen(b, tag);
  const mandate = new Set<string>();
  for (const o of b.objekte.values())
    if (o.art === 'mandat' && o.bezug.mitgliedschaftId) mandate.add(o.bezug.mitgliedschaftId);
  const r: Familie[] = [];
  for (const g of alle.values()) {
    if (text(g.m, 'art', tag) !== 'familie') continue;
    const beitraege = zuordnungen
      .filter((z) => z.bezug.mitgliedschaftId === g.m.id)
      .map((z) => b.objekte.get(z.bezug.beitragsartId ?? ''))
      // an ended fee type is not charged any more
      .filter((art) => !art || !beendetAm(art, tag))
      .map((art) => ({
        bezeichnung: text(art, 'bezeichnung', tag) || art?.bezug.code || '',
        betrag: art ? satzAm(art, tag) : null,
      }));
    const haupt = g.teilnehmer.find((p) => p.rolle === 'haupt');
    const zahler = text(g.m, 'zahlerPersonId', tag);
    r.push({
      mitgliedschaftId: g.m.id,
      nummer: nummerVon(g.m, tag),
      ...(haupt ? { hauptPersonId: haupt.personId } : {}),
      hauptName: haupt?.name ?? '',
      teilnehmer: g.teilnehmer,
      beitraege,
      jahressummeCent: beitraege.reduce(
        (s, x) => s + (x.betrag === null ? 0 : inCent(x.betrag)),
        0,
      ),
      zahlerPersonId: zahler,
      zahlerName: zahler ? nameVon(b, zahler, tag) : '',
      mandat: mandate.has(g.m.id),
      hinweise: hinweise.filter((h) => h.mitgliedschaftIds.includes(g.m.id)),
    });
  }
  return r.sort(
    (x, y) =>
      x.nummer.localeCompare(y.nummer, 'de', { numeric: true }) ||
      x.mitgliedschaftId.localeCompare(y.mitgliedschaftId),
  );
}
