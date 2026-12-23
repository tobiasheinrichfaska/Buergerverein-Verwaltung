// From the stock to a direct debit run: which memberships are collected, in what amount,
// with which sequence type — and which are left out, each with its reason (nothing disappears silently).
//
// Rules (owner decision 2026-11-20 brief; the SPG facts checked in the table `tbl_Zahlarten` and in
// the example backup):
// - Only memberships whose payment method (`zahlart` of the membership) is `s` = SEPA direct debit are
//   collected (`l` = old direct debit before SEPA, `b` cash, `r` invoice).
// - An ACTIVE membership without any Zahlart is a blocking error (club decision 2026-11-20 no. 7): it is
//   excluded with `ZAHLART_FEHLT` and a finding of level `fehler`, so the file is not produced until the
//   Zahlart is entered (page „Ohne Zahlart“).
// - The mandate belongs to the membership (`bezug.mitgliedschaftId`). A dependant's own mandate has no
//   membership (dormant until they split off) and is NEVER collected: reason `RUHEND_ANGEHOERIGER`.
// - Amount = open balance of the membership on the day (debits minus payments, `mitgliedDetail`), > 0,
//   less what is noted as collected and not yet booked as paid (`verlauf.ts`, `offeneVermerke`): nothing
//   is collected twice. Nothing left: `BEREITS_EINGEREICHT`; every such case is in `zurueckgehalten`.
// - Sequence type: `RCUR` if the mandate was collected before (history noted in the stock, `verlauf.ts`, or `bisherEingezogen`) or SPG marks it as a
//   follow-up (`folge`); else `FRST`. Without a collection history in the app the SPG mark is trusted.
//   `sequenz` overrides per mandate (OOFF, FNAL).
// - A mandate not used for 36 months expires (SEPA rulebook): `MANDAT_VERFALLEN`. Use = a real direct debit
//   only (GLD-14, owner decision 11): the last noted collection that was not released or returned without a
//   standing payment (`bisherEingezogen`), what the caller passes, or the mandate field `letzteLastschrift`
//   an import may fill; else the mandate day. Transfers, cash and reversed payments do not count.
// - A mandate ended on the page „Mandate“ (field `beendetAm`, decision 8) is passed over like any invalid
//   mandate (`MANDAT_BEENDET`). A mandate marked by a returned debit (field `ruecklastschriftAm`, decision 9)
//   blocks the whole membership (`MANDAT_RUECKLASTSCHRIFT`): no blind second attempt, not by an older
//   mandate either; the claim goes to dunning instead.
// - Every item carries its end-to-end id `BV-<number>-<execution day>[-<n>]`, n = the membership's earlier
//   notes (from the second note on): the note stores it, and a payment or return in the bank statement
//   that carries it is matched to exactly this item (`verlauf.ts`, `ruecklastschrift.ts`).
// - Debtor name (GLD-12, decision 10): an account in the name of someone else or of the partner carries
//   the holder entered at the bank account (required); a joint account the entered holder, else the person.
import { eintrittAm } from '../modell/mitglied';
import { saldoCent } from '../ansichten/mitgliedDetail';
import { istTag, wertAm } from '../modell/eintraege';
import type { Bestand, Objekt, Tag } from '../modell/typen';
import {
  bisherEingezogenMit,
  einzugsverlauf,
  offeneVermerke,
  type OffenerVermerk,
} from './verlauf';
import {
  MAX_BETRAG_CENT,
  SEPA_LAENDER,
  SEQUENZTYPEN,
  einzugPruefen,
  fruehesterAusfuehrungstag,
  ibanPruefen,
  mandatsreferenzPruefen,
  monatePlus,
  sepaText,
  type Befund,
  type Einzug,
  type Glaeubiger,
  type Posten,
  type PruefOptionen,
  type Sammler,
  type Sequenztyp,
} from 'sepa-lastschrift';

export type AusschlussGrund =
  | 'NICHT_AKTIV'
  | 'ZAHLART_FEHLT'
  | 'ZAHLART_KEINE_LASTSCHRIFT'
  | 'KEIN_MANDAT'
  | 'RUHEND_ANGEHOERIGER'
  | 'BANKVERBINDUNG_FEHLT'
  | 'IBAN_FEHLT'
  | 'IBAN_UNGUELTIG'
  | 'MANDATSREFERENZ_FEHLT'
  | 'MANDATSREFERENZ_UNGUELTIG'
  | 'MANDATSDATUM_FEHLT'
  | 'MANDATSDATUM_UNGUELTIG'
  | 'MANDAT_VERFALLEN'
  | 'MANDAT_BEENDET'
  | 'MANDAT_RUECKLASTSCHRIFT'
  | 'SCHULDNER_NAME_FEHLT'
  | 'KEIN_OFFENER_BETRAG'
  | 'BEREITS_EINGEREICHT'
  | 'BETRAG_ZU_HOCH';

export interface Ausschluss {
  readonly grund: AusschlussGrund;
  readonly text: string;
  readonly mitgliedsnummer: string;
  readonly mitgliedschaftId?: string;
  readonly mandatId?: string;
  readonly personId?: string;
}

/** What belongs to a collected item beyond the file (for the page: who, which mandate). */
export interface EinzugZeile {
  readonly mitgliedschaftId: string;
  readonly mandatId: string;
  readonly mitgliedsnummer: string;
  readonly sequenztyp: Sequenztyp;
  readonly posten: Posten;
}

/** A membership whose amount is (partly) held back because of noted, not yet paid collections. */
export interface Zurueckgehalten {
  readonly mitgliedschaftId: string;
  readonly mitgliedsnummer: string;
  /** Noted and not yet paid. */
  readonly zurueckCent: number;
  /** What this run still collects (0 = the membership is left out). */
  readonly einzugCent: number;
  /** A payment for one of the notes was reversed. */
  readonly storniert: boolean;
  readonly vermerke: readonly OffenerVermerk[];
}

export interface EinzugOptionen {
  /** Default: the object `verein` (name, iban, bic, glaeubigerId). */
  readonly glaeubiger?: Glaeubiger;
  /** Day of submission to the bank (default: the day). */
  readonly einreichungAm?: Tag;
  /** Execution day (default: the earliest possible after the submission). */
  readonly ausfuehrungsdatum?: Tag;
  readonly vorlaufBankarbeitstage?: number;
  /** `JJJJ-MM-TTTHH:MM:SS` (default: the day at 00:00:00). */
  readonly erstelltAm?: string;
  readonly nachrichtId?: string;
  /** Mandates (object ids) already collected, with the day of the last collection. */
  readonly bisherEingezogen?: ReadonlyMap<string, Tag>;
  readonly sequenz?: ReadonlyMap<string, Sequenztyp>;
  readonly verwendungszweck?: (info: { mitgliedsnummer: string; name: string }) => string;
}

export interface EinzugErgebnis {
  /** The day whose balances the run collects (its cut-off day); the note stores it. */
  readonly stichtag?: Tag;
  /** `undefined` when nothing is collectable. */
  readonly einzug: Einzug | undefined;
  readonly zeilen: readonly EinzugZeile[];
  readonly ausgeschlossen: readonly Ausschluss[];
  readonly zurueckgehalten: readonly Zurueckgehalten[];
  /** Findings of `einzugPruefen` on the run (errors mean `pain008Erzeugen` would refuse). */
  readonly befunde: readonly Befund[];
}

const text = (o: Objekt | undefined, feld: string, tag: Tag): string => {
  const w = o ? wertAm(o.felder[feld], tag) : null;
  return w === null ? '' : String(w);
};

const deutsch = (t: Tag) => `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`;

const MONATE_OHNE_NUTZUNG = 36;
const REIHENFOLGE: readonly Sequenztyp[] = ['FRST', 'RCUR', 'OOFF', 'FNAL'];

type Gueltig = {
  readonly ok: true;
  readonly referenz: string;
  readonly datum: Tag;
  readonly bank: Objekt;
  /** normalised IBAN */
  readonly iban: string;
};
type Ungueltig = { readonly ok: false; readonly grund: AusschlussGrund; readonly text: string };

/**
 * The run with the creation time of the file and message and batch ids derived from it. Every loaded file
 * gets its own ids: a corrected file of the same day is not refused by the bank as a duplicate.
 */
export function mitErstellzeit(einzug: Einzug, erstelltAm: string): Einzug {
  const nachrichtId = `BV${erstelltAm.replace(/\D/g, '')}`;
  return {
    ...einzug,
    nachrichtId,
    erstelltAm,
    sammler: einzug.sammler.map((s) => ({
      ...s,
      zahlungsinfoId: `${nachrichtId}-${s.sequenztyp}`,
    })),
  };
}

/**
 * NEU-A: a day the page „Einzug“ may hand to the bank calendar. A half-typed year („0002-01-01“) is a real
 * day, but the calendar of `sepa-lastschrift` throws on years before 100; a collection before 1900 is
 * meaningless anyway.
 */
export function einzugTagOk(t: string): boolean {
  return istTag(t) && Number(t.slice(0, 4)) >= 1900;
}

/** The earliest execution day for a submission on `stichtag`, or '' while the input is not usable. */
export function ausfuehrungVorschlag(stichtag: string, vorlauf: number | undefined): string {
  if (!einzugTagOk(stichtag) || vorlauf === undefined) return '';
  try {
    return fruehesterAusfuehrungstag(stichtag, vorlauf);
  } catch {
    return '';
  }
}

/**
 * The debtor name of the file and the advance notice (GLD-12, owner decision 10): an account of someone
 * else or of the partner carries the holder entered at the bank account, nothing else (empty = missing); a
 * joint account the entered holder, else the person; else the person of the bank account.
 */
export function schuldnerName(bank: Objekt, halter: Objekt | undefined, tag: Tag): string {
  const lautet = text(bank, 'lautetAuf', tag);
  const eingetragen = text(bank, 'kontoinhaberName', tag).trim();
  const person = [text(halter, 'vorname', tag), text(halter, 'nachname', tag)]
    .filter(Boolean)
    .join(' ');
  if (lautet === 'anderer' || lautet === 'Partner') return eingetragen;
  if (lautet === 'Mitglied und Partner' && eingetragen !== '') return eingetragen;
  return person;
}

interface MandatKontext {
  readonly b: Bestand;
  readonly tag: Tag;
  readonly ausfuehrung: Tag;
  /** Mandate id → day of its last real direct debit. */
  readonly bisher: ReadonlyMap<string, Tag>;
}

const fehl = (grund: AusschlussGrund, meldung: string): Ungueltig => ({
  ok: false,
  grund,
  text: meldung,
});

/** Is the mandate marked by a returned debit (`ruecklastschriftAm` a day; lifting writes '')? */
export function ruecklastschriftMarke(mandat: Objekt, tag: Tag): Tag | undefined {
  const w = text(mandat, 'ruecklastschriftAm', tag);
  return istTag(w) ? w : undefined;
}

/** The day from which the mandate is ended (page „Mandate“), if it is. */
export function mandatBeendetAb(mandat: Objekt, tag: Tag): Tag | undefined {
  const w = text(mandat, 'beendetAm', tag);
  return istTag(w) ? w : undefined;
}

/** A mandate marked by a returned debit and not ended by the day: it blocks its membership's collection. */
const sperrt = (mandat: Objekt, tag: Tag): boolean => {
  const beendet = mandatBeendetAb(mandat, tag);
  return (
    ruecklastschriftMarke(mandat, tag) !== undefined && !(beendet !== undefined && beendet <= tag)
  );
};

/**
 * Last use of a mandate (GLD-14): the latest of the mandate day, the last real direct debit noted in the
 * stock or passed by the caller (`bisher`), and the field `letzteLastschrift` an import may deliver (the day
 * of the last direct debit the source program knows). Payment bookings never count.
 */
export function letzteNutzung(mandat: Objekt, bisher: ReadonlyMap<string, Tag>, tag: Tag): Tag {
  let nutzung = text(mandat, 'datum', tag);
  const importiert = text(mandat, 'letzteLastschrift', tag);
  if (istTag(importiert) && importiert <= tag && importiert > nutzung) nutzung = importiert;
  const zuletzt = bisher.get(mandat.id);
  if (zuletzt !== undefined && zuletzt > nutzung) nutzung = zuletzt;
  return nutzung;
}

/** May the mandate still be named on the day: not ended, not marked by a returned debit, not expired? */
export function mandatNutzbar(mandat: Objekt, bisher: ReadonlyMap<string, Tag>, tag: Tag): boolean {
  const beendet = mandatBeendetAb(mandat, tag);
  return (
    !(beendet !== undefined && beendet <= tag) &&
    ruecklastschriftMarke(mandat, tag) === undefined &&
    letzteNutzung(mandat, bisher, tag) >= monatePlus(tag, -MONATE_OHNE_NUTZUNG)
  );
}

/** The checks of one mandate for a collection executed on `k.ausfuehrung`. */
function mandatPruefen(k: MandatKontext, mandat: Objekt): Gueltig | Ungueltig {
  const { b, tag, ausfuehrung } = k;
  const referenz = text(mandat, 'referenz', tag).trim();
  if (referenz === '') return fehl('MANDATSREFERENZ_FEHLT', 'Die Mandatsreferenz fehlt.');
  const rp = mandatsreferenzPruefen(referenz);
  if (!rp.ok) return fehl('MANDATSREFERENZ_UNGUELTIG', rp.meldung ?? 'Mandatsreferenz ungültig.');
  const beendet = mandatBeendetAb(mandat, tag);
  if (beendet !== undefined && beendet <= ausfuehrung)
    return fehl('MANDAT_BEENDET', `Das Mandat ${referenz} ist beendet (ab ${deutsch(beendet)}).`);
  const datum = text(mandat, 'datum', tag);
  if (datum === '') return fehl('MANDATSDATUM_FEHLT', 'Das Mandatsdatum fehlt.');
  if (!istTag(datum) || datum > ausfuehrung) {
    return fehl(
      'MANDATSDATUM_UNGUELTIG',
      `Das Mandatsdatum ${datum} ist kein gültiger Tag oder liegt nach dem Ausführungsdatum.`,
    );
  }
  const bank = b.objekte.get(mandat.bezug.bankverbindungId ?? '');
  if (!bank) return fehl('BANKVERBINDUNG_FEHLT', 'Dem Mandat ist keine Bankverbindung zugeordnet.');
  const iban = text(bank, 'iban', tag);
  if (iban === '') return fehl('IBAN_FEHLT', 'Die Bankverbindung hat keine IBAN.');
  const ip = ibanPruefen(iban);
  const ibanNorm = ip.normalisiert ?? iban;
  if (!ip.ok || !SEPA_LAENDER.has(ibanNorm.slice(0, 2))) {
    return fehl(
      'IBAN_UNGUELTIG',
      ip.ok ? 'Die IBAN liegt nicht im SEPA-Raum.' : (ip.meldung ?? 'IBAN ungültig.'),
    );
  }
  const nutzung = letzteNutzung(mandat, k.bisher, tag);
  if (nutzung < monatePlus(tag, -MONATE_OHNE_NUTZUNG)) {
    return fehl(
      'MANDAT_VERFALLEN',
      `Das Mandat wurde seit ${nutzung} nicht genutzt (mehr als ${MONATE_OHNE_NUTZUNG} Monate): neues Mandat nötig.`,
    );
  }
  return { ok: true, referenz, datum, bank, iban: ibanNorm };
}

const mandateVon = (b: Bestand, mitgliedschaftId: string, tag: Tag): Objekt[] =>
  [...b.objekte.values()]
    .filter((o) => o.art === 'mandat' && o.bezug.mitgliedschaftId === mitgliedschaftId)
    .sort((x, y) => text(y, 'datum', tag).localeCompare(text(x, 'datum', tag)));

/** Who the account of a collection belongs to, and the debtor name the file would carry ('' = unusable). */
function schuldner(b: Bestand, m: Objekt, bank: Objekt, tag: Tag) {
  const halterId = bank.bezug.personId ?? text(m, 'zahlerPersonId', tag);
  const zahlerId = m.felder.zahlerPersonId ? text(m, 'zahlerPersonId', tag) : halterId;
  const halter = b.objekte.get(halterId) ?? b.objekte.get(zahlerId);
  const name = schuldnerName(bank, halter, tag);
  return { halter, name: sepaText(name, 70).text === '' ? '' : name };
}

/**
 * GLD-5 (owner decision 8): can the membership be collected by direct debit on the day — active, Zahlart
 * `s`, no mandate marked by a returned debit, one mandate that passes every check (not ended, not
 * expired, IBAN, reference) and a debtor name for the youngest such one (the run takes it and no older one)?
 * Dunning asks this instead of „has any mandate“: whoever cannot be collected is dunned.
 */
export function einziehbarAm(b: Bestand, mitgliedschaftId: string, tag: Tag): boolean {
  const m = b.objekte.get(mitgliedschaftId);
  if (!m || m.art !== 'mitgliedschaft') return false;
  const eintritt = eintrittAm(m, tag);
  const austritt = text(m, 'austritt', tag);
  if (
    text(m, 'geloescht', tag) !== '' ||
    (eintritt !== '' && eintritt > tag) ||
    (austritt !== '' && austritt < tag) ||
    text(m, 'zahlart', tag).trim() !== 's'
  )
    return false;
  const mandate = mandateVon(b, mitgliedschaftId, tag);
  if (mandate.some((x) => sperrt(x, tag))) return false;
  const k: MandatKontext = { b, tag, ausfuehrung: tag, bisher: bisherEingezogenMit(b) };
  const gueltig = mandate.map((x) => mandatPruefen(k, x)).find((r): r is Gueltig => r.ok);
  return gueltig !== undefined && schuldner(b, m, gueltig.bank, tag).name !== '';
}

/** The end-to-end id of an item: `BV-<number>-<YYYYMMDD>`, from the n-th note on `-<n>` (n ≥ 1). */
export function endeZuEndeId(nummer: string, ausfuehrung: Tag, n: number): string {
  const datumKurz = ausfuehrung.replace(/-/g, '');
  const zusatz = n > 0 ? `-${n}` : '';
  const platz = 35 - 'BV-'.length - 1 - datumKurz.length - zusatz.length;
  return `BV-${sepaText(nummer, platz).text}-${datumKurz}${zusatz}`;
}

export function einzugAusBestand(b: Bestand, tag: Tag, opt: EinzugOptionen = {}): EinzugErgebnis {
  const alle = [...b.objekte.values()];
  const alleBuchungen = alle.filter((o) => o.art === 'kontobuchung');
  // collections noted in the stock plus what the caller knows
  const bisher = bisherEingezogenMit(b, opt.bisherEingezogen);
  const vermerkt = offeneVermerke(b, tag);
  const zurueckgehalten: Zurueckgehalten[] = [];
  const verein = b.objekte.get('verein');
  const glaeubiger: Glaeubiger = opt.glaeubiger ?? {
    name: text(verein, 'name', tag),
    iban: text(verein, 'iban', tag),
    ...(text(verein, 'bic', tag) === '' ? {} : { bic: text(verein, 'bic', tag) }),
    glaeubigerId: text(verein, 'glaeubigerId', tag),
  };
  const einreichung = opt.einreichungAm ?? tag;
  const pruefOpt: PruefOptionen = {
    heute: einreichung,
    ...(opt.vorlaufBankarbeitstage === undefined
      ? {}
      : { vorlaufBankarbeitstage: opt.vorlaufBankarbeitstage }),
  };
  const ausfuehrung =
    opt.ausfuehrungsdatum ?? fruehesterAusfuehrungstag(einreichung, opt.vorlaufBankarbeitstage);
  const ausgeschlossen: Ausschluss[] = [];
  const zeilen: EinzugZeile[] = [];
  const aus = (a: Ausschluss) => ausgeschlossen.push(a);
  const hinweise: Befund[] = [];
  const vorDreiMonaten = monatePlus(tag, -3);

  const mk: MandatKontext = { b, tag, ausfuehrung, bisher };
  const verlauf = einzugsverlauf(b);

  const mitgliedschaften = alle
    .filter((o) => o.art === 'mitgliedschaft')
    .sort((x, y) => text(x, 'mitgliedsnummer', tag).localeCompare(text(y, 'mitgliedsnummer', tag)));

  for (const m of mitgliedschaften) {
    const nummer = text(m, 'mitgliedsnummer', tag);
    const mandate = mandateVon(b, m.id, tag);
    const zahlart = text(m, 'zahlart', tag).trim();
    const eintritt = eintrittAm(m, tag);
    const austritt = text(m, 'austritt', tag);
    const aktiv = !(
      text(m, 'geloescht', tag) !== '' ||
      (eintritt !== '' && eintritt > tag) ||
      (austritt !== '' && austritt < tag)
    );
    // not a direct debit member at all (an inactive one without Zahlart is no concern either)
    if (mandate.length === 0 && zahlart !== 's' && !(zahlart === '' && aktiv)) continue;
    const basis = {
      mitgliedsnummer: nummer,
      mitgliedschaftId: m.id,
      ...(mandate[0] ? { mandatId: mandate[0].id } : {}),
    };

    if (!aktiv) {
      aus({
        ...basis,
        grund: 'NICHT_AKTIV',
        text: 'Die Mitgliedschaft ist am Tag nicht aktiv (ausgetreten, gelöscht oder noch nicht eingetreten).',
      });
      continue;
    }
    if (zahlart === '') {
      aus({ ...basis, grund: 'ZAHLART_FEHLT', text: 'Zahlart fehlt – bitte nachtragen.' });
      hinweise.push({
        ebene: 'fehler',
        code: 'ZAHLART_FEHLT',
        text: `Zahlart fehlt – bitte nachtragen (Mitgliedsnummer ${nummer}).`,
        ort: `mitgliedsnummer ${nummer}`,
      });
      continue;
    }
    if (zahlart !== 's') {
      aus({
        ...basis,
        grund: 'ZAHLART_KEINE_LASTSCHRIFT',
        text: `Zahlart „${zahlart}“ statt „s“ (SEPA-Lastschrift), das Mandat wird nicht genutzt.`,
      });
      continue;
    }
    const mandat0 = mandate[0];
    if (!mandat0) {
      aus({
        ...basis,
        grund: 'KEIN_MANDAT',
        text: 'Zahlart Lastschrift, aber kein Mandat vorhanden.',
      });
      continue;
    }
    // a returned debit on any mandate: no blind second attempt (decision 9), the claim goes to dunning
    const markiert = mandate.find((x) => sperrt(x, ausfuehrung));
    if (markiert) {
      aus({
        ...basis,
        mandatId: markiert.id,
        grund: 'MANDAT_RUECKLASTSCHRIFT',
        text: `Rücklastschrift am ${deutsch(ruecklastschriftMarke(markiert, tag) as Tag)}: das Mandat ist markiert, es wird nicht erneut eingezogen.`,
      });
      continue;
    }
    // the youngest valid mandate counts; an invalid younger one is passed over with a Hinweis
    let gewaehlt: { readonly mandat: Objekt; readonly gueltig: Gueltig } | undefined;
    let ersterFehler: Ungueltig | undefined;
    for (const kandidat of mandate) {
      const r = mandatPruefen(mk, kandidat);
      if (r.ok) {
        gewaehlt = { mandat: kandidat, gueltig: r };
        break;
      }
      if (!ersterFehler) ersterFehler = r;
    }
    if (!gewaehlt) {
      if (ersterFehler) aus({ ...basis, grund: ersterFehler.grund, text: ersterFehler.text });
      continue;
    }
    const mandat = gewaehlt.mandat;
    const { referenz, datum, bank, iban: ibanNorm } = gewaehlt.gueltig;
    if (mandat.id !== mandat0.id && ersterFehler) {
      hinweise.push({
        ebene: 'hinweis',
        code: 'MANDAT_AELTER_GENOMMEN',
        text: `Das jüngste Mandat der Mitgliedsnummer ${nummer} ist ungültig (${ersterFehler.text}); es wird das ältere Mandat mit der Referenz ${referenz} genommen.`,
        ort: `mitgliedsnummer ${nummer}`,
      });
    }
    const mb = { ...basis, mandatId: mandat.id };

    const { halter, name } = schuldner(b, m, bank, tag);
    if (name === '') {
      const lautet = text(bank, 'lautetAuf', tag);
      aus({
        ...mb,
        ...(halter ? { personId: halter.id } : {}),
        grund: 'SCHULDNER_NAME_FEHLT',
        text:
          lautet === 'anderer' || lautet === 'Partner'
            ? `Das Konto lautet auf ${lautet === 'Partner' ? 'den Partner' : 'einen anderen'}, sein Name fehlt („Name des Kontoinhabers“ bei der Bankverbindung).`
            : 'Der Name des Kontoinhabers fehlt.',
      });
      continue;
    }
    // the balance of the membership's own fee account (the payer need not be a participant)
    const saldo = saldoCent(
      alleBuchungen.filter((o) => o.bezug.mitgliedschaftId === m.id),
      tag,
    );
    if (saldo <= 0) {
      aus({
        ...mb,
        grund: 'KEIN_OFFENER_BETRAG',
        text: 'Es ist kein Betrag offen (Saldo 0 oder Guthaben).',
      });
      continue;
    }
    const vermerke = vermerkt.get(m.id) ?? [];
    const zurueckCent = vermerke.reduce((s, v) => s + v.offenCent, 0);
    const betrag = Math.max(0, saldo - zurueckCent);
    if (zurueckCent > 0) {
      const storniert = vermerke.some((v) => v.zahlungStorniert);
      zurueckgehalten.push({
        mitgliedschaftId: m.id,
        mitgliedsnummer: nummer,
        zurueckCent,
        einzugCent: betrag,
        storniert,
        vermerke,
      });
      if (betrag === 0) {
        const tage = [...new Set(vermerke.map((v) => deutsch(v.ausfuehrungsdatum)))].join(', ');
        const zusatz = storniert ? ' (eine Zahlung wurde storniert)' : '';
        aus({
          ...mb,
          grund: 'BEREITS_EINGEREICHT',
          text: `Einzug vom ${tage} als eingezogen vermerkt, Zahlung noch nicht gebucht${zusatz}.`,
        });
        continue;
      }
    }
    if (betrag > MAX_BETRAG_CENT) {
      aus({
        ...mb,
        grund: 'BETRAG_ZU_HOCH',
        text: 'Der offene Betrag übersteigt 999 999 999,99 €.',
      });
      continue;
    }

    const folge = text(mandat, 'folge', tag);
    const sequenz: Sequenztyp =
      opt.sequenz?.get(mandat.id) ?? (bisher.has(mandat.id) || folge === 'folge' ? 'RCUR' : 'FRST');
    if (sequenz === 'FRST' && !opt.sequenz?.has(mandat.id) && datum < vorDreiMonaten) {
      hinweise.push({
        ebene: 'hinweis',
        code: 'FRST_MANDAT_ALT',
        text: 'Erstlastschrift (FRST) für ein Mandat, das älter als 3 Monate ist – bitte prüfen, ob schon eingezogen wurde',
        ort: `mitgliedsnummer ${nummer}`,
      });
    }
    const zweck = (opt.verwendungszweck ?? ((i) => `Mitgliedsbeitrag ${i.mitgliedsnummer}`))({
      mitgliedsnummer: nummer,
      name,
    });
    zeilen.push({
      mitgliedschaftId: m.id,
      mandatId: mandat.id,
      mitgliedsnummer: nummer,
      sequenztyp: sequenz,
      posten: {
        betragCent: betrag,
        mandatsreferenz: referenz,
        mandatsdatum: datum,
        schuldnerName: name,
        schuldnerIban: ibanNorm,
        ...(text(bank, 'bic', tag) === '' ? {} : { schuldnerBic: text(bank, 'bic', tag) }),
        verwendungszweck: zweck,
        endeZuEndeId: endeZuEndeId(
          nummer,
          ausfuehrung,
          verlauf.filter((e) => e.posten.some((p) => p.mitgliedschaftId === m.id)).length,
        ),
      },
    });
  }

  // dormant mandates of dependants: listed, never collected
  for (const o of alle) {
    if (o.art !== 'mandat') continue;
    const mid = o.bezug.mitgliedschaftId;
    if (mid !== undefined && b.objekte.get(mid)?.art === 'mitgliedschaft') continue;
    const p = b.objekte.get(o.bezug.personId ?? '');
    aus({
      mitgliedsnummer: p?.bezug.spgMitgliedId ?? '',
      mandatId: o.id,
      ...(p ? { personId: p.id } : {}),
      grund: 'RUHEND_ANGEHOERIGER',
      text:
        mid === undefined
          ? 'Mandat eines Angehörigen ohne eigene Mitgliedschaft: ruht, es wird nicht eingezogen.'
          : 'Das Mandat verweist auf eine Mitgliedschaft, die es nicht gibt: es wird nicht eingezogen.',
    });
  }

  const erstelltAm = opt.erstelltAm ?? `${tag}T00:00:00`;
  const nachrichtId = opt.nachrichtId ?? `BV${erstelltAm.replace(/\D/g, '')}`;
  const sammler: Sammler[] = [];
  for (const seq of REIHENFOLGE) {
    if (!SEQUENZTYPEN.includes(seq)) continue;
    const z = zeilen.filter((x) => x.sequenztyp === seq);
    if (z.length === 0) continue;
    sammler.push({
      zahlungsinfoId: `${nachrichtId}-${seq}`,
      ausfuehrungsdatum: ausfuehrung,
      sequenztyp: seq,
      posten: z.map((x) => x.posten),
    });
  }
  const einzug: Einzug | undefined =
    sammler.length === 0
      ? undefined
      : {
          nachrichtId,
          erstelltAm,
          glaeubiger,
          sammler,
          // the file is checked later with the same options as the run was (lead time, submission day)
          pruefOptionen: {
            einreichungAm: einreichung,
            ...(opt.vorlaufBankarbeitstage === undefined
              ? {}
              : { vorlaufBankarbeitstage: opt.vorlaufBankarbeitstage }),
          },
        };
  return {
    stichtag: tag,
    einzug,
    zeilen,
    ausgeschlossen,
    zurueckgehalten,
    befunde: [...(einzug ? einzugPruefen(einzug, pruefOpt) : []), ...hinweise],
  };
}
