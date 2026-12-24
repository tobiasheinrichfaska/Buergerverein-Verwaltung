// SEPA mandates page (read only): one row per mandate with its state, counters, search and filter, and the
// warnings „Zahlart s ohne Mandat“ / „Mandat bei Zahlart ≠ s“. The 36-month rule and the „last use“ mirror
// `src/logic/lastschrift/einzug.ts` (the last real direct debit, GLD-14, else the mandate day; the caller
// may pass the days of the last collections it knows). Ended mandates and mandates marked by a returned
// debit (owner decisions 8 and 9) have a state of their own.
import { eintrittAm } from '../modell/mitglied';
import { monatePlus } from 'sepa-lastschrift';
import { ibanMaskieren } from '../datenschutz/auskunft';
import { wertAm } from '../modell/eintraege';
import type { Bestand, Objekt, Tag } from '../modell/typen';
import { letzteNutzung, mandatBeendetAb, ruecklastschriftMarke } from '../lastschrift/einzug';
import { bisherEingezogenMit } from '../lastschrift/verlauf';
import { normalisieren } from './dubletten';

export type MandatStatus =
  | 'aktiv'
  | 'ruecklastschrift'
  | 'beendet'
  | 'ruht'
  | 'verfallen'
  | 'ohneIban'
  | 'ohneMitgliedschaft';

export const MANDAT_STATUS: Readonly<Record<MandatStatus, string>> = {
  aktiv: 'Aktiv',
  ruecklastschrift: 'Rücklastschrift (markiert, wird nicht eingezogen)',
  beendet: 'Beendet',
  ruht: 'Ruht (Angehörige/r ohne eigene Mitgliedschaft)',
  verfallen: 'Verfallen (neu einholen)',
  ohneIban: 'Ohne IBAN',
  ohneMitgliedschaft: 'Ohne Mitgliedschaft',
};

export const MONATE_OHNE_NUTZUNG = 36;

export interface MandatZeile {
  readonly mandatId: string;
  readonly mitgliedsnummer: string;
  readonly zahlerName: string;
  /** Person to open (payer / holder), if known. */
  readonly personId?: string;
  readonly referenz: string;
  readonly datum: string;
  /** Normalised as stored; masked when asked. */
  readonly iban: string;
  readonly sequenz: 'erst' | 'folge';
  /** Last real direct debit, else the mandate day; empty without a mandate day. */
  readonly letzteNutzung: string;
  /** Day of the returned debit the mandate is marked with. */
  readonly ruecklastschriftAm?: string;
  /** Day from which the mandate is ended. */
  readonly beendetAm?: string;
  readonly status: MandatStatus;
}

export interface MandatOptionen {
  readonly ibanMaskiert?: boolean;
  /** Mandate id → day of the last collection the caller knows (added to the history noted in the stock). */
  readonly bisherEingezogen?: ReadonlyMap<string, Tag>;
}

const text = (o: Objekt | undefined, feld: string, tag: Tag): string => {
  const w = o ? wertAm(o.felder[feld], tag) : null;
  return w === null || w === undefined ? '' : String(w);
};

const personName = (p: Objekt | undefined, tag: Tag): string =>
  [text(p, 'vorname', tag), text(p, 'nachname', tag)].filter(Boolean).join(' ');

/** Rows of all mandates on a day, sorted by member number, then reference. */
export function mandateListe(b: Bestand, tag: Tag, opt: MandatOptionen = {}): MandatZeile[] {
  const alle = [...b.objekte.values()];
  const grenze = monatePlus(tag, -MONATE_OHNE_NUTZUNG);
  const bisher = bisherEingezogenMit(b, opt.bisherEingezogen);
  const zeilen: MandatZeile[] = [];
  for (const m of alle) {
    if (m.art !== 'mandat') continue;
    const mid = m.bezug.mitgliedschaftId;
    const mitglied = mid === undefined ? undefined : b.objekte.get(mid);
    const hatMitgliedschaft = mitglied?.art === 'mitgliedschaft';
    const bank = b.objekte.get(m.bezug.bankverbindungId ?? '');
    const iban = text(bank, 'iban', tag).replace(/\s+/g, '');
    const datum = text(m, 'datum', tag);
    const nutzung = letzteNutzung(m, bisher, tag);

    const person = b.objekte.get(m.bezug.personId ?? '');
    const halterId = hatMitgliedschaft
      ? text(mitglied, 'zahlerPersonId', tag) || (bank?.bezug.personId ?? '')
      : (m.bezug.personId ?? bank?.bezug.personId ?? '');
    const halter = b.objekte.get(halterId) ?? person;

    const marke = ruecklastschriftMarke(m, tag);
    const beendet = mandatBeendetAb(m, tag);
    let status: MandatStatus;
    if (mid === undefined) status = 'ruht';
    else if (beendet !== undefined && beendet <= tag) status = 'beendet';
    else if (marke !== undefined) status = 'ruecklastschrift';
    else if (!hatMitgliedschaft) status = 'ohneMitgliedschaft';
    else if (iban === '') status = 'ohneIban';
    else if (nutzung !== '' && nutzung < grenze) status = 'verfallen';
    else status = 'aktiv';

    zeilen.push({
      mandatId: m.id,
      mitgliedsnummer: hatMitgliedschaft
        ? text(mitglied, 'mitgliedsnummer', tag)
        : (halter?.bezug.spgMitgliedId ?? ''),
      zahlerName: personName(halter, tag),
      ...(halter ? { personId: halter.id } : {}),
      referenz: text(m, 'referenz', tag),
      datum,
      iban: opt.ibanMaskiert === true && iban !== '' ? ibanMaskieren(iban) : iban,
      sequenz: text(m, 'folge', tag) === 'folge' || bisher.has(m.id) ? 'folge' : 'erst',
      letzteNutzung: nutzung,
      ...(marke !== undefined ? { ruecklastschriftAm: marke } : {}),
      ...(beendet !== undefined ? { beendetAm: beendet } : {}),
      status,
    });
  }
  return zeilen.sort(
    (x, y) =>
      x.mitgliedsnummer.localeCompare(y.mitgliedsnummer, 'de', { numeric: true }) ||
      x.referenz.localeCompare(y.referenz),
  );
}

/** Count per state (every state present, also with 0). */
export function mandateZaehler(zeilen: readonly MandatZeile[]): Record<MandatStatus, number> {
  const z: Record<MandatStatus, number> = {
    aktiv: 0,
    ruecklastschrift: 0,
    beendet: 0,
    ruht: 0,
    verfallen: 0,
    ohneIban: 0,
    ohneMitgliedschaft: 0,
  };
  for (const r of zeilen) z[r.status] += 1;
  return z;
}

/** Search (case, umlauts ignored) in number, name, reference and IBAN; optional filter by state. */
export function mandateFiltern(
  zeilen: readonly MandatZeile[],
  suche: string,
  status?: MandatStatus,
): MandatZeile[] {
  const q = normalisieren(suche);
  return zeilen.filter(
    (z) =>
      (status === undefined || z.status === status) &&
      (q === '' ||
        normalisieren([z.mitgliedsnummer, z.zahlerName, z.referenz, z.iban].join(' ')).includes(q)),
  );
}

export interface MandatWarnung {
  readonly mitgliedschaftId: string;
  readonly mitgliedsnummer: string;
  readonly name: string;
  readonly personId?: string;
  readonly zahlart: string;
}

/** Active memberships by payment method: `s` without any mandate, and a mandate although not `s`. */
export function mandateWarnungen(
  b: Bestand,
  tag: Tag,
): { readonly ohneMandat: MandatWarnung[]; readonly mandatNichtGenutzt: MandatWarnung[] } {
  const alle = [...b.objekte.values()];
  const mitMandat = new Set(
    alle.filter((o) => o.art === 'mandat').map((o) => o.bezug.mitgliedschaftId ?? ''),
  );
  const ohneMandat: MandatWarnung[] = [];
  const mandatNichtGenutzt: MandatWarnung[] = [];
  for (const m of alle) {
    if (m.art !== 'mitgliedschaft') continue;
    const eintritt = eintrittAm(m, tag);
    const austritt = text(m, 'austritt', tag);
    if (
      text(m, 'geloescht', tag) !== '' ||
      (eintritt !== '' && eintritt > tag) ||
      (austritt !== '' && austritt < tag)
    )
      continue;
    const zahlart = text(m, 'zahlart', tag);
    const hat = mitMandat.has(m.id);
    if ((zahlart === 's') === hat) continue;
    const zahler = b.objekte.get(text(m, 'zahlerPersonId', tag));
    const w: MandatWarnung = {
      mitgliedschaftId: m.id,
      mitgliedsnummer: text(m, 'mitgliedsnummer', tag),
      name: personName(zahler, tag),
      ...(zahler ? { personId: zahler.id } : {}),
      zahlart,
    };
    (hat ? mandatNichtGenutzt : ohneMandat).push(w);
  }
  const ord = (x: MandatWarnung, y: MandatWarnung) =>
    x.mitgliedsnummer.localeCompare(y.mitgliedsnummer, 'de', { numeric: true });
  return { ohneMandat: ohneMandat.sort(ord), mandatNichtGenutzt: mandatNichtGenutzt.sort(ord) };
}
