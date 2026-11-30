// View data for the page „Einzug“ (SEPA direct debit): pure helpers that turn the result of
// `einzugAusBestand` into what the page shows — rows with a masked IBAN, excluded items grouped by reason
// with a German explanation, findings with an explanation, missing club data. No React, no clock.
import { wertAm } from '../modell/eintraege';
import type { Bestand, Tag } from '../modell/typen';
import type { Ausschluss, AusschlussGrund, EinzugZeile } from '../lastschrift/einzug';
import type { Befund } from 'sepa-lastschrift';
import { einzugStaende, freigebbarePosten, vermerkAlt } from '../lastschrift/verlauf';

/** `DE02 **** **** 2345`: first four and last four characters, the rest hidden. */
export function ibanMaskieren(iban: string): string {
  const k = iban.replace(/\s+/g, '').toUpperCase();
  if (k.length <= 8) return k === '' ? '' : '****';
  return `${k.slice(0, 4)} **** **** ${k.slice(-4)}`;
}

/** `1234,50 €` from cent (no thousands separator, a comma). */
export function euroText(cent: number | bigint): string {
  const n = BigInt(cent);
  const neg = n < 0n;
  const a = neg ? -n : n;
  const e = a / 100n;
  const c = a % 100n;
  return `${neg ? '-' : ''}${e},${c.toString().padStart(2, '0')} €`;
}

export interface EinzugZeileAnsicht {
  readonly mitgliedsnummer: string;
  readonly name: string;
  readonly betragCent: number;
  readonly betrag: string;
  readonly sequenztyp: string;
  readonly mandatsreferenz: string;
  readonly iban: string;
}

export interface EinzugZeilenAnsicht {
  readonly zeilen: readonly EinzugZeileAnsicht[];
  readonly anzahl: number;
  readonly summeCent: number;
  readonly summe: string;
}

/** The table of collectable memberships with count and sum, sorted by member number (numeric first). */
export function zeilenAufbereiten(zeilen: readonly EinzugZeile[]): EinzugZeilenAnsicht {
  const rows = zeilen.map<EinzugZeileAnsicht>((z) => ({
    mitgliedsnummer: z.mitgliedsnummer,
    name: z.posten.schuldnerName,
    betragCent: z.posten.betragCent,
    betrag: euroText(z.posten.betragCent),
    sequenztyp: z.sequenztyp,
    mandatsreferenz: z.posten.mandatsreferenz,
    iban: ibanMaskieren(z.posten.schuldnerIban),
  }));
  rows.sort((a, b) => a.mitgliedsnummer.localeCompare(b.mitgliedsnummer, 'de', { numeric: true }));
  const summeCent = rows.reduce((s, r) => s + r.betragCent, 0);
  return { zeilen: rows, anzahl: rows.length, summeCent, summe: euroText(summeCent) };
}

export type Stufe = 'fehler' | 'warnung' | 'hinweis';

export interface AusschlussGruppe {
  readonly grund: AusschlussGrund;
  readonly titel: string;
  readonly erklaerung: string;
  /** `fehler` blocks the file; `warnung` needs the club's attention; `hinweis` is the normal case (nothing owed, left, …). */
  readonly stufe: Stufe;
  readonly eintraege: readonly Ausschluss[];
}

const GRUENDE: Readonly<
  Record<AusschlussGrund, { titel: string; erklaerung: string; stufe: Stufe }>
> = {
  ZAHLART_FEHLT: {
    titel: 'Zahlart fehlt – Datei gesperrt',
    erklaerung:
      'Bei diesen aktiven Mitgliedschaften ist keine Zahlart eingetragen. Solange das so ist, gibt es keine Datei. Die Zahlart auf der Seite „Ohne Zahlart“ nachtragen.',
    stufe: 'fehler',
  },
  ZAHLART_KEINE_LASTSCHRIFT: {
    titel: 'Zahlart ist nicht „Lastschrift“',
    erklaerung:
      'Die Mitgliedschaft hat ein Mandat, aber die Zahlart ist nicht „s“ (SEPA-Lastschrift). Das Mandat wird nicht genutzt. Zahlart prüfen und bei Bedarf in der Mitgliedschaft ändern.',
    stufe: 'warnung',
  },
  MANDAT_VERFALLEN: {
    titel: 'Mandat gesperrt: seit 36 Monaten nicht genutzt',
    erklaerung:
      'Ein Mandat, das 36 Monate nicht genutzt wurde, erlischt. Ein neues Mandat beim Mitglied einholen.',
    stufe: 'warnung',
  },
  MANDAT_RUECKLASTSCHRIFT: {
    titel: 'Rücklastschrift: Mandat markiert',
    erklaerung:
      'Eine Lastschrift dieser Mitgliedschaft kam zurück. Es wird nicht erneut eingezogen; der offene Betrag erscheint im Mahnlauf. Erst nach Klärung mit dem Mitglied die Markierung auf der Seite „Mandate“ aufheben oder das Mandat dort beenden.',
    stufe: 'warnung',
  },
  MANDAT_BEENDET: {
    titel: 'Mandat beendet',
    erklaerung:
      'Das Mandat ist auf der Seite „Mandate“ beendet. Ohne ein anderes gültiges Mandat wird nicht eingezogen; der offene Betrag erscheint im Mahnlauf.',
    stufe: 'warnung',
  },
  KEIN_MANDAT: {
    titel: 'Kein Mandat',
    erklaerung: 'Zahlart Lastschrift, aber es gibt kein Mandat. Ein Mandat beim Mitglied einholen.',
    stufe: 'warnung',
  },
  BANKVERBINDUNG_FEHLT: {
    titel: 'Keine Bankverbindung am Mandat',
    erklaerung: 'Dem Mandat ist keine Bankverbindung zugeordnet.',
    stufe: 'warnung',
  },
  IBAN_FEHLT: {
    titel: 'IBAN fehlt',
    erklaerung: 'Die Bankverbindung des Mandats hat keine IBAN.',
    stufe: 'warnung',
  },
  IBAN_UNGUELTIG: {
    titel: 'IBAN ungültig',
    erklaerung: 'Die IBAN besteht die Prüfung nicht oder liegt nicht im SEPA-Raum.',
    stufe: 'warnung',
  },
  MANDATSREFERENZ_FEHLT: {
    titel: 'Mandatsreferenz fehlt',
    erklaerung: 'Ohne Mandatsreferenz kann nicht eingezogen werden.',
    stufe: 'warnung',
  },
  MANDATSREFERENZ_UNGUELTIG: {
    titel: 'Mandatsreferenz ungültig',
    erklaerung: 'Die Mandatsreferenz enthält Zeichen oder eine Länge, die SEPA nicht erlaubt.',
    stufe: 'warnung',
  },
  MANDATSDATUM_FEHLT: {
    titel: 'Mandatsdatum fehlt',
    erklaerung: 'Das Datum der Unterschrift des Mandats fehlt.',
    stufe: 'warnung',
  },
  MANDATSDATUM_UNGUELTIG: {
    titel: 'Mandatsdatum ungültig',
    erklaerung: 'Das Mandatsdatum ist kein gültiger Tag oder liegt nach dem Ausführungsdatum.',
    stufe: 'warnung',
  },
  SCHULDNER_NAME_FEHLT: {
    titel: 'Name des Kontoinhabers fehlt',
    erklaerung: 'Für die Datei wird der Name des Kontoinhabers gebraucht.',
    stufe: 'warnung',
  },
  BETRAG_ZU_HOCH: {
    titel: 'Betrag zu hoch',
    erklaerung: 'Der offene Betrag übersteigt 999 999 999,99 €. Bitte das Beitragskonto prüfen.',
    stufe: 'warnung',
  },
  BEREITS_EINGEREICHT: {
    titel: 'Schon als eingezogen vermerkt, Zahlung noch nicht gebucht',
    erklaerung:
      'Der offene Betrag steht in einem vermerkten Einzug und wird nicht noch einmal eingezogen. Sicher zugeordnet wird eine Zahlung über die End-to-End-Referenz der Lastschrift (Kontoauszug unter „Rückstände“ einlesen); eine Zahlung ohne Referenz zählt nur, soweit sie nicht für neuere Forderungen sein kann. Bei der Bank prüfen, ob dieser Einzug gelaufen ist. Ist er nicht gelaufen (Datei nie eingereicht, von der Bank abgelehnt, Rücklastschrift), den Posten oben mit „Wieder freigeben“ freigeben. Ein Vermerk, der älter als 8 Wochen ist, steht als „alt, bitte prüfen“ da.',
    stufe: 'warnung',
  },
  KEIN_OFFENER_BETRAG: {
    titel: 'Kein offener Betrag',
    erklaerung:
      'Auf dem Beitragskonto ist nichts offen (Saldo 0 oder Guthaben). Das ist der Normalfall.',
    stufe: 'hinweis',
  },
  NICHT_AKTIV: {
    titel: 'Mitgliedschaft nicht aktiv',
    erklaerung: 'Ausgetreten, gelöscht oder noch nicht eingetreten: es wird nichts eingezogen.',
    stufe: 'hinweis',
  },
  RUHEND_ANGEHOERIGER: {
    titel: 'Ruhende Mandate von Angehörigen',
    erklaerung:
      'Angehörige haben kein eigenes Mandat im Einzug: es ruht, bis sie sich mit eigener Mitgliedschaft abtrennen. Es wird nie eingezogen.',
    stufe: 'hinweis',
  },
};

/** Fixed order: what needs attention first, then the normal cases. */
const REIHENFOLGE: readonly AusschlussGrund[] = [
  'ZAHLART_FEHLT',
  'ZAHLART_KEINE_LASTSCHRIFT',
  'MANDAT_RUECKLASTSCHRIFT',
  'MANDAT_BEENDET',
  'MANDAT_VERFALLEN',
  'KEIN_MANDAT',
  'BANKVERBINDUNG_FEHLT',
  'IBAN_FEHLT',
  'IBAN_UNGUELTIG',
  'MANDATSREFERENZ_FEHLT',
  'MANDATSREFERENZ_UNGUELTIG',
  'MANDATSDATUM_FEHLT',
  'MANDATSDATUM_UNGUELTIG',
  'SCHULDNER_NAME_FEHLT',
  'BETRAG_ZU_HOCH',
  'BEREITS_EINGEREICHT',
  'KEIN_OFFENER_BETRAG',
  'NICHT_AKTIV',
  'RUHEND_ANGEHOERIGER',
];

/** The excluded items grouped by reason (only reasons that occur), each item kept. */
export function ausschlussGruppen(ausgeschlossen: readonly Ausschluss[]): AusschlussGruppe[] {
  const gruppen: AusschlussGruppe[] = [];
  for (const grund of REIHENFOLGE) {
    const eintraege = ausgeschlossen
      .filter((a) => a.grund === grund)
      .sort((a, b) => a.mitgliedsnummer.localeCompare(b.mitgliedsnummer, 'de', { numeric: true }));
    if (eintraege.length === 0) continue;
    gruppen.push({ grund, ...GRUENDE[grund], eintraege });
  }
  return gruppen;
}

export interface BefundAnsicht {
  readonly ebene: 'fehler' | 'hinweis';
  readonly code: string;
  readonly text: string;
  readonly ort: string;
  /** What to do about it, in German. */
  readonly erklaerung: string;
}

const ERKLAERUNG: Readonly<Record<string, string>> = {
  GLAEUBIGER_NAME: 'Unter „Vereinsdaten“ den Namen des Vereins eintragen.',
  GLAEUBIGER_IBAN: 'Unter „Vereinsdaten“ die IBAN des Vereinskontos eintragen oder berichtigen.',
  GLAEUBIGER_BIC: 'Unter „Vereinsdaten“ die BIC prüfen (sie darf auch leer bleiben).',
  GLAEUBIGER_ID: 'Unter „Vereinsdaten“ die Gläubiger-ID eintragen (von der Bundesbank vergeben).',
  AUSFUEHRUNG_VORLAUF:
    'Zwischen Einreichung und Ausführung müssen genug Bankarbeitstage liegen. Ausführungsdatum später wählen oder den Vorschlag übernehmen.',
  AUSFUEHRUNG_KEIN_BANKTAG:
    'Die Ausführung muss auf einen Bankarbeitstag fallen (nicht Wochenende, Feiertag).',
  AUSFUEHRUNG_VERGANGENHEIT: 'Das Ausführungsdatum liegt vor dem Einreichungstag.',
  FRST_MANDAT_ALT:
    'Ein Mandat über 3 Monate alt wird als Erstlastschrift geführt. Prüfen, ob schon eingezogen wurde; Einzüge, die unter „Einzug“ als eingezogen vermerkt wurden, zählen als Folgelastschrift.',
  MANDAT_AELTER_GENOMMEN:
    'Das jüngste Mandat ist ungültig, deshalb wird das ältere genommen. Das ungültige Mandat in der Mitgliedschaft aufräumen.',
  ZAHLART_FEHLT:
    'Zahlart auf der Seite „Ohne Zahlart“ nachtragen (s = SEPA-Lastschrift, b = bar, r = Rechnung). Bis dahin wird keine Datei erzeugt.',
  KEINE_POSTEN: 'Es ist nichts einziehbar.',
  MANDATSREFERENZ_DOPPELT: 'Zwei Posten haben dieselbe Mandatsreferenz: Mandate prüfen.',
  E2E_DOPPELT: 'Zwei Posten haben dieselbe Ende-zu-Ende-ID.',
};

/** Findings with an explanation; errors first, then hints. */
export function befundeAufbereiten(befunde: readonly Befund[]): BefundAnsicht[] {
  const liste = befunde.map<BefundAnsicht>((b) => ({
    ebene: b.ebene,
    code: b.code,
    text: b.text,
    ort: b.ort,
    erklaerung:
      ERKLAERUNG[b.code] ??
      (b.ebene === 'fehler'
        ? 'Dieser Fehler verhindert die Datei. Die Angabe am genannten Ort berichtigen.'
        : 'Nur ein Hinweis: die Datei kann trotzdem erzeugt werden.'),
  }));
  return [
    ...liste.filter((b) => b.ebene === 'fehler'),
    ...liste.filter((b) => b.ebene === 'hinweis'),
  ];
}

export const hatFehler = (befunde: readonly Befund[]): boolean =>
  befunde.some((b) => b.ebene === 'fehler');

/** Club data the file needs but the stock lacks (BIC is optional: IBAN alone is enough in SEPA). */
export function fehlendeVereinsdaten(b: Bestand, tag: Tag): string[] {
  const verein = b.objekte.get('verein');
  const hat = (feld: string): boolean => {
    const w = verein ? wertAm(verein.felder[feld], tag) : null;
    return w !== null && String(w).trim() !== '';
  };
  const fehlt: string[] = [];
  if (!hat('name')) fehlt.push('Name des Vereins');
  if (!hat('glaeubigerId')) fehlt.push('Gläubiger-ID');
  if (!hat('iban')) fehlt.push('IBAN');
  return fehlt;
}

const tagText = (t: string) => `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`;

export interface VerlaufPosten {
  readonly mitgliedschaftId: string;
  readonly mitgliedsnummer: string;
  readonly offenCent: number;
  readonly betrag: string;
  readonly status: string;
  /** Still held back, so it can be released. */
  readonly freigebbar: boolean;
  /** Still held back more than `VERMERK_ALT_TAGE` after the execution day: to be checked at the bank. */
  readonly alt: boolean;
}

export const ALT_HINWEIS = 'alt, bitte prüfen';

export interface VerlaufEinzug {
  readonly id: string;
  readonly ausfuehrungsdatum: Tag;
  readonly titel: string;
  readonly offenCent: number;
  readonly posten: readonly VerlaufPosten[];
}

const nummerVon = (b: Bestand, id: string, tag: Tag): string => {
  const o = b.objekte.get(id);
  return String((o ? wertAm(o.felder.mitgliedsnummer, tag) : null) ?? '');
};

/**
 * The history of noted collections with the state of every item on the day, newest first; items still open
 * on `heute` long after the execution day are marked old.
 */
export function verlaufAufbereiten(b: Bestand, tag: Tag, heute: Tag): VerlaufEinzug[] {
  // the button follows the release check (every payment known), the status the day
  const frei = freigebbarePosten(b);
  return einzugStaende(b, tag).map((e) => {
    const alt = vermerkAlt(e.ausfuehrungsdatum, heute);
    const posten = e.posten
      .map<VerlaufPosten>((p) => {
        const von = p.freigabe?.von ? ` von ${p.freigabe.von}` : '';
        const storniert = p.zahlungStorniert ? ' (Zahlung storniert)' : '';
        const altText = alt && p.offenCent > 0 ? ` – ${ALT_HINWEIS}` : '';
        const status = p.ruecklastschrift
          ? `Rücklastschrift am ${tagText(p.ruecklastschrift)}`
          : p.freigabe
            ? `wieder freigegeben am ${tagText(p.freigabe.am)}${von}`
            : p.offenCent === 0
              ? 'Zahlung gebucht'
              : `noch offen: ${euroText(p.offenCent)}${storniert}${altText}`;
        return {
          mitgliedschaftId: p.mitgliedschaftId,
          mitgliedsnummer: nummerVon(b, p.mitgliedschaftId, tag),
          offenCent: p.offenCent,
          betrag: euroText(p.betragCent),
          status,
          freigebbar: p.offenCent > 0 && frei.has(`${e.id}|${p.mitgliedschaftId}`),
          alt: alt && p.offenCent > 0,
        };
      })
      .sort((x, y) => x.mitgliedsnummer.localeCompare(y.mitgliedsnummer, 'de', { numeric: true }));
    const offenCent = posten.reduce((s, p) => s + p.offenCent, 0);
    const datei = e.dateiname !== '' ? ` (${e.dateiname})` : '';
    const offen =
      offenCent > 0 ? `, noch offen ${euroText(offenCent)}${alt ? ` – ${ALT_HINWEIS}` : ''}` : '';
    return {
      id: e.id,
      ausfuehrungsdatum: e.ausfuehrungsdatum,
      titel: `${tagText(e.ausfuehrungsdatum)}: ${posten.length} Posten, ${euroText(e.summeCent)}${datei}${offen}`,
      offenCent,
      posten,
    };
  });
}

/**
 * What to do after loading the file. A payment booked by hand before the execution day does not settle the
 * note, and a later bank statement would book it a second time: so the payments come from the statement only.
 */
export const NACH_DEM_LADEN =
  'Die Datei bei der Sparkasse einreichen und hier „Als eingezogen vermerken“. Die Zahlungen erst nach der Gutschrift aus dem Kontoauszug unter „Rückstände“ einlesen, nicht vorab von Hand buchen.';

/** `einzug-JJJJ-MM-TT.xml` (the execution day). */
export const einzugDateiname = (ausfuehrungsdatum: Tag): string =>
  `einzug-${ausfuehrungsdatum}.xml`;

/** A lead time in bank days from an input: a whole number 0 to 10, else `undefined`. */
export function vorlaufLesen(eingabe: string): number | undefined {
  const t = eingabe.trim();
  if (!/^\d{1,2}$/.test(t)) return undefined;
  const n = Number(t);
  return n <= 10 ? n : undefined;
}
