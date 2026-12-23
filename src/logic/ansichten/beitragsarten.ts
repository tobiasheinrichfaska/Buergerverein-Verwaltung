// View for „Beiträge › Beitragsarten“: per fee type code, name, rate on a day, rate history, number of
// assignments in force and the yearly sum (Soll) of those assignments. Amounts are euro (see
// `modell/beitraege.ts`); sums are exact (cents).
import { eintrittAm } from '../modell/mitglied';
import { beendetAm, geplantesEnde, inCent, inKraftAm, SATZ_FELD } from '../modell/beitraege';
import { wertAm } from '../modell/eintraege';
import type { Bestand, Objekt, Quelle, Tag } from '../modell/typen';

export interface Satzzeile {
  /** Euro per year; `null` = no amount known. */
  readonly betrag: number | null;
  readonly ab?: Tag;
  readonly bis?: Tag;
  readonly erfasstAm: string;
  readonly quelle: Quelle;
}

export interface BeitragsartZeile {
  readonly id: string;
  readonly code: string;
  readonly bezeichnung: string;
  readonly familie: boolean;
  /** Rate on the day in euro per year; `null` = none applies (e.g. before the first rate). */
  readonly satz: number | null;
  readonly satzverlauf: readonly Satzzeile[];
  /** The fee type is in force on the day. */
  readonly inKraft: boolean;
  /** The last day in force already entered (still in force on the day), browser finding 5. */
  readonly endetAm?: Tag;
  /** Assignments in force on the day. */
  readonly anzahl: number;
  /** Yearly sum (Soll) of those assignments in cents. */
  readonly jahressummeCent: number;
}

export interface Beitragsarten {
  readonly zeilen: readonly BeitragsartZeile[];
  readonly gesamtAnzahl: number;
  readonly gesamtJahressummeCent: number;
}

const zahl = (w: unknown): number | null =>
  typeof w === 'number' && Number.isFinite(w) ? w : null;

/** The membership is active on the day: entered (or unknown), not left, not deleted. */
export function mitgliedschaftAktivAm(b: Bestand, id: string, tag: Tag): boolean {
  const m = b.objekte.get(id);
  const text = (feld: string) => {
    const w = m ? wertAm(m.felder[feld], tag) : null;
    return w === null ? '' : String(w);
  };
  if (m === undefined || m.art !== 'mitgliedschaft') return false;
  const eintritt = eintrittAm(m, tag);
  return (
    text('geloescht') === '' &&
    (eintritt === '' || eintritt <= tag) &&
    (text('austritt') === '' || text('austritt') >= tag)
  );
}

/**
 * Only assignments that count on the day: in force, begun, and of a membership that is active then
 * (entered, not left, not deleted) — a member who has left no longer adds to the Soll.
 */
export function zaehlendeZuordnungen(b: Bestand, tag: Tag): Objekt[] {
  const aktiv = new Map<string, boolean>();
  const mitgliedschaftAktiv = (id: string): boolean => {
    const bekannt = aktiv.get(id);
    if (bekannt !== undefined) return bekannt;
    const ok = mitgliedschaftAktivAm(b, id, tag);
    aktiv.set(id, ok);
    return ok;
  };
  return [...b.objekte.values()].filter((o) => {
    if (o.art !== 'beitragszuordnung' || !inKraftAm(o, tag)) return false;
    const seit = wertAm(o.felder.seit, tag);
    if (typeof seit === 'string' && seit > tag) return false;
    return mitgliedschaftAktiv(o.bezug.mitgliedschaftId ?? '');
  });
}

/** The yearly rate of a fee type on the day in euro, `null` = none applies. */
export const satzAm = (art: Objekt, tag: Tag): number | null =>
  zahl(wertAm(art.felder[SATZ_FELD], tag));

const endeVon = (a: Objekt, tag: Tag): { endetAm?: Tag } => {
  const e = geplantesEnde(a, tag);
  return e === undefined ? {} : { endetAm: e };
};

export function beitragsarten(b: Bestand, tag: Tag): Beitragsarten {
  const arten = [...b.objekte.values()].filter((o) => o.art === 'beitragsart');
  const zuordnungen = zaehlendeZuordnungen(b, tag);
  const zeilen = arten.map((a): BeitragsartZeile => {
    const satz = zahl(wertAm(a.felder[SATZ_FELD], tag));
    // an ended fee type is not charged any more, so its assignments add nothing
    const eigene = beendetAm(a, tag)
      ? []
      : zuordnungen.filter((z) => z.bezug.beitragsartId === a.id);
    const verlauf = [...(a.felder[SATZ_FELD] ?? [])]
      .map((e): Satzzeile => ({
        betrag: zahl(e.wert),
        erfasstAm: e.erfasstAm,
        quelle: e.quelle,
        ...(e.gueltigAb !== undefined ? { ab: e.gueltigAb } : {}),
        ...(e.gueltigBis !== undefined ? { bis: e.gueltigBis } : {}),
      }))
      .sort(
        (x, y) => (x.ab ?? '').localeCompare(y.ab ?? '') || x.erfasstAm.localeCompare(y.erfasstAm),
      );
    return {
      id: a.id,
      code: a.bezug.code ?? '',
      bezeichnung: String(wertAm(a.felder.bezeichnung, tag) ?? ''),
      familie: wertAm(a.felder.familie, tag) === true,
      satz,
      satzverlauf: verlauf,
      inKraft: inKraftAm(a, tag),
      ...endeVon(a, tag),
      anzahl: eigene.length,
      jahressummeCent: satz === null ? 0 : eigene.length * inCent(satz),
    };
  });
  zeilen.sort(
    (x, y) => x.code.localeCompare(y.code, 'de', { numeric: true }) || x.id.localeCompare(y.id),
  );
  return {
    zeilen,
    gesamtAnzahl: zeilen.reduce((s, z) => s + z.anzahl, 0),
    gesamtJahressummeCent: zeilen.reduce((s, z) => s + z.jahressummeCent, 0),
  };
}
