// Payments on the fee account: booking one payment, reversing it (a counter booking, nothing is ever
// deleted) and reading a bank statement (CSV) with a proposal per line. Nothing is booked
// automatically: the user confirms every line. Pure logic over the stock.
import { normalisieren } from '../ansichten/dubletten';
import {
  aktiveAuszugBuchung,
  auszugGebuchtText,
  auszugIndex,
  auszugsklasse,
  auszugsnummer,
  auszugsschluessel,
  istAuszugsschluessel,
} from './auszugsschluessel';
import { ZAHLUNG } from '../ansichten/mitgliedDetail';
import { einzugsverlauf, gebuchteRuecklastschriften } from '../lastschrift/verlauf';
import { referenzWert } from './referenz';
import { betragParsen } from '../modell/betrag';
import { aendern, BestandFehler, objektAnlegen, type Wer } from '../modell/bestand';
import { istTag, wertAm } from '../modell/eintraege';
import type { Kennungen } from '../modell/familie';
import type { Bestand, Eintrag, Objekt, Tag, Wert } from '../modell/typen';

// ---------------------------------------------------------------------------------------------
// Booking and reversing

export interface NeueZahlung {
  readonly mitgliedschaftId: string;
  readonly datum: Tag;
  /** Cent, a whole number above zero. */
  readonly betragCent: number;
  readonly text: string;
  /** Where the payment comes from (e.g. the statement line); optional. */
  readonly referenz?: string;
  /**
   * Key of the statement row this payment books (`zahlungenZuordnen` → `Zuordnung.schluessel`). A row can be
   * booked once; a reversal frees it again. Without it (a payment entered by hand) nothing is checked.
   */
  readonly auszug?: string;
  /**
   * End-to-end id of the direct debit this payment is the money of (from the statement row). Stored as the
   * field `endeZuEndeId`: it settles exactly the noted item with that id (`verlauf.ts`).
   */
  readonly endeZuEndeId?: string;
}

/** Longest end-to-end id SEPA allows. */
const E2E_MAX = 35;

const eintrag = (wert: Wert, wer: Wer): Eintrag => ({
  wert,
  erfasstAm: wer.am,
  quelle: wer.quelle ?? 'app',
  ...(wer.von !== undefined ? { erfasstVon: wer.von } : {}),
  ...(wer.geraet !== undefined ? { geraet: wer.geraet } : {}),
});

const setzen = (b: Bestand, neu: Kennungen, id: string, feld: string, wert: Wert, wer: Wer) =>
  aendern(b, `zahl-${neu()}`, id, feld, [eintrag(wert, wer)], wer);

const mitgliedschaftVon = (b: Bestand, id: string): Objekt => {
  const m = b.objekte.get(id);
  if (!m || m.art !== 'mitgliedschaft') throw new BestandFehler('Die Mitgliedschaft gibt es nicht');
  return m;
};

/**
 * A reference counts only as whole tokens of the text (words split at separators, so `BV-2024-001`
 * is three tokens), never inside a longer number or word.
 */
function alsGanzesWort(text: string, wort: string): boolean {
  if (wort === '') return false;
  const token = text
    .split(/[^\p{L}\p{N}]+/u)
    .map(normalisieren)
    .filter(Boolean);
  for (let i = 0; i < token.length; i++) {
    let zusammen = '';
    for (let k = i; k < token.length && zusammen.length < wort.length; k++) {
      zusammen += token[k];
      if (zusammen === wort) return true;
    }
  }
  return false;
}

/** The person who pays on the day; without a payer entry the head of the membership (else any member). */
export function zahlerVon(b: Bestand, mitgliedschaftId: string, tag: Tag): string | undefined {
  const m = b.objekte.get(mitgliedschaftId);
  const z = m ? wertAm(m.felder.zahlerPersonId, tag) : null;
  if (typeof z === 'string' && z !== '') return z;
  const teilnahmen = [...b.objekte.values()].filter(
    (o) => o.art === 'teilnahme' && o.bezug.mitgliedschaftId === mitgliedschaftId,
  );
  const haupt = teilnahmen.find((o) => wertAm(o.felder.rolle, tag) === 'haupt') ?? teilnahmen[0];
  return haupt?.bezug.personId;
}

/** Books a payment: a new `kontobuchung` of kind `zahlung`, like the imported ones. */
export function zahlungErfassen(
  b: Bestand,
  neu: Kennungen,
  z: NeueZahlung,
  wer: Wer,
): { readonly bestand: Bestand; readonly id: string } {
  mitgliedschaftVon(b, z.mitgliedschaftId);
  if (!istTag(z.datum)) throw new BestandFehler('Das Datum ist kein echter Tag');
  if (!Number.isSafeInteger(z.betragCent) || z.betragCent <= 0)
    throw new BestandFehler('Der Betrag muss größer als 0 sein');
  const e2e = referenzWert(z.endeZuEndeId ?? '');
  if (e2e.length > E2E_MAX) throw new BestandFehler('Die End-to-End-Referenz ist zu lang');
  if (z.auszug !== undefined) {
    if (!istAuszugsschluessel(z.auszug))
      throw new BestandFehler('Der Schlüssel der Auszugszeile ist ungültig');
    const idx = auszugIndex(b);
    if (aktiveAuszugBuchung(idx, z.auszug))
      throw new BestandFehler(auszugGebuchtText(idx, z.auszug));
  }
  const zahler = zahlerVon(b, z.mitgliedschaftId, z.datum);
  const id = `buchung:app:${neu()}`;
  let r = objektAnlegen(b, id, 'kontobuchung', {
    mitgliedschaftId: z.mitgliedschaftId,
    ...(zahler ? { personId: zahler } : {}),
    ...(z.auszug !== undefined ? { auszug: z.auszug } : {}),
  });
  r = setzen(r, neu, id, 'datum', z.datum, wer);
  r = setzen(r, neu, id, 'art', 'zahlung', wer);
  r = setzen(r, neu, id, 'betragCent', z.betragCent, wer);
  const text = z.text.trim();
  if (text !== '') r = setzen(r, neu, id, 'text', text, wer);
  if (z.referenz !== undefined && z.referenz.trim() !== '')
    r = setzen(r, neu, id, 'referenz', z.referenz.trim(), wer);
  if (e2e !== '') r = setzen(r, neu, id, 'endeZuEndeId', e2e, wer);
  return { bestand: r, id };
}

const text = (o: Objekt, feld: string, tag: Tag): string => {
  const w = wertAm(o.felder[feld], tag);
  return w === null ? '' : String(w);
};

/** Has this payment been reversed already (a booking refers to it with `stornoVon`)? */
export const istStorniert = (b: Bestand, buchungId: string): boolean =>
  [...b.objekte.values()].some((o) => o.art === 'kontobuchung' && o.bezug.stornoVon === buchungId);

/**
 * Reverses a payment by a counter booking (kind `soll`, same amount, `bezug.stornoVon` = the payment):
 * the balance rises again, the payment stays visible. Only a payment can be reversed, only once.
 */
export function zahlungStornieren(
  b: Bestand,
  neu: Kennungen,
  buchungId: string,
  datum: Tag,
  wer: Wer,
): { readonly bestand: Bestand; readonly id: string } {
  const o = b.objekte.get(buchungId);
  if (!o || o.art !== 'kontobuchung') throw new BestandFehler('Die Buchung gibt es nicht');
  // a run's reversal (`stornoSoll`) is no payment: undo it by a new run, not by a storno
  const artDerBuchung = text(o, 'art', datum);
  if (!ZAHLUNG.has(artDerBuchung) || artDerBuchung === 'stornoSoll')
    throw new BestandFehler('Nur eine Zahlung lässt sich stornieren');
  if (o.bezug.stornoVon !== undefined)
    throw new BestandFehler('Eine Stornobuchung lässt sich nicht stornieren');
  if (istStorniert(b, buchungId)) throw new BestandFehler('Die Zahlung ist schon storniert');
  if (!istTag(datum)) throw new BestandFehler('Das Datum ist kein echter Tag');
  const cent = wertAm(o.felder.betragCent, datum);
  if (typeof cent !== 'number' || !Number.isSafeInteger(cent) || cent <= 0)
    throw new BestandFehler('Die Zahlung hat keinen gültigen Betrag');
  const id = `buchung:app:${neu()}`;
  let r = objektAnlegen(b, id, 'kontobuchung', { ...o.bezug, stornoVon: buchungId });
  r = setzen(r, neu, id, 'datum', datum, wer);
  r = setzen(r, neu, id, 'art', 'soll', wer);
  r = setzen(r, neu, id, 'betragCent', cent, wer);
  const alt = text(o, 'text', datum);
  r = setzen(r, neu, id, 'text', `Storno${alt ? `: ${alt}` : ''}`, wer);
  return { bestand: r, id };
}

// ---------------------------------------------------------------------------------------------
// Reading a bank statement (CSV)

export interface Auszugszeile {
  /** Line of the file the row starts on (1-based). */
  readonly zeile: number;
  readonly datum: Tag;
  /** Cent; negative = money left the account. */
  readonly betragCent: number;
  readonly verwendungszweck: string;
  readonly name: string;
  readonly iban: string;
  /**
   * End-to-end id of the transaction: camt `EndToEndId`, in a CSV the column „Kundenreferenz
   * (End-to-End)“ or `EREF+…` in the purpose; empty when none. Not part of the row's key.
   */
  readonly endToEndId?: string;
  /**
   * Purpose, name and IBAN as the column choice before 2026-11-27 read them (the first matching column by
   * position); only set when it differs. Rows booked with that version carry a key made of these values.
   */
  readonly frueher?: {
    readonly verwendungszweck: string;
    readonly name: string;
    readonly iban: string;
  };
}

export interface Auszugsfehler {
  readonly zeile: number;
  readonly text: string;
}

export interface Kontoauszug {
  readonly zeilen: readonly Auszugszeile[];
  /** Every problem with its line; the statement is only usable when this is empty. */
  readonly fehler: readonly Auszugsfehler[];
}

/** Splits CSV text into rows of cells (quotes with `""`, line breaks inside quotes), with start lines. */
function zeilenZerlegen(
  csv: string,
  trenner: string,
): { zeile: number; zellen: string[]; fehler?: string }[] {
  const r: { zeile: number; zellen: string[]; fehler?: string }[] = [];
  let zellen: string[] = [];
  let zelle = '';
  let inAnf = false;
  let zeile = 1;
  let start = 1;
  let zellStart = true;
  const abschliessen = () => {
    zellen.push(zelle);
    r.push({ zeile: start, zellen });
    zellen = [];
    zelle = '';
    zellStart = true;
  };
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i] as string;
    if (inAnf) {
      if (c === '"') {
        if (csv[i + 1] === '"') {
          zelle += '"';
          i++;
        } else inAnf = false;
      } else {
        if (c === '\n') zeile++;
        zelle += c;
      }
      continue;
    }
    if (c === '"' && zellStart) {
      inAnf = true;
      zellStart = false;
    } else if (c === trenner) {
      zellen.push(zelle);
      zelle = '';
      zellStart = true;
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && csv[i + 1] === '\n') i++;
      abschliessen();
      zeile++;
      start = zeile;
    } else {
      zelle += c;
      zellStart = false;
    }
  }
  if (inAnf)
    r.push({ zeile: start, zellen: [], fehler: 'Ein Anführungszeichen wird nicht geschlossen' });
  else if (zelle !== '' || zellen.length > 0) abschliessen();
  return r;
}

/** Delimiter of the file: the one that occurs more often in the first lines outside quotes. */
function trennerErkennen(csv: string): string {
  const kopf = csv.split(/\r\n|\r|\n/).slice(0, 25);
  let semi = 0;
  let komma = 0;
  let tab = 0;
  for (const z of kopf) {
    let anf = false;
    for (const c of z) {
      if (c === '"') anf = !anf;
      else if (!anf) {
        if (c === ';') semi++;
        else if (c === ',') komma++;
        else if (c === '\t') tab++;
      }
    }
  }
  if (semi >= komma && semi >= tab && semi > 0) return ';';
  if (tab > komma && tab > 0) return '\t';
  return komma > 0 ? ',' : ';';
}

const kopfName = (s: string) => normalisieren(s);

type Spalte = 'datum' | 'betrag' | 'zweck' | 'name' | 'iban' | 'sh' | 'soll' | 'haben' | 'e2e';
// Header names (normalised) of the common bank exports, per column in order of preference (a bank often
// delivers two of them); exact names first, then „starts with“.
const KOPF: Readonly<Record<Spalte, readonly string[]>> = {
  datum: [
    'buchungstag',
    'buchungsdatum',
    'buchung',
    'datum',
    'bookingdate',
    'valuta',
    'valutadatum',
  ],
  betrag: ['betrag', 'betrageur', 'umsatz', 'betragineur', 'amount', 'betraginr'],
  zweck: ['verwendungszweck', 'zweck', 'buchungstext', 'verwendung', 'reference', 'text'],
  name: [
    'namezahlungsbeteiligter',
    'name',
    'beguenstigter',
    'zahlungspflichtiger',
    'auftraggeber',
    'beguenstigterzahlungspflichtiger',
    'zahlungsbeteiligter',
    'auftraggeberempfaenger',
  ],
  iban: ['ibanzahlungsbeteiligter', 'iban', 'kontonummeriban', 'kontonummer', 'ibankontonummer'],
  // amounts without a sign plus a debit/credit mark (GLD-18), or debit and credit in two columns
  sh: ['sollhaben', 'sh', 'sollhabenkennzeichen', 'shkennzeichen'],
  soll: ['soll', 'sollbetrag', 'betragsoll', 'solleur'],
  haben: ['haben', 'habenbetrag', 'betraghaben', 'habeneur'],
  // the end-to-end id of a direct debit (Sparkasse CSV-CAMT: „Kundenreferenz (End-to-End)“)
  e2e: ['kundenreferenzendtoend', 'endtoendreferenz', 'endtoendid', 'endtoend', 'eref'],
};
/** Columns found by their exact name only („soll“ would also start „sollhaben“). */
const NUR_GENAU: ReadonlySet<Spalte> = new Set(['sh', 'soll', 'haben']);

function spaltenFinden(
  zellen: readonly string[],
  nachStelle = false,
): Partial<Record<Spalte, number>> {
  const namen = zellen.map(kopfName);
  const r: Partial<Record<Spalte, number>> = {};
  for (const s of Object.keys(KOPF) as Spalte[]) {
    const liste = KOPF[s];
    const bevorzugt = liste.find((k) => namen.includes(k));
    // `nachStelle`: the choice before 2026-11-27, the first matching column of the file
    let i = nachStelle
      ? namen.findIndex((n) => liste.includes(n))
      : bevorzugt === undefined
        ? -1
        : namen.indexOf(bevorzugt);
    if (i < 0 && !NUR_GENAU.has(s))
      i = namen.findIndex((n) => n !== '' && liste.some((k) => k.length >= 4 && n.startsWith(k)));
    if (i >= 0) r[s] = i;
  }
  return r;
}

const MAX_KOPFSUCHE = 30;

/** `TT.MM.JJJJ`, `TT.MM.JJ` (20JJ) or `JJJJ-MM-TT` → day; `undefined` when not a real day. */
export function datumParsen(s: string): Tag | undefined {
  const t = s.trim();
  let tag: string | undefined;
  let m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t);
  if (m) tag = `${m[3]}-${(m[2] as string).padStart(2, '0')}-${(m[1] as string).padStart(2, '0')}`;
  m = /^(\d{1,2})\.(\d{1,2})\.(\d{2})$/.exec(t);
  if (m)
    tag = `20${m[3]}-${(m[2] as string).padStart(2, '0')}-${(m[1] as string).padStart(2, '0')}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) tag = t;
  return tag !== undefined && istTag(tag) ? tag : undefined;
}

// the amount parser lives in the model since R12-1; re-exported for the existing callers
export { betragParsen };

const getrennt = (s: Partial<Record<Spalte, number>>) =>
  s.betrag === undefined && s.soll !== undefined && s.haben !== undefined;

/**
 * The signed amount of a row in cent, or the reason it cannot be read: one amount column (a debit/credit
 * mark `S`/`H` beside it sets the sign), or debit and credit in two columns (GLD-18).
 */
function betragLesen(
  zellen: readonly string[],
  sp: Partial<Record<Spalte, number>>,
  zelle: (z: readonly string[], i: number | undefined) => string,
): number | string {
  if (getrennt(sp)) {
    const teil = (i: number | undefined, name: string): number | string => {
      const roh = zelle(zellen, i);
      if (roh === '') return 0;
      const c = betragParsen(roh);
      return c === undefined ? `${name} „${roh}“ nicht lesbar` : Math.abs(c);
    };
    const soll = teil(sp.soll, 'Soll');
    const haben = teil(sp.haben, 'Haben');
    if (typeof soll === 'string') return soll;
    if (typeof haben === 'string') return haben;
    if (soll !== 0 && haben !== 0) return 'Soll und Haben sind beide gefüllt';
    return haben - soll;
  }
  const roh = zelle(zellen, sp.betrag);
  const betrag = betragParsen(roh);
  if (betrag === undefined) return `Betrag „${roh}“ nicht lesbar`;
  if (sp.sh === undefined) return betrag;
  const kennzeichen = zelle(zellen, sp.sh).toUpperCase();
  if (kennzeichen === '') return betrag;
  if (kennzeichen === 'S') return -Math.abs(betrag);
  if (kennzeichen === 'H') return Math.abs(betrag);
  return `Soll/Haben-Kennzeichen „${zelle(zellen, sp.sh)}“ unbekannt (S oder H erwartet)`;
}

/** `EREF+<id>` (or `EREF: <id>`) in a purpose text, as many banks write the end-to-end id; else ''. */
export function erefAus(zweck: string): string {
  const m = /(?:^|[\s/])EREF\s*[+:]\s*([^\s/]+)/i.exec(zweck);
  const id = referenzWert(m?.[1] ?? '');
  return id.length <= E2E_MAX ? id : '';
}

/**
 * Reads a bank statement as CSV (separator `;`, `,` or tab; German or ISO dates; German amounts). The
 * header line is found by its column names (`Buchungstag`, `Betrag`, `Verwendungszweck`, `Name`, `IBAN`);
 * lines before it are ignored. Date and amount are required, the other columns optional. An amount without a
 * sign takes it from a column „Soll/Haben“ (`S`, `H`); debit and credit may also come in two columns „Soll“
 * and „Haben“. Every faulty row is reported with its line number.
 */
export function kontoauszugLesen(csv: string): Kontoauszug {
  const ohneBom = csv.startsWith('\uFEFF') ? csv.slice(1) : csv;
  const trenner = trennerErkennen(ohneBom);
  const rows = zeilenZerlegen(ohneBom, trenner);
  const fehler: Auszugsfehler[] = [];
  const bad = rows.find((r) => r.fehler !== undefined);
  if (bad) return { zeilen: [], fehler: [{ zeile: bad.zeile, text: bad.fehler as string }] };
  let kopf = -1;
  let spalten: Partial<Record<Spalte, number>> = {};
  let frueher: Partial<Record<Spalte, number>> = {};
  const gesucht = rows.filter((r) => r.zellen.some((z) => z.trim() !== '')).slice(0, MAX_KOPFSUCHE);
  for (const r of gesucht) {
    const s = spaltenFinden(r.zellen);
    // debit and credit in two columns: a „Betrag …“ column that is one of them is not the amount
    if (
      s.soll !== undefined &&
      s.haben !== undefined &&
      (s.betrag === undefined || s.betrag === s.soll || s.betrag === s.haben)
    )
      delete s.betrag;
    if (s.datum !== undefined && (s.betrag !== undefined || getrennt(s))) {
      kopf = rows.indexOf(r);
      spalten = s;
      frueher = spaltenFinden(r.zellen, true);
      break;
    }
  }
  if (kopf < 0)
    return {
      zeilen: [],
      fehler: [
        {
          zeile: gesucht[0]?.zeile ?? 1,
          text: 'Keine Kopfzeile mit den Spalten „Buchungstag“ und „Betrag“ (oder „Soll“ und „Haben“) gefunden',
        },
      ],
    };
  const zeilen: Auszugszeile[] = [];
  const zelle = (z: readonly string[], i: number | undefined) =>
    i === undefined ? '' : (z[i] ?? '').trim();
  for (const r of rows.slice(kopf + 1)) {
    if (r.zellen.every((z) => z.trim() === '')) continue;
    // the end-to-end column is optional: a short row without it is still read
    const grenze = Math.max(
      ...Object.entries(spalten).flatMap(([k, v]) => (k === 'e2e' ? [] : [v])),
    );
    if (r.zellen.length <= grenze) {
      fehler.push({ zeile: r.zeile, text: `Zu wenige Spalten (${r.zellen.length})` });
      continue;
    }
    const datum = datumParsen(zelle(r.zellen, spalten.datum));
    if (datum === undefined) {
      fehler.push({
        zeile: r.zeile,
        text: `Datum „${zelle(r.zellen, spalten.datum)}“ ist kein echter Tag (TT.MM.JJJJ erwartet)`,
      });
      continue;
    }
    const gelesen = betragLesen(r.zellen, spalten, zelle);
    if (typeof gelesen === 'string') {
      fehler.push({ zeile: r.zeile, text: gelesen });
      continue;
    }
    const betrag = gelesen;
    if (betrag === 0) {
      fehler.push({ zeile: r.zeile, text: 'Der Betrag ist 0' });
      continue;
    }
    const werte = (sp: Partial<Record<Spalte, number>>) => ({
      verwendungszweck: zelle(r.zellen, sp.zweck).replace(/\s+/g, ' '),
      name: zelle(r.zellen, sp.name).replace(/\s+/g, ' '),
      iban: zelle(r.zellen, sp.iban).replace(/\s+/g, '').toUpperCase(),
    });
    const jetzt = werte(spalten);
    const e2e = referenzWert(zelle(r.zellen, spalten.e2e)) || erefAus(jetzt.verwendungszweck);
    const alt = werte(frueher);
    const anders =
      alt.verwendungszweck !== jetzt.verwendungszweck ||
      alt.name !== jetzt.name ||
      alt.iban !== jetzt.iban;
    zeilen.push({
      zeile: r.zeile,
      datum,
      betragCent: betrag,
      ...jetzt,
      ...(e2e !== '' ? { endToEndId: e2e } : {}),
      ...(anders ? { frueher: alt } : {}),
    });
  }
  if (zeilen.length === 0 && fehler.length === 0)
    fehler.push({ zeile: rows[kopf]?.zeile ?? 1, text: 'Der Kontoauszug enthält keine Buchungen' });
  return { zeilen, fehler };
}

// ---------------------------------------------------------------------------------------------
// Matching

export type Treffergrund = 'lastschrift' | 'mitgliedsnummer' | 'mandatsreferenz' | 'iban' | 'name';
export type Sicherheit = 'hoch' | 'mittel' | 'keine';

export interface Kandidat {
  readonly mitgliedschaftId: string;
  readonly nummer: string;
  readonly name: string;
  readonly gruende: readonly Treffergrund[];
  readonly punkte: number;
}

export interface Zuordnung {
  readonly zeile: Auszugszeile;
  /** The best candidate, if any reason matched and the line is an incoming payment. */
  readonly vorschlag?: Kandidat;
  /** Further candidates, best first (the proposal is first). */
  readonly kandidaten: readonly Kandidat[];
  readonly sicherheit: Sicherheit;
  /** Why there is no proposal (money going out), or a warning. */
  readonly hinweis?: string;
  /**
   * The money looks booked already (same membership, day and amount, or a booked return of the row's
   * end-to-end id): a warning, may be overridden.
   */
  readonly schonGebucht: boolean;
  /** Why `schonGebucht`, when it is not the same payment being booked. */
  readonly schonText?: string;
  /** The key of the row (`zahlung:kontoauszug:<hash>:<n>`); every row has one, outgoing ones too. */
  readonly schluessel: string;
  /** This very row is booked already (and not reversed): it cannot be booked again. */
  readonly bereitsGebucht?: string;
  /** Warning about the running number or the cut of the statement; never blocks. */
  readonly zaehlerHinweis?: string;
}

// the end-to-end id of a noted collection is the one sure match: it outweighs everything else
const PUNKTE = {
  lastschrift: 20,
  mandatsreferenz: 3,
  iban: 3,
  mitgliedsnummer: 2,
  name: 1,
} as const;
const STICHWOERTER = ['mitglied', 'mitgliedsnr', 'mitgliedsnummer', 'mitgl', 'mnr', 'nr', 'nummer'];
const MAX_KANDIDATEN = 5;

const nummerSchluessel = (n: string) => (/^\d+$/.test(n) ? BigInt(n).toString() : n.toLowerCase());
const nameText = (o: Objekt | undefined, feld: string, tag: Tag) => (o ? text(o, feld, tag) : '');

/** Matches every statement line to a membership with reasons; books nothing. */
export function zahlungenZuordnen(b: Bestand, auszug: Kontoauszug, tag: Tag): Zuordnung[] {
  type Info = {
    m: Objekt;
    nummer: string;
    personen: { vor: string[]; nach: string[] }[];
    ibans: Set<string>;
    referenzen: string[];
  };
  const infos = new Map<string, Info>();
  for (const m of b.objekte.values()) {
    if (m.art !== 'mitgliedschaft') continue;
    infos.set(m.id, {
      m,
      nummer: text(m, 'mitgliedsnummer', tag),
      personen: [],
      ibans: new Set(),
      referenzen: [],
    });
  }
  const bankIban = new Map<string, string>();
  for (const o of b.objekte.values()) {
    if (o.art === 'bankverbindung') {
      const iban = text(o, 'iban', tag).replace(/\s+/g, '').toUpperCase();
      if (iban !== '') bankIban.set(o.id, iban);
    }
  }
  const personenVon = new Map<string, Set<string>>();
  for (const o of b.objekte.values()) {
    if (o.art !== 'teilnahme') continue;
    const mid = o.bezug.mitgliedschaftId ?? '';
    const pid = o.bezug.personId ?? '';
    if (!infos.has(mid) || pid === '') continue;
    const s = personenVon.get(mid) ?? new Set<string>();
    s.add(pid);
    personenVon.set(mid, s);
  }
  for (const [mid, info] of infos) {
    const z = text(info.m, 'zahlerPersonId', tag);
    const pids = new Set(personenVon.get(mid) ?? []);
    if (z !== '') pids.add(z);
    for (const pid of pids) {
      const p = b.objekte.get(pid);
      if (!p) continue;
      info.personen.push({
        vor: nameText(p, 'vorname', tag)
          .split(/[\s-]+/)
          .map(normalisieren)
          .filter(Boolean),
        nach: nameText(p, 'nachname', tag)
          .split(/[\s-]+/)
          .map(normalisieren)
          .filter(Boolean),
      });
    }
    // the payer's bank accounts and the membership's mandates
    for (const o of b.objekte.values()) {
      if (
        o.art === 'bankverbindung' &&
        pids.has(o.bezug.personId ?? '') &&
        z !== '' &&
        o.bezug.personId === z
      ) {
        const i = bankIban.get(o.id);
        if (i) info.ibans.add(i);
      }
      if (o.art === 'mandat' && o.bezug.mitgliedschaftId === mid) {
        const ref = text(o, 'referenz', tag);
        if (normalisieren(ref).length >= 4) info.referenzen.push(ref);
        const i = bankIban.get(o.bezug.bankverbindungId ?? '');
        if (i) info.ibans.add(i);
      }
    }
  }
  // payer without an own entry: the bank accounts of the head count too
  for (const [mid, info] of infos) {
    if (text(info.m, 'zahlerPersonId', tag) !== '') continue;
    const zp = zahlerVon(b, mid, tag);
    for (const o of b.objekte.values()) {
      if (o.art === 'bankverbindung' && zp !== undefined && o.bezug.personId === zp) {
        const i = bankIban.get(o.id);
        if (i) info.ibans.add(i);
      }
    }
  }

  // end-to-end id → the memberships of the noted items carrying it (one = a sure match)
  const nachE2e = new Map<string, Set<string>>();
  for (const e of einzugsverlauf(b))
    for (const p of e.posten) {
      if (p.endeZuEndeId === undefined) continue;
      const s = nachE2e.get(p.endeZuEndeId) ?? new Set<string>();
      s.add(p.mitgliedschaftId);
      nachE2e.set(p.endeZuEndeId, s);
    }
  const nachNummer = new Map<string, string[]>();
  for (const [mid, info] of infos) {
    if (info.nummer === '') continue;
    const k = nummerSchluessel(info.nummer);
    nachNummer.set(k, [...(nachNummer.get(k) ?? []), mid]);
  }
  const anzeigeName = (info: Info): string => {
    const zp = zahlerVon(b, info.m.id, tag);
    const hauptPerson = [...b.objekte.values()].find(
      (o) =>
        o.art === 'teilnahme' &&
        o.bezug.mitgliedschaftId === info.m.id &&
        wertAm(o.felder.rolle, tag) === 'haupt',
    )?.bezug.personId;
    const p = b.objekte.get(hauptPerson ?? zp ?? '');
    const n = [nameText(p, 'nachname', tag), nameText(p, 'vorname', tag)]
      .filter(Boolean)
      .join(', ');
    return n || info.nummer;
  };

  const gebucht = new Set<string>();
  for (const o of b.objekte.values()) {
    if (o.art !== 'kontobuchung' || !ZAHLUNG.has(text(o, 'art', tag))) continue;
    if (istStorniert(b, o.id)) continue;
    gebucht.add(
      `${o.bezug.mitgliedschaftId ?? ''}|${text(o, 'datum', tag)}|${String(wertAm(o.felder.betragCent, tag))}`,
    );
  }

  const ohneSchluessel = auszug.zeilen.map((zeile): Omit<Zuordnung, 'schluessel'> => {
    if (zeile.betragCent <= 0)
      return {
        zeile,
        kandidaten: [],
        sicherheit: 'keine',
        hinweis: 'Ausgang vom Konto – keine Zahlung eines Mitglieds',
        schonGebucht: false,
      };
    const punkte = new Map<string, Map<Treffergrund, number>>();
    const treffer = (mid: string, g: Treffergrund, p: number) => {
      const m = punkte.get(mid) ?? new Map<Treffergrund, number>();
      m.set(g, Math.max(m.get(g) ?? 0, p));
      punkte.set(mid, m);
    };
    const vonE2e = nachE2e.get(zeile.endToEndId ?? '');
    if (vonE2e?.size === 1)
      for (const mid of vonE2e) if (infos.has(mid)) treffer(mid, 'lastschrift', PUNKTE.lastschrift);
    const worte = zeile.verwendungszweck
      .toLocaleLowerCase('de')
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean);
    for (let i = 0; i < worte.length; i++) {
      const w = worte[i] as string;
      const ids = nachNummer.get(nummerSchluessel(w));
      if (!ids) continue;
      const stich = i > 0 && STICHWOERTER.includes(worte[i - 1] as string);
      for (const mid of ids)
        treffer(mid, 'mitgliedsnummer', PUNKTE.mitgliedsnummer + (stich ? 1 : 0));
    }
    const nameNorm = new Set(
      zeile.name
        .split(/[^\p{L}\p{N}]+/u)
        .map(normalisieren)
        .filter(Boolean),
    );
    for (const [mid, info] of infos) {
      if (info.referenzen.some((r) => alsGanzesWort(zeile.verwendungszweck, normalisieren(r))))
        treffer(mid, 'mandatsreferenz', PUNKTE.mandatsreferenz);
      if (zeile.iban !== '' && info.ibans.has(zeile.iban)) treffer(mid, 'iban', PUNKTE.iban);
      if (
        nameNorm.size > 0 &&
        info.personen.some(
          (p) =>
            p.nach.length > 0 &&
            p.nach.every((x) => nameNorm.has(x)) &&
            p.vor.every((x) => nameNorm.has(x)),
        )
      )
        treffer(mid, 'name', PUNKTE.name);
    }
    const kandidaten: Kandidat[] = [...punkte]
      .map(([mid, g]) => {
        const info = infos.get(mid) as Info;
        return {
          mitgliedschaftId: mid,
          nummer: info.nummer,
          name: anzeigeName(info),
          gruende: [...g.keys()],
          punkte: [...g.values()].reduce((a, c) => a + c, 0),
        };
      })
      .sort(
        (x, y) =>
          y.punkte - x.punkte ||
          x.nummer.localeCompare(y.nummer, 'de', { numeric: true }) ||
          x.mitgliedschaftId.localeCompare(y.mitgliedschaftId),
      )
      .slice(0, MAX_KANDIDATEN);
    const bester = kandidaten[0];
    if (!bester)
      return {
        zeile,
        kandidaten,
        sicherheit: 'keine',
        hinweis: 'Kein Treffer',
        schonGebucht: false,
      };
    const eindeutig = (kandidaten[1]?.punkte ?? 0) < bester.punkte;
    const sicherheit: Sicherheit = bester.punkte >= 3 && eindeutig ? 'hoch' : 'mittel';
    const schon = gebucht.has(`${bester.mitgliedschaftId}|${zeile.datum}|${zeile.betragCent}`);
    return {
      zeile,
      vorschlag: bester,
      kandidaten,
      sicherheit,
      ...(!eindeutig ? { hinweis: 'Mehrere Mitgliedschaften passen gleich gut' } : {}),
      schonGebucht: schon,
    };
  });

  // the key of every row, and what the stock knows of it
  const schluessel = auszugsschluessel(auszug.zeilen);
  // the keys as the column choice before 2026-11-27 made them: a row booked then is still recognised
  const fruehereSchluessel = auszugsschluessel(
    auszug.zeilen.map((z) => (z.frueher ? { ...z, ...z.frueher } : z)),
  );
  const idx = auszugIndex(b);
  // a returned collection: its money went back, so the credit row must not settle the claim again
  const zurueckgekommen = gebuchteRuecklastschriften(b);
  const jeKlasse = new Map<string, number>();
  for (const k of schluessel)
    jeKlasse.set(auszugsklasse(k), (jeKlasse.get(auszugsklasse(k)) ?? 0) + 1);
  return ohneSchluessel.map((z, i): Zuordnung => {
    const key = schluessel[i] as string;
    const klasse = auszugsklasse(key);
    const hier = jeKlasse.get(klasse) ?? 1;
    const alterKey = fruehereSchluessel[i] as string;
    const gebucht = aktiveAuszugBuchung(idx, key)
      ? auszugGebuchtText(idx, key)
      : alterKey !== key && aktiveAuszugBuchung(idx, alterKey)
        ? auszugGebuchtText(idx, alterKey)
        : undefined;
    const buchungen = idx.aktivJeKlasse.get(klasse) ?? [];
    // booked rows of this hash with a number this statement cannot have: another cut of the same statement
    const andererAusschnitt = gebucht === undefined && buchungen.some((n) => n > hier);
    const zaehler =
      hier > 1
        ? `Diese Zeile kommt im Auszug ${hier}-mal gleich vor (Nr. ${auszugsnummer(key)}); gebucht wird je Zeile einmal.`
        : undefined;
    const zurueck =
      z.zeile.betragCent > 0 && zurueckgekommen.has((z.zeile.endToEndId ?? '').trim());
    return {
      ...z,
      schluessel: key,
      schonGebucht: z.schonGebucht || andererAusschnitt || zurueck,
      ...(zurueck
        ? {
            schonText:
              'Zu dieser Lastschrift ist schon eine Rücklastschrift gebucht: das Geld ging zurück.',
          }
        : {}),
      ...(gebucht !== undefined ? { bereitsGebucht: gebucht } : {}),
      ...(andererAusschnitt
        ? {
            zaehlerHinweis:
              'Eine gleiche Zeile ist schon mit anderer Nummer gebucht (wohl ein anderer Ausschnitt des Auszugs): bitte prüfen.',
          }
        : zaehler !== undefined
          ? { zaehlerHinweis: zaehler }
          : {}),
    };
  });
}
