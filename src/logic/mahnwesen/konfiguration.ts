// Dunning settings as data (no bookkeeping; dunning here means recognising what is due,
// keeping dunning levels, producing letters and lists). Object `auswertung:mahnwesen` of kind `auswertung`,
// stored like `einstellungen.ts`: one field per value, every field a list of entries with validity.
// Fields: `stufen` (JSON text), `mindestbetragCent` (number), `vorlagen` (JSON text).
// A stored value that cannot be used (read strictly) falls back to the default; reading never throws.
import { neuerWertAb } from '../modell/bearbeiten';
import { aendern, objektAnlegen, type Wer } from '../modell/bestand';
import { wertAm } from '../modell/eintraege';
import type { Bestand, Tag } from '../modell/typen';

export const MAHNWESEN_ID = 'auswertung:mahnwesen';

export class MahnFehler extends Error {}

export interface Mahnstufe {
  /** 1, 2, 3 … without gaps. */
  readonly stufe: number;
  readonly bezeichnung: string;
  /** Days after the due day of the oldest open item from which this level is due. */
  readonly nachTagen: number;
  /** Days the member has to pay after the letter. */
  readonly fristTage: number;
  /** Optional dunning fee in cent. Only printed in the letter; never booked (default 0). */
  readonly gebuehrCent: number;
}

export interface Vorlage {
  readonly betreff: string;
  readonly text: string;
}

export interface Mahnkonfiguration {
  readonly stufen: readonly Mahnstufe[];
  /** A balance must be larger than this (cent) to be dunned. */
  readonly mindestbetragCent: number;
  /** By level number. */
  readonly vorlagen: Readonly<Record<number, Vorlage>>;
}

export const MAX_STUFEN = 5;
export const STANDARD_MINDESTBETRAG_CENT = 500;

export const STANDARD_STUFEN: readonly Mahnstufe[] = [
  { stufe: 1, bezeichnung: 'Zahlungserinnerung', nachTagen: 14, fristTage: 14, gebuehrCent: 0 },
  { stufe: 2, bezeichnung: '1. Mahnung', nachTagen: 28, fristTage: 14, gebuehrCent: 0 },
  { stufe: 3, bezeichnung: '2. Mahnung', nachTagen: 42, fristTage: 14, gebuehrCent: 0 },
];

/** Placeholders a template may use (`{{name}}`); anything else is an error. */
export const PLATZHALTER: readonly { readonly name: string; readonly hinweis: string }[] = [
  { name: 'anrede', hinweis: 'Briefanrede, z. B. „Sehr geehrte Frau Muster“' },
  { name: 'name', hinweis: 'Vor- und Nachname der Ansprechperson' },
  { name: 'mitgliedsnummer', hinweis: 'Mitgliedsnummer' },
  { name: 'stufe', hinweis: 'Bezeichnung der Mahnstufe' },
  { name: 'datum', hinweis: 'Datum des Schreibens' },
  { name: 'betrag', hinweis: 'Offener Betrag' },
  { name: 'gebuehr', hinweis: 'Mahngebühr (leer, wenn keine)' },
  { name: 'gesamt', hinweis: 'Betrag plus Mahngebühr' },
  { name: 'frist', hinweis: 'Zahlungsfrist (Datum)' },
  { name: 'posten', hinweis: 'Liste der offenen Posten' },
  { name: 'verein', hinweis: 'Name des Vereins' },
  { name: 'zahlungsangaben', hinweis: 'IBAN und BIC des Vereins' },
  { name: 'lastschriftHinweis', hinweis: 'Hinweis bei bestehendem SEPA-Mandat (sonst leer)' },
];

const BEKANNT = new Set(PLATZHALTER.map((p) => p.name));

/** Names of the placeholders in a text; throws on an unknown one or a stray brace pair. */
export function platzhalterPruefen(text: string, wo = 'Text'): string[] {
  const gefunden: string[] = [];
  if (/\{\{\{|\}\}\}/.test(text))
    throw new MahnFehler(`${wo}: drei geschweifte Klammern hintereinander sind nicht erlaubt.`);
  const rest = text.replace(/\{\{\s*([^{}]*?)\s*\}\}/g, (_m, name: string) => {
    if (!BEKANNT.has(name)) throw new MahnFehler(`${wo}: unbekannter Platzhalter „{{${name}}}“.`);
    gefunden.push(name);
    return '';
  });
  if (rest.includes('{{') || rest.includes('}}'))
    throw new MahnFehler(
      `${wo}: eine geschweifte Klammer „{{“ oder „}}“ ist nicht richtig geschlossen.`,
    );
  return gefunden;
}

export function vorlagePruefen(v: Vorlage, wo: string): void {
  if (v.betreff.trim() === '') throw new MahnFehler(`${wo}: bitte einen Betreff eingeben.`);
  if (v.text.trim() === '') throw new MahnFehler(`${wo}: bitte einen Text eingeben.`);
  platzhalterPruefen(v.betreff, `${wo} (Betreff)`);
  platzhalterPruefen(v.text, `${wo} (Text)`);
}

const TEXT_ERINNERUNG = `{{anrede}},

bei der Durchsicht unserer Unterlagen haben wir festgestellt, dass für Ihre Mitgliedschaft (Nr. {{mitgliedsnummer}}) noch folgende Beträge offen sind:

{{posten}}

Offen insgesamt: {{betrag}}

Vielleicht ist die Zahlung nur übersehen worden. Bitte überweisen Sie den Betrag bis zum {{frist}}.
{{zahlungsangaben}}
{{lastschriftHinweis}}
Sollte sich Ihre Zahlung mit diesem Schreiben überschnitten haben, betrachten Sie es bitte als gegenstandslos.

Mit freundlichen Grüßen
{{verein}}`;

const TEXT_MAHNUNG = `{{anrede}},

trotz unserer früheren Schreiben sind für Ihre Mitgliedschaft (Nr. {{mitgliedsnummer}}) folgende Beträge weiterhin offen:

{{posten}}

Offen insgesamt: {{betrag}}
Mahngebühr: {{gebuehr}}
Zu zahlen: {{gesamt}}

Bitte überweisen Sie den Betrag bis zum {{frist}}.
{{zahlungsangaben}}
{{lastschriftHinweis}}
Sollte sich Ihre Zahlung mit diesem Schreiben überschnitten haben, betrachten Sie es bitte als gegenstandslos.

Mit freundlichen Grüßen
{{verein}}`;

export const STANDARD_VORLAGEN: Readonly<Record<number, Vorlage>> = {
  1: {
    betreff: 'Zahlungserinnerung zur Mitgliedsnummer {{mitgliedsnummer}}',
    text: TEXT_ERINNERUNG,
  },
  2: { betreff: '1. Mahnung zur Mitgliedsnummer {{mitgliedsnummer}}', text: TEXT_MAHNUNG },
  3: { betreff: '2. Mahnung zur Mitgliedsnummer {{mitgliedsnummer}}', text: TEXT_MAHNUNG },
};

/** The template of a level: the stored one, else the default of that level, else the last default. */
export function vorlageFuer(k: Mahnkonfiguration, stufe: number): Vorlage {
  return k.vorlagen[stufe] ?? STANDARD_VORLAGEN[stufe] ?? (STANDARD_VORLAGEN[3] as Vorlage);
}

const ganz = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** Checks a list of levels (counting from 1, rising days); throws `MahnFehler` with a German message. */
export function stufenPruefen(stufen: readonly Mahnstufe[]): void {
  if (stufen.length < 1 || stufen.length > MAX_STUFEN)
    throw new MahnFehler(`Es sind 1 bis ${MAX_STUFEN} Mahnstufen möglich.`);
  stufen.forEach((s, i) => {
    const wo = `Stufe ${i + 1}`;
    if (s.stufe !== i + 1)
      throw new MahnFehler(`${wo}: die Stufen müssen von 1 an lückenlos zählen.`);
    if (typeof s.bezeichnung !== 'string' || s.bezeichnung.trim() === '')
      throw new MahnFehler(`${wo}: bitte eine Bezeichnung eingeben.`);
    if (!ganz(s.nachTagen, 0, 3650))
      throw new MahnFehler(`${wo}: „nach Tagen“ muss eine ganze Zahl von 0 bis 3650 sein.`);
    if (!ganz(s.fristTage, 0, 365))
      throw new MahnFehler(`${wo}: die Frist muss eine ganze Zahl von 0 bis 365 Tagen sein.`);
    if (!ganz(s.gebuehrCent, 0, 100_000))
      throw new MahnFehler(`${wo}: die Mahngebühr muss zwischen 0 und 1000 € liegen.`);
    const davor = stufen[i - 1];
    if (davor && s.nachTagen <= davor.nachTagen)
      throw new MahnFehler(`${wo}: „nach Tagen“ muss größer sein als bei der Stufe davor.`);
  });
}

const roh = (b: Bestand, feld: string, tag: Tag) =>
  wertAm(b.objekte.get(MAHNWESEN_ID)?.felder[feld], tag);

function stufenLesen(w: unknown): Mahnstufe[] | undefined {
  if (typeof w !== 'string') return undefined;
  try {
    const j: unknown = JSON.parse(w);
    if (!Array.isArray(j)) return undefined;
    const stufen = j.map((x: Record<string, unknown>) => ({
      stufe: x.stufe as number,
      bezeichnung: x.bezeichnung as string,
      nachTagen: x.nachTagen as number,
      fristTage: x.fristTage as number,
      gebuehrCent: x.gebuehrCent as number,
    }));
    stufenPruefen(stufen);
    return stufen;
  } catch {
    return undefined;
  }
}

function vorlagenLesen(w: unknown): Record<number, Vorlage> | undefined {
  if (typeof w !== 'string') return undefined;
  try {
    const j: unknown = JSON.parse(w);
    if (typeof j !== 'object' || j === null || Array.isArray(j)) return undefined;
    const aus: Record<number, Vorlage> = {};
    for (const [k, v] of Object.entries(j as Record<string, Record<string, unknown>>)) {
      if (!/^[1-5]$/.test(k) || typeof v?.betreff !== 'string' || typeof v.text !== 'string')
        return undefined;
      const vorlage = { betreff: v.betreff, text: v.text };
      vorlagePruefen(vorlage, `Vorlage ${k}`);
      aus[Number(k)] = vorlage;
    }
    return aus;
  } catch {
    return undefined;
  }
}

/** The settings on a day; every part that is missing or unusable is the default. Never throws. */
export function mahnkonfiguration(b: Bestand, tag: Tag): Mahnkonfiguration {
  const mind = roh(b, 'mindestbetragCent', tag);
  return {
    stufen: stufenLesen(roh(b, 'stufen', tag)) ?? STANDARD_STUFEN,
    mindestbetragCent: ganz(mind, 0, 1_000_000) ? mind : STANDARD_MINDESTBETRAG_CENT,
    vorlagen: vorlagenLesen(roh(b, 'vorlagen', tag)) ?? {},
  };
}

/** A whole new configuration from a day on (checked strictly); changes only the parts that differ. */
export function mahnkonfigurationSetzen(
  b: Bestand,
  neu: () => string,
  k: Mahnkonfiguration,
  ab: Tag,
  wer: Wer,
): Bestand {
  stufenPruefen(k.stufen);
  if (!ganz(k.mindestbetragCent, 0, 1_000_000))
    throw new MahnFehler('Der Mindestbetrag muss zwischen 0 und 10 000 € liegen.');
  const vorlagen: Record<string, Vorlage> = {};
  for (const [nr, v] of Object.entries(k.vorlagen)) {
    if (Number(nr) > k.stufen.length) continue;
    vorlagePruefen(v, `Vorlage ${nr}`);
    vorlagen[nr] = { betreff: v.betreff, text: v.text };
  }
  const werte: [string, string | number][] = [
    ['stufen', JSON.stringify(k.stufen.map((s) => ({ ...s })))],
    ['mindestbetragCent', k.mindestbetragCent],
    ['vorlagen', JSON.stringify(vorlagen)],
  ];
  let r = b.objekte.has(MAHNWESEN_ID) ? b : objektAnlegen(b, MAHNWESEN_ID, 'auswertung');
  for (const [feld, wert] of werte) {
    const alt = r.objekte.get(MAHNWESEN_ID)?.felder[feld] ?? [];
    if (wertAm(alt, ab) === wert) continue;
    r = aendern(r, `mahnwesen-${neu()}`, MAHNWESEN_ID, feld, neuerWertAb(alt, wert, ab, wer), wer);
  }
  return r;
}
