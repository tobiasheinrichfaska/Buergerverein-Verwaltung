// The dunning letter: German text from a template with strictly checked placeholders. One file per member
// or one collective file. Payment details come from the club's data (`verein`), the greeting from the person.
import { einziehbarAm } from '../lastschrift/einzug';
import { vereinObjekt } from '../ansichten/vereinsdaten';
import { wertAm } from '../modell/eintraege';
import type { Bestand, Objekt, Tag } from '../modell/typen';
import { datumDe, euro, mahnungen, offenePosten, personName, type Mahnung } from './kandidaten';
import {
  MahnFehler,
  mahnkonfiguration,
  platzhalterPruefen,
  vorlageFuer,
  type Vorlage,
} from './konfiguration';

export interface Mahnschreiben {
  readonly mahnungId: string;
  readonly mitgliedsnummer: string;
  readonly empfaenger: string;
  readonly betreff: string;
  readonly text: string;
  /** A file name that is safe on every system. */
  readonly dateiname: string;
}

const text = (o: Objekt | undefined, feld: string, tag: Tag): string => {
  const w = o ? wertAm(o.felder[feld], tag) : null;
  return w === null ? '' : String(w).trim();
};

/** Fills a template; unknown placeholders throw `MahnFehler`. A missing value becomes an empty text. */
export function vorlageFuellen(vorlage: string, werte: Readonly<Record<string, string>>): string {
  platzhalterPruefen(vorlage);
  return vorlage.replace(/\{\{\s*([^{}]*?)\s*\}\}/g, (_m, n: string) => werte[n] ?? '');
}

function anrede(p: Objekt | undefined, tag: Tag): string {
  const brief = text(p, 'briefanrede', tag);
  if (brief !== '') return /[,!]$/.test(brief) ? brief.slice(0, -1) : brief;
  const nachname = text(p, 'nachname', tag);
  const a = text(p, 'anrede', tag);
  if (a === 'Herr' && nachname) return `Sehr geehrter Herr ${nachname}`;
  if (a === 'Frau' && nachname) return `Sehr geehrte Frau ${nachname}`;
  const voll = [text(p, 'vorname', tag), nachname].filter(Boolean).join(' ');
  return voll ? `Guten Tag ${voll}` : 'Guten Tag';
}

const sicher = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** The letter for a dunning on record, with the items open on `tag`. Throws when nothing is open any more. */
export function mahnschreiben(
  b: Bestand,
  mahnung: Mahnung | string,
  vorlage: Vorlage,
  tag: Tag,
): Mahnschreiben {
  const m = typeof mahnung === 'string' ? mahnungen(b).find((x) => x.id === mahnung) : mahnung;
  if (!m) throw new MahnFehler('Mahnung unbekannt.');
  const ms = b.objekte.get(m.mitgliedschaftId);
  if (ms?.art !== 'mitgliedschaft') throw new MahnFehler('Die Mitgliedschaft der Mahnung fehlt.');
  const posten = offenePosten(b, ms.id, tag);
  if (posten.length === 0)
    throw new MahnFehler('Es sind keine Posten mehr offen: das Schreiben wäre gegenstandslos.');
  const offen = posten.reduce((s, p) => s + p.offenCent, 0);
  const zahler = text(ms, 'zahlerPersonId', tag);
  const teile = [...b.objekte.values()].filter(
    (o) => o.art === 'teilnahme' && o.bezug.mitgliedschaftId === ms.id,
  );
  const personId =
    zahler !== '' && b.objekte.has(zahler)
      ? zahler
      : ((teile.find((t) => wertAm(t.felder.rolle, tag) === 'haupt') ?? teile[0])?.bezug.personId ??
        '');
  const person = b.objekte.get(personId);
  const verein = vereinObjekt(b);
  const iban = text(verein, 'iban', tag);
  const bic = text(verein, 'bic', tag);
  const vereinsName = text(verein, 'name', tag);
  // the hint only where the direct debit really collects (GLD-5): not after a returned debit
  const mandat = einziehbarAm(b, ms.id, tag)
    ? [...b.objekte.values()].find(
        (o) =>
          o.art === 'mandat' &&
          o.bezug.mitgliedschaftId === ms.id &&
          text(o, 'referenz', tag) !== '',
      )
    : undefined;
  const stufe = mahnkonfiguration(b, tag).stufen.find((s) => s.stufe === m.stufe);
  const werte: Record<string, string> = {
    anrede: anrede(person, tag),
    name: personName(b, personId, tag),
    mitgliedsnummer: text(ms, 'mitgliedsnummer', tag),
    stufe: stufe?.bezeichnung ?? `Stufe ${m.stufe}`,
    datum: datumDe(tag),
    betrag: euro(offen),
    gebuehr: m.gebuehrCent > 0 ? euro(m.gebuehrCent) : '',
    gesamt: euro(offen + m.gebuehrCent),
    frist: datumDe(m.frist),
    posten: posten
      .map(
        (p) =>
          `- ${p.faellig ? datumDe(p.faellig) : 'ohne Datum'}  ${p.text || 'Beitrag'}  ${euro(p.offenCent)}`,
      )
      .join('\n'),
    verein: vereinsName,
    zahlungsangaben: iban
      ? `Bankverbindung: ${[vereinsName, `IBAN ${iban}`, bic && `BIC ${bic}`].filter(Boolean).join(', ')}`
      : '',
    lastschriftHinweis: mandat
      ? `Für Ihre Mitgliedschaft besteht ein SEPA-Lastschriftmandat (Referenz ${text(mandat, 'referenz', tag)}). Bitte stellen Sie sicher, dass Ihr Konto gedeckt ist.\n`
      : '',
  };
  const inhalt = vorlageFuellen(vorlage.text, werte)
    // an empty placeholder line leaves no double gaps
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return {
    mahnungId: m.id,
    mitgliedsnummer: werte.mitgliedsnummer ?? '',
    empfaenger: werte.name ?? '',
    betreff: vorlageFuellen(vorlage.betreff, werte).trim(),
    text: inhalt,
    dateiname: `Mahnung-${sicher(werte.mitgliedsnummer ?? '') || 'ohne-Nummer'}-${sicher(werte.name ?? '') || 'ohne-Name'}.txt`,
  };
}

/** A dunning of the run that gets no letter, with the reason in German. */
export interface UebersprungenesSchreiben {
  readonly mahnungId: string;
  readonly mitgliedsnummer: string;
  readonly grund: string;
}

export interface SchreibenDesLaufs {
  readonly briefe: readonly Mahnschreiben[];
  readonly uebersprungen: readonly UebersprungenesSchreiben[];
}

/**
 * Letters for a list of dunnings, each with the template of its level (stored or default). A member who has
 * paid in the meantime gets no letter and is listed with the reason, so one payment never blocks the run.
 */
export function mahnschreibenFuer(b: Bestand, ids: readonly string[], tag: Tag): SchreibenDesLaufs {
  const k = mahnkonfiguration(b, tag);
  const alle = mahnungen(b);
  const briefe: Mahnschreiben[] = [];
  const uebersprungen: UebersprungenesSchreiben[] = [];
  for (const id of ids) {
    const m = alle.find((x) => x.id === id);
    if (!m) throw new MahnFehler('Mahnung unbekannt.');
    if (offenePosten(b, m.mitgliedschaftId, tag).length === 0) {
      uebersprungen.push({
        mahnungId: m.id,
        mitgliedsnummer: text(b.objekte.get(m.mitgliedschaftId), 'mitgliedsnummer', tag),
        grund: 'inzwischen bezahlt, keine Posten mehr offen',
      });
      continue;
    }
    briefe.push(mahnschreiben(b, m, vorlageFuer(k, m.stufe), tag));
  }
  return { briefe, uebersprungen };
}

/** The German note on the letters left out, empty when none. */
export function uebersprungenText(u: readonly UebersprungenesSchreiben[]): string {
  if (u.length === 0) return '';
  const liste = u.map((x) => `Nr. ${x.mitgliedsnummer || '?'} (${x.grund})`).join(', ');
  return `Ohne Schreiben: ${liste}.`;
}

/** One file with every letter (subject first), separated by a rule and a form feed for printing. */
export function alsText(briefe: readonly Mahnschreiben[]): string {
  return briefe
    .map(
      (s) => `An: ${s.empfaenger} (Nr. ${s.mitgliedsnummer})\nBetreff: ${s.betreff}\n\n${s.text}\n`,
    )
    .join(`\n${'-'.repeat(60)}\n\f`);
}

/** One letter as a text file (subject first). */
export const schreibenAlsText = (s: Mahnschreiben): string =>
  `Betreff: ${s.betreff}\n\n${s.text}\n`;
