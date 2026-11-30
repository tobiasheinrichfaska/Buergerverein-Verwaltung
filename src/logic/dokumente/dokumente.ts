// Documents of the club in the data model: a `dokument` object per filed document
// (name, type, date, assignment, file identifier) and the document types as data.
//
// Document types: one field `dokumentarten` on the object `verein`, one entry per type (value = the
// type's name, validity = while it is offered). Slimmer than an object per type: adding is a new entry,
// removing ends it, and the history comes for free. A type that is no longer offered stays readable on
// the documents that carry it. Without the field the standard types apply (SPG's, see `dokumenttyp`).
//
// Documents are never deleted: „Entfernen“ ends the validity (field `gueltig`). The file's content is
// not in the stock — only its identifier (`bezug.kennung`, SHA-256), size and media type; the content
// lives in `io/dokumentablage`. Documents imported from SPG are known by name only (no `kennung`).
import { endenAm, neuerWertAb } from '../modell/bearbeiten';
import { aendern, BestandFehler, objektAnlegen, type Wer } from '../modell/bestand';
import { EintragFehler, istTag, wertAm } from '../modell/eintraege';
import type { Kennungen } from '../modell/familie';
import { inKraftAm } from '../modell/beitraege';
import type { Bestand, Eintrag, Objekt, Tag, Wert } from '../modell/typen';
import {
  DokumentFehler,
  dateiPruefen,
  dateinameBereinigen,
  endung,
  istKennung,
  kennungVon,
  type GeprueftDatei,
} from './datei';

export { kennungVon };

export const ARTEN_FELD = 'dokumentarten';
export const VEREIN_ID = 'verein';
/** Field that moves a document to another person (the first assignment is `bezug.personId`). */
export const FELD_PERSON = 'zugeordnetPerson';
export const FELD_MITGLIEDSCHAFT = 'zugeordnetMitgliedschaft';

/** SPG's types (what the import writes into `typ`) with their display names. */
export const STANDARDARTEN: readonly string[] = [
  'rechnung',
  'beitritt',
  'kuendigung',
  'austritt',
  'mandat',
  'sonstiges',
];
const BEZEICHNUNG: Readonly<Record<string, string>> = {
  rechnung: 'Rechnung',
  beitritt: 'Beitritt',
  kuendigung: 'Kündigung',
  austritt: 'Austritt',
  mandat: 'SEPA-Mandat',
  sonstiges: 'Sonstiges',
};
export const artBezeichnung = (art: string): string => BEZEICHNUNG[art] ?? art;

const wertText = (w: Wert | undefined): string => (w === null || w === undefined ? '' : String(w));

function eintrag(wert: Wert, ab: Tag | undefined, wer: Wer): Eintrag {
  return {
    wert,
    ...(ab ? { gueltigAb: ab } : {}),
    erfasstAm: wer.am,
    quelle: wer.quelle ?? 'app',
    ...(wer.von !== undefined ? { erfasstVon: wer.von } : {}),
    ...(wer.geraet !== undefined ? { geraet: wer.geraet } : {}),
  };
}

const heuteVon = (wer: Wer): Tag => wer.am.slice(0, 10);

function umwandeln<T>(f: () => T): T {
  try {
    return f();
  } catch (e) {
    if (e instanceof EintragFehler) throw new BestandFehler(e.message);
    throw e;
  }
}

// ---------------------------------------------------------------- document types

/** The types offered on a day (their names, in the order they were added). */
export function artenAm(b: Bestand, tag: Tag): string[] {
  const feld = b.objekte.get(VEREIN_ID)?.felder[ARTEN_FELD];
  if (feld === undefined) return [...STANDARDARTEN];
  const da: string[] = [];
  for (const e of feld) {
    const gilt =
      (e.gueltigAb === undefined || e.gueltigAb <= tag) &&
      (e.gueltigBis === undefined || e.gueltigBis >= tag);
    if (gilt && typeof e.wert === 'string' && !da.includes(e.wert)) da.push(e.wert);
  }
  return da;
}

const MAX_ART = 40;

/** The name of a type, trimmed; throws when empty or too long. */
export function artNormalisieren(roh: string): string {
  const a = roh.replace(/\s+/g, ' ').trim();
  if (a === '') throw new BestandFehler('Die Dokumentart braucht einen Namen');
  if (a.length > MAX_ART)
    throw new BestandFehler(`Die Dokumentart darf höchstens ${MAX_ART} Zeichen haben`);
  return a;
}

const gleichArt = (a: string, b: string) =>
  a.toLocaleLowerCase('de') === b.toLocaleLowerCase('de') ||
  artBezeichnung(a).toLocaleLowerCase('de') === artBezeichnung(b).toLocaleLowerCase('de');

/** The field with its standard entries when it does not exist yet (so the first change keeps them). */
function artenFeld(b: Bestand, wer: Wer): { b: Bestand; feld: readonly Eintrag[] } {
  const mit = b.objekte.has(VEREIN_ID) ? b : objektAnlegen(b, VEREIN_ID, 'verein');
  const da = mit.objekte.get(VEREIN_ID)?.felder[ARTEN_FELD];
  return { b: mit, feld: da ?? STANDARDARTEN.map((a) => eintrag(a, undefined, wer)) };
}

/** Offers a new type from a day on. Same name (ignoring case) twice is refused. */
export function artHinzufuegen(
  b: Bestand,
  neu: Kennungen,
  art: string,
  ab: Tag,
  wer: Wer,
): Bestand {
  const name = artNormalisieren(art);
  if (!istTag(ab)) throw new BestandFehler(`Kein gültiger Tag: ${ab}`);
  if (artenAm(b, ab).some((a) => gleichArt(a, name)))
    throw new BestandFehler(`Die Dokumentart „${name}“ gibt es schon`);
  const { b: mit, feld } = artenFeld(b, wer);
  const nachher = [...feld, eintrag(name, ab, wer)];
  return aendern(mit, `dok-${neu()}`, VEREIN_ID, ARTEN_FELD, nachher, wer);
}

/**
 * Stops offering a type after `bis` (its last day). Documents keep it. A type offered only from the day after
 * `bis` (added today and withdrawn today, browser finding 3) never came into force: its entry is taken out of
 * the list (the log keeps it in „vorher“), because an end before the start is no valid entry.
 */
export function artBeenden(b: Bestand, neu: Kennungen, art: string, bis: Tag, wer: Wer): Bestand {
  if (!istTag(bis)) throw new BestandFehler(`Kein gültiger Tag: ${bis}`);
  if (!artenAm(b, bis).includes(art) && !artenAm(b, tagDanach(bis)).includes(art))
    throw new BestandFehler(`Die Dokumentart „${art}“ gibt es nicht`);
  const { b: mit, feld } = artenFeld(b, wer);
  const nachher = feld.flatMap((e) => {
    if (e.wert !== art) return [e];
    if (e.gueltigAb !== undefined && e.gueltigAb > bis) return [];
    return e.gueltigBis === undefined || e.gueltigBis > bis
      ? [
          {
            ...e,
            gueltigBis: bis,
            erfasstAm: wer.am,
            ...(wer.von !== undefined ? { erfasstVon: wer.von } : {}),
          },
        ]
      : [e];
  });
  return aendern(mit, `dok-${neu()}`, VEREIN_ID, ARTEN_FELD, nachher, wer);
}

function tagDanach(tag: Tag): Tag {
  const d = new Date(`${tag}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- documents

export interface NeuesDokument {
  /** Shown name; cleaned like a file name. */
  readonly name: string;
  readonly art: string;
  /** Date of the document. */
  readonly datum: Tag;
  readonly personId: string;
  /** Optional: the membership the document belongs to. */
  readonly mitgliedschaftId?: string;
  /** SHA-256 of the content (`kennungVon`). */
  readonly kennung: string;
  readonly groesse: number;
  readonly medientyp: string;
}

function objekt(b: Bestand, id: string): Objekt {
  const o = b.objekte.get(id);
  if (!o || o.art !== 'dokument') throw new BestandFehler(`Dokument ${id} unbekannt`);
  return o;
}

function art(b: Bestand, id: string, art_: Objekt['art'], was: string): void {
  if (b.objekte.get(id)?.art !== art_) throw new BestandFehler(`${was} ${id} unbekannt`);
}

/** Files a document. Size and kind are checked by `dateiPruefen` before (here: the shape only). */
export function dokumentAblegen(
  b: Bestand,
  neu: Kennungen,
  p: NeuesDokument,
  wer: Wer,
): { readonly bestand: Bestand; readonly id: string } {
  if (!istKennung(p.kennung)) throw new BestandFehler('Ungültige Dateikennung');
  if (!Number.isInteger(p.groesse) || p.groesse <= 0) throw new BestandFehler('Ungültige Größe');
  if (!istTag(p.datum)) throw new BestandFehler(`Kein gültiges Datum: ${p.datum}`);
  art(b, p.personId, 'person', 'Person');
  if (p.mitgliedschaftId !== undefined)
    art(b, p.mitgliedschaftId, 'mitgliedschaft', 'Mitgliedschaft');
  const a = artNormalisieren(p.art);
  if (!artenAm(b, heuteVon(wer)).includes(a))
    throw new BestandFehler(`Die Dokumentart „${a}“ gibt es nicht`);
  const name = nameNeu(p.name);
  const id = `dokument:app-${neu()}`;
  let r = objektAnlegen(b, id, 'dokument', {
    personId: p.personId,
    ...(p.mitgliedschaftId !== undefined ? { mitgliedschaftId: p.mitgliedschaftId } : {}),
    kennung: p.kennung,
    groesse: String(p.groesse),
    medientyp: p.medientyp,
  });
  const setzen = (feld: string, wert: Wert) => {
    r = aendern(r, `dok-${neu()}`, id, feld, [eintrag(wert, undefined, wer)], wer);
  };
  setzen('typ', a);
  setzen('name', name);
  setzen('datum', p.datum);
  return { bestand: r, id };
}

/** Display name: cleaned like a file name (no path, no control characters). */
function nameNeu(roh: string): string {
  return dateinameBereinigen(roh);
}

/**
 * Sets a field to a new value from today: the open entry ends the day before (an entry that began
 * today is corrected in place — same-day edits do not pile up).
 */
function feldAendern(
  b: Bestand,
  neu: Kennungen,
  id: string,
  feld: string,
  wert: Wert,
  wer: Wer,
): Bestand {
  const o = objekt(b, id);
  const alt = o.felder[feld] ?? [];
  const heute = heuteVon(wer);
  let nachher: readonly Eintrag[];
  if (alt.length === 0) nachher = [eintrag(wert, undefined, wer)];
  else if (alt.some((e) => e.gueltigAb === heute && e.gueltigBis === undefined))
    nachher = alt.map((e) =>
      e.gueltigAb === heute && e.gueltigBis === undefined ? eintrag(wert, heute, wer) : e,
    );
  else nachher = umwandeln(() => neuerWertAb(alt, wert, heute, wer));
  return aendern(b, `dok-${neu()}`, id, feld, nachher, wer);
}

/** Renames a document (the old name stays in the history). */
export function dokumentUmbenennen(
  b: Bestand,
  neu: Kennungen,
  id: string,
  name: string,
  wer: Wer,
): Bestand {
  const neuerName = nameNeu(name);
  const alt = wertAm(b.objekte.get(id)?.felder.name, wer.am.slice(0, 10));
  if (typeof alt === 'string') endungWechsel(alt, neuerName);
  return feldAendern(b, neu, id, 'name', neuerName, wer);
}

/**
 * Renaming must not turn a stored file into another kind. A name without extension may get one,
 * if filing would accept it (`dateiPruefen`: allowed kinds only, no executables).
 */
function endungWechsel(alt: string, neu: string): void {
  const von = endung(alt);
  const zu = endung(neu);
  if (von === zu) return;
  if (von === '') {
    try {
      dateiPruefen({ name: neu, groesse: 1 });
    } catch (e) {
      if (e instanceof DokumentFehler) throw new BestandFehler(e.message);
      throw e;
    }
    return;
  }
  if (zu === '') throw new BestandFehler(`Die Dateiendung „.${von}“ darf nicht entfernt werden.`);
  throw new BestandFehler(`Die Dateiendung darf nicht von „.${von}“ zu „.${zu}“ geändert werden.`);
}

/** Changes the type to one that is offered today. */
export function dokumentArtAendern(
  b: Bestand,
  neu: Kennungen,
  id: string,
  neueArt: string,
  wer: Wer,
): Bestand {
  const a = artNormalisieren(neueArt);
  if (!artenAm(b, heuteVon(wer)).includes(a))
    throw new BestandFehler(`Die Dokumentart „${a}“ gibt es nicht`);
  return feldAendern(b, neu, id, 'typ', a, wer);
}

/** Changes the date of the document (the old date stays in the history). */
export function dokumentDatumAendern(
  b: Bestand,
  neu: Kennungen,
  id: string,
  datum: Tag,
  wer: Wer,
): Bestand {
  if (!istTag(datum)) throw new BestandFehler(`Kein gültiges Datum: ${datum}`);
  return feldAendern(b, neu, id, 'datum', datum, wer);
}

/** Moves a document to another person and/or membership from today on. */
export function dokumentZuordnen(
  b: Bestand,
  neu: Kennungen,
  id: string,
  ziel: { readonly personId: string; readonly mitgliedschaftId?: string },
  wer: Wer,
): Bestand {
  objekt(b, id);
  art(b, ziel.personId, 'person', 'Person');
  if (ziel.mitgliedschaftId !== undefined)
    art(b, ziel.mitgliedschaftId, 'mitgliedschaft', 'Mitgliedschaft');
  const r = feldAendern(b, neu, id, FELD_PERSON, ziel.personId, wer);
  return feldAendern(r, neu, id, FELD_MITGLIEDSCHAFT, ziel.mitgliedschaftId ?? '', wer);
}

/** Removes a document from the lists after `bis` (its last day in force). The record stays. */
export function dokumentEntfernen(
  b: Bestand,
  neu: Kennungen,
  id: string,
  bis: Tag,
  wer: Wer,
): Bestand {
  const o = objekt(b, id);
  if (!istTag(bis)) throw new BestandFehler(`Kein gültiger Tag: ${bis}`);
  if (!inKraftAm(o, bis)) throw new BestandFehler('Das Dokument ist schon entfernt');
  let r = b;
  let feld = o.felder.gueltig;
  if (feld === undefined) {
    feld = [eintrag(true, undefined, wer)];
    r = aendern(r, `dok-${neu()}`, id, 'gueltig', feld, wer);
  }
  const nachher = umwandeln(() => endenAm(feld, bis, wer));
  return aendern(r, `dok-${neu()}`, id, 'gueltig', nachher, wer);
}

// ---------------------------------------------------------------- views

export interface Dokumentzeile {
  readonly id: string;
  readonly name: string;
  readonly art: string;
  readonly artText: string;
  readonly datum: Tag | '';
  readonly personId: string;
  readonly mitgliedschaftId: string;
  /** Identifier of the stored content; none for documents known by name only (SPG import). */
  readonly kennung: string | undefined;
  readonly groesse: number | undefined;
  readonly medientyp: string | undefined;
  readonly inhaltVorgesehen: boolean;
  readonly entfernt: boolean;
}

export function dokumentzeile(o: Objekt, tag: Tag): Dokumentzeile {
  const kennung = o.bezug.kennung;
  const groesse = o.bezug.groesse !== undefined ? Number(o.bezug.groesse) : undefined;
  const a = wertText(wertAm(o.felder.typ, tag));
  const p = wertText(wertAm(o.felder[FELD_PERSON], tag));
  const hatMitgl = o.felder[FELD_MITGLIEDSCHAFT] !== undefined;
  return {
    id: o.id,
    name: wertText(wertAm(o.felder.name, tag)) || 'Dokument',
    art: a,
    artText: artBezeichnung(a),
    datum: wertText(wertAm(o.felder.datum, tag)),
    personId: p || (o.bezug.personId ?? ''),
    mitgliedschaftId: hatMitgl
      ? wertText(wertAm(o.felder[FELD_MITGLIEDSCHAFT], tag))
      : (o.bezug.mitgliedschaftId ?? ''),
    kennung: kennung !== undefined && istKennung(kennung) ? kennung : undefined,
    groesse: groesse !== undefined && Number.isInteger(groesse) ? groesse : undefined,
    medientyp: o.bezug.medientyp,
    inhaltVorgesehen: kennung !== undefined && istKennung(kennung),
    entfernt: !inKraftAm(o, tag),
  };
}

export interface Filter {
  readonly personId?: string;
  readonly art?: string;
  readonly suche?: string;
  readonly mitEntfernten?: boolean;
}

const klein = (s: string) =>
  s.toLocaleLowerCase('de').replace(/ß/g, 'ss').normalize('NFD').replace(/\p{M}/gu, '');

/** The documents on a day, newest date first; filtered by person, type and a search in the name. */
export function dokumentliste(b: Bestand, tag: Tag, f: Filter = {}): Dokumentzeile[] {
  const such = klein(f.suche ?? '')
    .split(/\s+/)
    .filter(Boolean);
  return [...b.objekte.values()]
    .filter((o) => o.art === 'dokument')
    .map((o) => dokumentzeile(o, tag))
    .filter(
      (z) =>
        (f.mitEntfernten === true || !z.entfernt) &&
        (f.personId === undefined || z.personId === f.personId) &&
        (f.art === undefined || z.art === f.art) &&
        such.every((s) => klein(`${z.name} ${z.artText}`).includes(s)),
    )
    .sort((x, y) => y.datum.localeCompare(x.datum) || x.name.localeCompare(y.name, 'de'));
}

/**
 * Contents of this stock's documents that no document in force refers to any more (could be freed on the
 * device). A content the stock does not know is never offered: the stock shown may not be the one that
 * stored it.
 */
export function verwaisteKennungen(b: Bestand, tag: Tag, gespeichert: Iterable<string>): string[] {
  const gebraucht = new Set<string>();
  const bekannt = new Set<string>();
  for (const z of dokumentliste(b, tag, { mitEntfernten: true }))
    if (z.kennung) (z.entfernt ? bekannt : gebraucht).add(z.kennung);
  return [...gespeichert].filter((k) => bekannt.has(k) && !gebraucht.has(k));
}

/**
 * What the page may free: nothing while it shows the example club or the stored stock is unreadable. With
 * the sync (`abgleich`) the stock shown holds the own pending changes, which the club may still refuse: a
 * content goes only when the confirmed stock does not need it either, and nothing while that is not known.
 */
export function aufraeumbareKennungen(
  b: Bestand,
  tag: Tag,
  gespeichert: Iterable<string>,
  zustand: {
    readonly beispiel: boolean;
    readonly unlesbar: string | undefined;
    readonly abgleich?: { readonly bestaetigt: Bestand | undefined } | undefined;
  },
): string[] {
  if (zustand.beispiel || zustand.unlesbar !== undefined) return [];
  const gezeigt = verwaisteKennungen(b, tag, gespeichert);
  if (zustand.abgleich === undefined) return gezeigt;
  const { bestaetigt } = zustand.abgleich;
  if (bestaetigt === undefined) return [];
  const auchBestaetigt = new Set(verwaisteKennungen(bestaetigt, tag, gezeigt));
  return gezeigt.filter((k) => auchBestaetigt.has(k));
}

export type { GeprueftDatei };
