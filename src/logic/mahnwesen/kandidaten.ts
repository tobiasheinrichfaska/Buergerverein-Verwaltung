// Who is due for a reminder (no bookkeeping — only recognising what is due). Per membership:
// debits (`soll`, `gebuehr`, `vortrag`) are open items due on their booking day; payments (`zahlung`,
// `zahlungGebuehr`, and credit notes = negative debits) are assigned to the OLDEST items first. The oldest
// item still open gives the age and so the level. Dunning already done (objects `mahnung`) is never done twice.
import { SOLL, stornoPaare, ZAHLUNG } from '../ansichten/mitgliedDetail';
import { csvZahl, csvZeilen, csvZelle } from '../ansichten/csv';
import { vereinObjekt } from '../ansichten/vereinsdaten';
import { wertAm } from '../modell/eintraege';
import { tagPlus, tageZwischen } from '../modell/tage';
import type { Bestand, Objekt, Tag } from '../modell/typen';
import { einziehbarAm } from '../lastschrift/einzug';
import { mahnkonfiguration, type Mahnkonfiguration, type Mahnstufe } from './konfiguration';

export interface OffenerPosten {
  readonly buchungId: string;
  /** Due day (booking day of the debit); '' when the booking has no date. */
  readonly faellig: Tag;
  readonly text: string;
  /** Still open of this item after the payments assigned oldest first (cent, > 0). */
  readonly offenCent: number;
}

export type HinweisGrund = 'ausgetreten' | 'lastschrift' | 'frist-laeuft' | 'faelligkeit-unbekannt';

export interface Mahnkandidat {
  readonly mitgliedschaftId: string;
  readonly mitgliedsnummer: string;
  /** Contact person: payer, else head of the family, else the first participant. */
  readonly personId: string;
  readonly name: string;
  readonly saldoCent: number;
  readonly aeltesteFaelligkeit: Tag;
  readonly alterTage: number;
  /** The level that is due (1 = first), 0 when only a note applies. */
  readonly stufe: number;
  readonly stufenBezeichnung: string;
  readonly gebuehrCent: number;
  readonly fristTage: number;
  /** `tag` plus the level's days. */
  readonly frist: Tag;
  /** `mahnen` = can be booked; `hinweis` = a note instead of dunning. */
  readonly art: 'mahnen' | 'hinweis';
  readonly grund?: HinweisGrund;
  readonly hinweis?: string;
  readonly posten: readonly OffenerPosten[];
}

// the day arithmetic lives in the model; re-exported for the existing callers
export { tagPlus, tageZwischen };

const zahl = (w: unknown): number => (typeof w === 'number' && Number.isFinite(w) ? w : 0);
const text = (o: Objekt | undefined, feld: string, tag: Tag): string => {
  const w = o ? wertAm(o.felder[feld], tag) : null;
  return w === null ? '' : String(w);
};

/** The open items of a membership on a day, oldest first, after assigning payments oldest first. */
export function offenePosten(b: Bestand, mitgliedschaftId: string, tag: Tag): OffenerPosten[] {
  const soll: { id: string; faellig: Tag; text: string; cent: number }[] = [];
  let guthaben = 0;
  const buchungen = [...b.objekte.values()].filter(
    (o) => o.art === 'kontobuchung' && o.bezug.mitgliedschaftId === mitgliedschaftId,
  );
  // a reversed payment and its reversal drop out together: the claim keeps its due day
  const weg = stornoPaare(buchungen, tag);
  for (const o of buchungen) {
    if (weg.has(o.id)) continue;
    const datum = text(o, 'datum', tag);
    if (datum !== '' && datum > tag) continue;
    const art = text(o, 'art', tag);
    const cent = zahl(wertAm(o.felder.betragCent, tag));
    if (ZAHLUNG.has(art)) guthaben += cent;
    else if (SOLL.has(art)) {
      if (cent < 0) guthaben += -cent;
      else if (cent > 0) soll.push({ id: o.id, faellig: datum, text: text(o, 'text', tag), cent });
    }
  }
  // oldest first; an item without a day first (its age is unknown), then by day and id
  soll.sort((x, y) => x.faellig.localeCompare(y.faellig) || x.id.localeCompare(y.id));
  const offen: OffenerPosten[] = [];
  for (const s of soll) {
    const abgedeckt = Math.min(guthaben, s.cent);
    guthaben -= abgedeckt;
    if (s.cent - abgedeckt > 0)
      offen.push({
        buchungId: s.id,
        faellig: s.faellig,
        text: s.text,
        offenCent: s.cent - abgedeckt,
      });
  }
  return offen;
}

export interface Mahnung {
  readonly id: string;
  readonly mitgliedschaftId: string;
  readonly laufId: string;
  readonly stufe: number;
  readonly datum: Tag;
  readonly betragCent: number;
  readonly gebuehrCent: number;
  readonly frist: Tag;
  /** Oldest due day of the open items when it was booked. */
  readonly aeltesteFaelligkeit: Tag;
  /** Not undone (`gebucht` is open). */
  readonly aktiv: boolean;
}

function mahnungVon(o: Objekt, tag: Tag = '9999-12-31'): Mahnung {
  const gebucht = o.felder.gebucht ?? [];
  const f = (feld: string) => o.felder[feld]?.at(-1)?.wert ?? null;
  return {
    id: o.id,
    mitgliedschaftId: o.bezug.mitgliedschaftId ?? '',
    laufId: o.bezug.laufId ?? '',
    stufe: zahl(f('stufe')),
    datum: String(f('datum') ?? ''),
    betragCent: zahl(f('betragCent')),
    gebuehrCent: zahl(f('gebuehrCent')),
    frist: String(f('frist') ?? ''),
    aeltesteFaelligkeit: String(f('aeltesteFaelligkeit') ?? ''),
    // as of the day: an undone dunning (`gueltigBis` = the day before the undo) still counted before
    aktiv: gebucht.some((e) => e.wert === true && (e.gueltigBis == null || e.gueltigBis >= tag)),
  };
}

/** Every dunning on record (also undone ones), by day then level. */
export function mahnungen(b: Bestand, tag: Tag = '9999-12-31'): Mahnung[] {
  return [...b.objekte.values()]
    .filter((o) => o.art === 'mahnung')
    .map((o) => mahnungVon(o, tag))
    .sort(
      (x, y) => x.datum.localeCompare(y.datum) || x.stufe - y.stufe || x.id.localeCompare(y.id),
    );
}

function ansprechperson(b: Bestand, m: Objekt, tag: Tag): string {
  const zahler = text(m, 'zahlerPersonId', tag);
  if (zahler !== '' && b.objekte.has(zahler)) return zahler;
  const teile = [...b.objekte.values()].filter(
    (o) => o.art === 'teilnahme' && o.bezug.mitgliedschaftId === m.id,
  );
  const haupt = teile.find((t) => wertAm(t.felder.rolle, tag) === 'haupt');
  return (haupt ?? teile[0])?.bezug.personId ?? '';
}

export function personName(b: Bestand, personId: string, tag: Tag): string {
  const p = b.objekte.get(personId);
  const n = [text(p, 'vorname', tag), text(p, 'nachname', tag)].filter(Boolean).join(' ');
  return n || p?.bezug.spgMitgliedId || personId;
}

const stufeFuer = (k: Mahnkonfiguration, alter: number): Mahnstufe | undefined =>
  [...k.stufen].reverse().find((s) => alter >= s.nachTagen);

/** Deleted memberships (or deleted persons of a membership) are not dunned (as in the member list). */
function istGeloescht(b: Bestand, m: Objekt, tag: Tag): boolean {
  const leer = (w: unknown) => w === null || w === undefined || w === '' || w === false;
  if (!leer(wertAm(m.felder.geloescht, tag))) return true;
  for (const t of b.objekte.values()) {
    if (t.art !== 'teilnahme' || t.bezug.mitgliedschaftId !== m.id) continue;
    const p = b.objekte.get(t.bezug.personId ?? '');
    if (p && !leer(wertAm(p.felder.geloescht, tag))) return true;
  }
  return false;
}

/**
 * The memberships to remind on a day. Left out: balance not above the minimum, nothing due yet, and
 * levels already done (an active dunning of this or a higher level since the oldest open item fell due).
 * Notes instead of dunning: left members, members the direct debit can collect (`einziehbarAm`), a deadline
 * still running, an item without a day.
 */
export function mahnkandidaten(b: Bestand, tag: Tag, konfig?: Mahnkonfiguration): Mahnkandidat[] {
  const k = konfig ?? mahnkonfiguration(b, tag);
  // every active dunning counts, also one dated after the day: a run booked for a later day must
  // not be dunned again on an earlier one
  const alle = mahnungen(b, tag).filter((x) => x.aktiv);
  const liste: Mahnkandidat[] = [];
  for (const m of b.objekte.values()) {
    if (m.art !== 'mitgliedschaft') continue;
    if (istGeloescht(b, m, tag)) continue;
    const posten = offenePosten(b, m.id, tag);
    const saldo = posten.reduce((s, p) => s + p.offenCent, 0);
    if (saldo <= k.mindestbetragCent) continue;
    const aelteste = posten[0]?.faellig ?? '';
    const unbekannt = aelteste === '';
    const alter = unbekannt ? 0 : tageZwischen(aelteste, tag);
    const faellig = unbekannt ? undefined : stufeFuer(k, alter);
    const eigene = alle.filter(
      (x) => x.mitgliedschaftId === m.id && (unbekannt || x.datum >= aelteste),
    );
    const hoechste = eigene.reduce((h, x) => Math.max(h, x.stufe), 0);
    const person = ansprechperson(b, m, tag);
    const basis = {
      mitgliedschaftId: m.id,
      mitgliedsnummer: text(m, 'mitgliedsnummer', tag),
      personId: person,
      name: personName(b, person, tag),
      saldoCent: saldo,
      aeltesteFaelligkeit: aelteste,
      alterTage: alter,
      posten,
    };
    const stufeDaten = (s: Mahnstufe | undefined) => ({
      stufe: s?.stufe ?? 0,
      stufenBezeichnung: s?.bezeichnung ?? '',
      gebuehrCent: s?.gebuehrCent ?? 0,
      fristTage: s?.fristTage ?? 0,
      frist: s ? tagPlus(tag, s.fristTage) : tag,
    });
    const hinweis = (s: Mahnstufe | undefined, grund: HinweisGrund, t: string): Mahnkandidat => ({
      ...basis,
      ...stufeDaten(s),
      art: 'hinweis',
      grund,
      hinweis: t,
    });
    if (unbekannt) {
      liste.push(
        hinweis(
          undefined,
          'faelligkeit-unbekannt',
          'Ein offener Posten hat kein Buchungsdatum: das Alter ist unbekannt.',
        ),
      );
      continue;
    }
    if (!faellig || faellig.stufe <= hoechste) continue;
    const austritt = text(m, 'austritt', tag);
    if (austritt !== '' && austritt <= tag) {
      liste.push(
        hinweis(
          faellig,
          'ausgetreten',
          `Ausgetreten am ${austritt}: nicht automatisch mahnen, bitte persönlich klären.`,
        ),
      );
      continue;
    }
    // GLD-5 (owner decision 8): only who can really be collected waits for the collection; after a
    // returned debit (marked mandate), with an ended or expired mandate or another Zahlart: dunning
    if (einziehbarAm(b, m.id, tag)) {
      liste.push(
        hinweis(
          faellig,
          'lastschrift',
          'Wird per SEPA-Lastschrift eingezogen: bitte den Einzug abwarten.',
        ),
      );
      continue;
    }
    const letzte = eigene.filter((x) => x.stufe === hoechste).at(-1);
    if (letzte && letzte.frist >= tag) {
      liste.push(
        hinweis(
          faellig,
          'frist-laeuft',
          `Die Frist der letzten Mahnung (Stufe ${letzte.stufe}) läuft noch bis ${letzte.frist}.`,
        ),
      );
      continue;
    }
    liste.push({ ...basis, ...stufeDaten(faellig), art: 'mahnen' });
  }
  return liste.sort(
    (x, y) =>
      y.alterTage - x.alterTage ||
      x.mitgliedsnummer.localeCompare(y.mitgliedsnummer, 'de', { numeric: true }) ||
      x.mitgliedschaftId.localeCompare(y.mitgliedschaftId),
  );
}

/** Cent as German euro text, e.g. `1.234,50 €`. */
export function euro(cent: number): string {
  const neg = cent < 0;
  const a = Math.abs(Math.round(cent));
  const ganzteil = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+$)/g, '.');
  return `${neg ? '-' : ''}${ganzteil},${String(a % 100).padStart(2, '0')} €`;
}

export const datumDe = (t: Tag): string =>
  /^\d{4}-\d{2}-\d{2}$/.test(t) ? `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}` : t;

/** The candidates as a CSV text (semicolon, CRLF; formulas defused); the caller adds the BOM when saving. */
export function kandidatenAlsCsv(liste: readonly Mahnkandidat[]): string {
  const kopf = [
    'Mitgliedsnummer',
    'Name',
    'Offen (EUR)',
    'Älteste Fälligkeit',
    'Alter (Tage)',
    'Stufe',
    'Mahngebühr (EUR)',
    'Frist',
    'Art',
    'Hinweis',
  ];
  const dez = (c: number) => (c / 100).toFixed(2).replace('.', ',');
  return csvZeilen([
    kopf.map(csvZelle),
    ...liste.map((x) => [
      csvZelle(x.mitgliedsnummer),
      csvZelle(x.name),
      csvZahl(dez(x.saldoCent)),
      csvZelle(datumDe(x.aeltesteFaelligkeit)),
      csvZahl(String(x.alterTage)),
      csvZelle(x.stufenBezeichnung),
      csvZahl(dez(x.gebuehrCent)),
      csvZelle(x.art === 'mahnen' ? datumDe(x.frist) : ''),
      csvZelle(x.art === 'mahnen' ? 'Mahnen' : 'Hinweis'),
      csvZelle(x.hinweis ?? ''),
    ]),
  ]);
}

/** The club's object name, for letters. */
export const vereinsname = (b: Bestand, tag: Tag): string => text(vereinObjekt(b), 'name', tag);
