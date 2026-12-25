// Beitragslauf (Sollstellung): from the fee assignments of the active memberships, debit bookings
// (`kontobuchung`, art `soll`) for a period. Pure logic; amounts in whole cents.
//
// Payment modes (assignment field `zahlweise`, SPG codes of `tbl_Zahlweise`):
// `j` yearly (1 instalment), `h` half-yearly (2), `v` quarterly (4; the brief calls it `q`, both are
// accepted), `m` monthly (12). `-` = none: no booking (reported only if a fee above 0 is assigned).
// `s` (other) and anything else are reported as „nicht zuordenbar“ — never guessed.
//
// An instalment falls into a run if its first month lies in the run's period (j: January, h: January
// and July, v: January/April/July/October, m: every month). Its due date is the first day of that month.
// GLD-6 (owner decision 13): every instalment is judged on its due day — the membership active then, the
// assignment counting then, its payment mode and the yearly rate of that day; instalments are the yearly
// amount split with the remainder cents on the first instalments (the instalments of one rate add up to it
// exactly). The cut-off day of the settings (`stichtag`) is only recorded. No proration for assignments
// beginning during the year (decision 12: a partly booked instalment is only reported).
//
// Marker on every booking: `bezug = {mitgliedschaftId, personId?, zuordnungId, laufId, periode}`;
// a reversal has art `stornoSoll`, the same marker plus `storniertId` (the booking it cancels) and the
// date of the original, so the balance of any day stays right.
import { mitgliedschaftAktivAm, satzAm, zaehlendeZuordnungen } from '../ansichten/beitragsarten';
import { FELD_ZUSAMMENGEFUEHRT } from '../modell/zusammenfuehren';
import { beendetAm, inCent } from '../modell/beitraege';
import { aendern, BestandFehler, objektAnlegen, type Wer } from '../modell/bestand';
import { istTag, wertAm } from '../modell/eintraege';
import type { Kennungen } from '../modell/familie';
import type { Bestand, Eintrag, Objekt, Tag, Wert } from '../modell/typen';

export type Zeitraum =
  | 'jahr'
  | 'halbjahr1'
  | 'halbjahr2'
  | 'quartal1'
  | 'quartal2'
  | 'quartal3'
  | 'quartal4'
  | `monat:${number}`;

export interface LaufEinstellung {
  readonly jahr: number;
  readonly zeitraum: Zeitraum;
  /**
   * Recorded with the run (the reason of its transaction); since GLD-6 nothing is judged on it: every
   * instalment is judged on its own due day.
   */
  readonly stichtag: Tag;
}

export const ZEITRAUM_NAMEN: Readonly<Record<string, string>> = {
  jahr: 'Ganzes Jahr',
  halbjahr1: '1. Halbjahr',
  halbjahr2: '2. Halbjahr',
  quartal1: '1. Quartal',
  quartal2: '2. Quartal',
  quartal3: '3. Quartal',
  quartal4: '4. Quartal',
};
const MONATSNAMEN = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
];

/**
 * The cut-off day the page pre-fills for a year as typed and a period: the first day of the period charged
 * (01.01. for the year, 01.07. for the third quarter …), so that members, assignments and rates are those of
 * that period, not of the day the run is prepared. Empty for an unfinished year or an unknown period.
 */
export function stichtagVorschlag(jahr: string, zeitraum: string): string {
  const n = jahr.trim();
  const erster = monateVon(zeitraum)?.[0];
  if (!/^(19|2\d)\d\d$/.test(n) || erster === undefined) return '';
  return `${n}-${String(erster).padStart(2, '0')}-01`;
}

/** The months (1–12) a period covers; `undefined` if the period is not valid. */
export function monateVon(zeitraum: string): number[] | undefined {
  const reihe = (von: number, bis: number) =>
    Array.from({ length: bis - von + 1 }, (_, i) => von + i);
  switch (zeitraum) {
    case 'jahr':
      return reihe(1, 12);
    case 'halbjahr1':
      return reihe(1, 6);
    case 'halbjahr2':
      return reihe(7, 12);
    case 'quartal1':
      return reihe(1, 3);
    case 'quartal2':
      return reihe(4, 6);
    case 'quartal3':
      return reihe(7, 9);
    case 'quartal4':
      return reihe(10, 12);
  }
  const m = /^monat:(\d{1,2})$/.exec(zeitraum);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 12) return [n];
  }
  return undefined;
}

export function zeitraumName(zeitraum: string): string {
  const m = /^monat:(\d{1,2})$/.exec(zeitraum);
  if (m) return MONATSNAMEN[Number(m[1]) - 1] ?? zeitraum;
  return ZEITRAUM_NAMEN[zeitraum] ?? zeitraum;
}

interface Zahlweise {
  readonly name: string;
  /** First months of the instalments. */
  readonly monate: readonly number[];
  readonly kuerzel: string;
}
const ZAHLWEISEN: Readonly<Record<string, Zahlweise>> = {
  j: { name: 'jährlich', monate: [1], kuerzel: 'J' },
  h: { name: 'halbjährlich', monate: [1, 7], kuerzel: 'H' },
  v: { name: 'vierteljährlich', monate: [1, 4, 7, 10], kuerzel: 'Q' },
  q: { name: 'vierteljährlich', monate: [1, 4, 7, 10], kuerzel: 'Q' },
  m: { name: 'monatlich', monate: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], kuerzel: 'M' },
};

/** `total` cents into `n` parts; the remainder cents go to the first parts, the sum is exact. */
export function centTeilen(total: number, n: number): number[] {
  const basis = Math.floor(total / n);
  const rest = total - basis * n;
  return Array.from({ length: n }, (_, i) => basis + (i < rest ? 1 : 0));
}

export interface LaufPosition {
  readonly zuordnungId: string;
  readonly mitgliedschaftId: string;
  readonly personId?: string;
  readonly beitragsartCode: string;
  readonly zahlweise: string;
  /** Marker of the instalment, e.g. `2027-Q3`. */
  readonly periode: string;
  /** Due day. */
  readonly datum: Tag;
  readonly betragCent: number;
  readonly text: string;
  readonly schonGebucht: boolean;
  /** Fee type (or the assignment when it has none): part of what counts as already booked. */
  readonly beitragsartId: string;
}

export interface NichtZuordenbar {
  readonly mitgliedschaftId: string;
  readonly zuordnungId: string;
  readonly grund: string;
}

export interface LaufZeile {
  readonly mitgliedschaftId: string;
  readonly nummer: string;
  readonly name: string;
  readonly positionen: readonly LaufPosition[];
  /** Sum of the positions still to book. */
  readonly summeCent: number;
}

export interface LaufVorschau {
  readonly jahr: number;
  readonly zeitraum: string;
  readonly stichtag: Tag;
  readonly zeilen: readonly LaufZeile[];
  readonly nichtZuordenbar: readonly NichtZuordenbar[];
  /** Positions still to book / already booked. */
  readonly anzahlNeu: number;
  readonly anzahlSchonGebucht: number;
  readonly summeCent: number;
  readonly schonGebuchtCent: number;
  /**
   * Memberships of this preview that already have debits dated in the year which did NOT come from a
   * run of this app (e.g. imported from SPG): a run for that year would charge them a second time.
   */
  readonly mitFremdenSollbuchungen: number;
}

const text = (o: Objekt | undefined, feld: string, tag: Tag): string => {
  const w = o ? wertAm(o.felder[feld], tag) : null;
  return w === null ? '' : String(w);
};

/** The months (1–12) an instalment of this kind covers: J whole year, H half year, Q quarter, M one month. */
function abgedeckt(kuerzel: string, monat: number): number[] {
  const n = kuerzel === 'J' ? 12 : kuerzel === 'H' ? 6 : kuerzel === 'Q' ? 3 : 1;
  const von = kuerzel === 'J' ? 1 : monat;
  return Array.from({ length: n }, (_, i) => von + i);
}

/** Months of a booked period label (`2027-J`, `2027-H2`, `2027-Q3`, `2027-M05`); the first month is the label's. */
function monateDerPeriode(periode: string): { kuerzel: string; monate: number[] } | undefined {
  const m = /^\d{4}-([JHQM])(\d{0,2})$/.exec(periode);
  if (!m) return undefined;
  const k = m[1] ?? '';
  const nr = Number(m[2] || 1);
  const start = k === 'J' ? 1 : k === 'H' ? (nr === 1 ? 1 : 7) : k === 'Q' ? (nr - 1) * 3 + 1 : nr;
  return { kuerzel: k, monate: abgedeckt(k, start) };
}

const deckungsSchluessel = (
  mid: string,
  personId: string | undefined,
  art: string,
  jahr: string | number,
  monat: number,
) => `${mid}|${personId ?? ''}|${art}|${jahr}|${monat}`;

/**
 * Months already covered by debits that are not reversed, per membership, person, fee type and year —
 * not per assignment and payment mode: ending and re-creating an assignment, or changing the payment
 * mode, must not book the same cover twice.
 */
function gebuchtSchluessel(b: Bestand): Set<string> {
  const storniert = new Set<string>();
  for (const o of b.objekte.values())
    if (o.art === 'kontobuchung' && o.bezug.storniertId) storniert.add(o.bezug.storniertId);
  const s = new Set<string>();
  for (const o of b.objekte.values()) {
    if (o.art !== 'kontobuchung' || o.bezug.laufId === undefined || o.bezug.storniertId) continue;
    if (text(o, 'art', '9999-12-31') !== 'soll' || storniert.has(o.id)) continue;
    const p = o.bezug.periode ?? '';
    const d = monateDerPeriode(p);
    if (!d) continue;
    for (const monat of d.monate)
      s.add(
        deckungsSchluessel(
          o.bezug.mitgliedschaftId ?? '',
          o.bezug.personId,
          o.bezug.beitragsartId ?? o.bezug.zuordnungId ?? '',
          p.slice(0, 4),
          monat,
        ),
      );
  }
  return s;
}

/** A person and everybody merged into them (`zusammengefuehrtMit`), directly or over several merges. */
function mitZusammengefuehrten(b: Bestand): (personId: string | undefined) => string[] {
  const eingegangen = new Map<string, string[]>();
  for (const o of b.objekte.values()) {
    if (o.art !== 'person') continue;
    const ziel = text(o, FELD_ZUSAMMENGEFUEHRT, '9999-12-31');
    if (ziel !== '') eingegangen.set(ziel, [...(eingegangen.get(ziel) ?? []), o.id]);
  }
  return (personId) => {
    const alle = new Set([personId ?? '']);
    // a set grows while it is walked, and takes each id once: a circle of merges ends too
    for (const p of alle) for (const q of eingegangen.get(p) ?? []) alle.add(q);
    return [...alle];
  };
}

/**
 * Where an assignment may have been charged before: its own membership, person and fee type, and those of
 * the assignments it was copied from (`bezug.uebernommenVon`: split off, re-hung, persons merged), each
 * also under the persons merged into theirs. The first one is the assignment's own.
 */
function stellen(b: Bestand, z: Objekt, personen: (personId: string | undefined) => string[]) {
  const r: { mid: string; personId: string; art: string }[] = [];
  const gesehen = new Set<Objekt>();
  for (let o: Objekt | undefined = z; o && !gesehen.has(o);) {
    gesehen.add(o);
    const mid = o.bezug.mitgliedschaftId ?? '';
    const art = o.bezug.beitragsartId ?? o.id;
    for (const personId of personen(o.bezug.personId)) r.push({ mid, personId, art });
    o = b.objekte.get(o.bezug.uebernommenVon ?? '');
  }
  return r;
}

function mitgliedName(b: Bestand, mid: string, tag: Tag): { nummer: string; name: string } {
  const m = b.objekte.get(mid);
  const nummer = text(m, 'mitgliedsnummer', tag);
  const haupt = [...b.objekte.values()].find(
    (t) =>
      t.art === 'teilnahme' &&
      t.bezug.mitgliedschaftId === mid &&
      text(t, 'rolle', tag) === 'haupt',
  );
  const p = haupt ? b.objekte.get(haupt.bezug.personId ?? '') : undefined;
  const name = [text(p, 'nachname', tag), text(p, 'vorname', tag)].filter(Boolean).join(', ');
  return { nummer, name: name || '(ohne Namen)' };
}

/** What a run would book: per active membership the instalments of the period, marked if booked. */
export function laufVorschau(b: Bestand, e: LaufEinstellung): LaufVorschau {
  const monate = monateVon(e.zeitraum);
  if (!monate) throw new BestandFehler(`Unbekannter Zeitraum: ${e.zeitraum}`);
  if (!Number.isInteger(e.jahr) || e.jahr < 1900 || e.jahr > 2999)
    throw new BestandFehler('Das Jahr ist ungültig');
  if (!istTag(e.stichtag)) throw new BestandFehler(`Stichtag: kein gültiger Tag (${e.stichtag})`);
  const gebucht = gebuchtSchluessel(b);
  const personen = mitZusammengefuehrten(b);
  // R7A-1: cover keys of the positions already in this preview; a second assignment of the same fee type
  // (import, two devices offline, or one made before the check covered later starts) books nothing
  const inDieserVorschau = new Set<string>();
  const doppeltGemeldet = new Set<string>();
  const nichtZuordenbar: NichtZuordenbar[] = [];
  const gemeldet = new Set<string>();
  const erwartet = new Map<
    string,
    { mid: string; code: string; monate: { monat: number; schluessel: string[] }[] }
  >();
  const nachMitgliedschaft = new Map<string, LaufPosition[]>();
  // GLD-6 (owner decision 13): every instalment is judged on its own due day (the first of its month):
  // the membership active then, the assignment counting then, its payment mode and the rate of that day
  for (const monat of monate) {
    const faellig = `${e.jahr}-${String(monat).padStart(2, '0')}-01`;
    const zuordnungen = zaehlendeZuordnungen(b, faellig).filter((z) =>
      mitgliedschaftAktivAm(b, z.bezug.mitgliedschaftId ?? '', faellig),
    );
    zuordnungen.sort((x, y) => x.id.localeCompare(y.id));
    for (const z of zuordnungen) {
      const mid = z.bezug.mitgliedschaftId ?? '';
      const art = b.objekte.get(z.bezug.beitragsartId ?? '');
      const satz = art ? satzAm(art, faellig) : null;
      // a reason is reported once per assignment, not once per month
      const meldung = (grund: string) => {
        const k = `${z.id}|${grund}`;
        if (gemeldet.has(k)) return;
        gemeldet.add(k);
        nichtZuordenbar.push({ mitgliedschaftId: mid, zuordnungId: z.id, grund });
      };
      const kennung = text(z, 'zahlweise', faellig).trim().toLowerCase();
      const zw = ZAHLWEISEN[kennung];
      const code = String(art?.bezug.code ?? '');
      // the cover keys of a month: the assignment's own, then those it may have been charged under before
      const wo = stellen(b, z, personen);
      const schluesselVon = (m: number) =>
        wo.map((s) => deckungsSchluessel(s.mid, s.personId, s.art, e.jahr, m));
      // an ended fee type is not charged, whatever the assignment says
      if (art && satz !== null && beendetAm(art, faellig)) {
        if (inCent(satz) > 0 && (!zw || zw.monate.includes(monat)))
          meldung(
            `Beitragsart ${code} ist am Fälligkeitstag beendet: nicht berechnet, bitte Zuordnung prüfen`,
          );
        continue;
      }
      // the assignment counts this month: some instalment must cover it (checked after the loop)
      if (zw && satz !== null && inCent(satz) > 0) {
        const liste = erwartet.get(z.id) ?? { mid, code, monate: [] };
        liste.monate.push({ monat, schluessel: schluesselVon(monat) });
        erwartet.set(z.id, liste);
      }
      // only the months the payment mode has an instalment in (a missing mode is reported once)
      if (zw && !zw.monate.includes(monat)) continue;
      if (satz === null) {
        meldung('Kein Satz der Beitragsart am Fälligkeitstag');
        continue;
      }
      const jahresCent = inCent(satz);
      if (jahresCent === 0) continue; // dependants with 0 €, „kein Beitrag“: nothing to book
      if (!zw) {
        meldung(
          kennung === ''
            ? 'Zahlweise fehlt'
            : kennung === '-'
              ? 'Zahlweise „-“ (keine) trotz Beitrag'
              : `Zahlweise „${kennung}“ nicht zuordenbar`,
        );
        continue;
      }
      const i = zw.monate.indexOf(monat);
      const teile = centTeilen(jahresCent, zw.monate.length);
      const periode =
        zw.kuerzel === 'J'
          ? `${e.jahr}-J`
          : zw.kuerzel === 'M'
            ? `${e.jahr}-M${String(monat).padStart(2, '0')}`
            : `${e.jahr}-${zw.kuerzel}${i + 1}`;
      const monate = abgedeckt(zw.kuerzel, monat).map(schluesselVon);
      const schluessel = monate.map((k) => k[0] as string);
      if (schluessel.some((k) => inDieserVorschau.has(k))) {
        if (!doppeltGemeldet.has(z.id))
          meldung(
            `Beitragsart ${code} ${e.jahr}: doppelt zugeordnet (schon über eine andere Zuordnung berechnet), bitte eine der Zuordnungen unter „Beitrag zuordnen“ beenden oder zurücknehmen`,
          );
        doppeltGemeldet.add(z.id);
        continue;
      }
      for (const k of schluessel) inDieserVorschau.add(k);
      const gedeckt = monate.map((k) => k.some((x) => gebucht.has(x)));
      // months an earlier position of this preview charges where the fee was before
      const vorher = monate.map((k) => k.slice(1).some((x) => inDieserVorschau.has(x)));
      const belegt = gedeckt.map((g, n) => g || vorher[n]);
      // part of the instalment's months is booked already (the mode changed to a longer one during the
      // year, GLD-16): neither booked again nor silently „schon gebucht“; the club books the rest by hand
      if (belegt.some(Boolean) && !belegt.every(Boolean)) {
        meldung(
          `${zw.kuerzel === 'J' ? 'Jahresbeitrag' : periodeText(zw.kuerzel, monat)} ${e.jahr}: teilweise schon gebucht (${belegt.filter(Boolean).length} von ${belegt.length} Monaten), bitte von Hand buchen`,
        );
        continue;
      }
      // all of them charged there by this preview: nothing to add
      if (belegt.every(Boolean) && !gedeckt.every(Boolean)) continue;
      const pos: LaufPosition = {
        zuordnungId: z.id,
        mitgliedschaftId: mid,
        ...(z.bezug.personId !== undefined ? { personId: z.bezug.personId } : {}),
        beitragsartCode: code,
        zahlweise: kennung === 'q' ? 'v' : kennung,
        periode,
        datum: faellig,
        betragCent: teile[i] ?? 0,
        text: `Beitrag ${e.jahr} ${code} (${zw.name}${zw.monate.length > 1 ? `, ${periodeText(zw.kuerzel, monat)}` : ''})`,
        beitragsartId: z.bezug.beitragsartId ?? z.id,
        schonGebucht: gedeckt.every(Boolean),
      };
      const liste = nachMitgliedschaft.get(mid) ?? [];
      liste.push(pos);
      nachMitgliedschaft.set(mid, liste);
    }
  }
  // decision 12 (GLD-16): a counting month no instalment covers (the payment mode changed during the year,
  // or the instalment's due day lay before the start) is reported, never charged pro rata
  for (const [zid, x] of [...erwartet].sort(([a], [c]) => a.localeCompare(c))) {
    const ohne = x.monate.filter(
      (m) => !m.schluessel.some((k) => gebucht.has(k) || inDieserVorschau.has(k)),
    );
    if (ohne.length === 0 || doppeltGemeldet.has(zid)) continue;
    if (nichtZuordenbar.some((n) => n.zuordnungId === zid)) continue;
    nichtZuordenbar.push({
      mitgliedschaftId: x.mid,
      zuordnungId: zid,
      grund: `Beitragsart ${x.code} ${e.jahr}: ${ohne.length === 1 ? 'ein Monat' : `${ohne.length} Monate`} ohne Rate (${ohne.map((m) => MONATSNAMEN[m.monat - 1]).join(', ')}), nicht anteilig berechnet – bitte von Hand prüfen`,
    });
  }
  // positions per membership in the order of assignment, then due day
  for (const liste of nachMitgliedschaft.values())
    liste.sort(
      (x, y) => x.zuordnungId.localeCompare(y.zuordnungId) || x.datum.localeCompare(y.datum),
    );
  const zeilen: LaufZeile[] = [...nachMitgliedschaft].map(([mid, positionen]) => ({
    mitgliedschaftId: mid,
    ...mitgliedName(b, mid, e.stichtag),
    positionen,
    summeCent: positionen.filter((p) => !p.schonGebucht).reduce((s, p) => s + p.betragCent, 0),
  }));
  zeilen.sort(
    (x, y) =>
      x.nummer.localeCompare(y.nummer, 'de', { numeric: true }) ||
      x.mitgliedschaftId.localeCompare(y.mitgliedschaftId),
  );
  const alle = zeilen.flatMap((z) => z.positionen);
  const neu = alle.filter((p) => !p.schonGebucht);
  const alt = alle.filter((p) => p.schonGebucht);
  const summe = (l: readonly LaufPosition[]) => l.reduce((s, p) => s + p.betragCent, 0);
  return {
    jahr: e.jahr,
    zeitraum: e.zeitraum,
    stichtag: e.stichtag,
    zeilen,
    nichtZuordenbar,
    anzahlNeu: neu.length,
    anzahlSchonGebucht: alt.length,
    summeCent: summe(neu),
    schonGebuchtCent: summe(alt),
    mitFremdenSollbuchungen: fremdeSoll(
      b,
      e.jahr,
      zeilen.map((z) => z.mitgliedschaftId),
    ),
  };
}

/** How many of the memberships already carry a debit dated in the year that no run of this app made. */
function fremdeSoll(b: Bestand, jahr: number, mitgliedschaften: readonly string[]): number {
  const gesucht = new Set(mitgliedschaften);
  const treffer = new Set<string>();
  const storniert = new Set<string>();
  for (const o of b.objekte.values())
    if (o.art === 'kontobuchung' && o.bezug.storniertId) storniert.add(o.bezug.storniertId);
  for (const o of b.objekte.values()) {
    if (o.art !== 'kontobuchung' || o.bezug.laufId !== undefined || storniert.has(o.id)) continue;
    const mid = o.bezug.mitgliedschaftId ?? '';
    if (!gesucht.has(mid) || text(o, 'art', '9999-12-31') !== 'soll') continue;
    if (text(o, 'datum', '9999-12-31').startsWith(`${jahr}-`)) treffer.add(mid);
  }
  return treffer.size;
}

function periodeText(kuerzel: string, monat: number): string {
  if (kuerzel === 'H') return `${monat === 1 ? 1 : 2}. Halbjahr`;
  if (kuerzel === 'Q') return `${Math.ceil(monat / 3)}. Quartal`;
  return MONATSNAMEN[monat - 1] ?? String(monat);
}

function eintrag(wert: Wert, wer: Wer): Eintrag {
  return {
    wert,
    erfasstAm: wer.am,
    quelle: wer.quelle ?? 'app',
    ...(wer.von !== undefined ? { erfasstVon: wer.von } : {}),
    ...(wer.geraet !== undefined ? { geraet: wer.geraet } : {}),
  };
}

function buchungAnlegen(
  b: Bestand,
  neu: Kennungen,
  bezug: Record<string, string>,
  art: 'soll' | 'stornoSoll',
  datum: Tag,
  betragCent: number,
  buchungstext: string,
  wer: Wer,
): Bestand {
  const id = `buchung:app-${neu()}`;
  let r = objektAnlegen(b, id, 'kontobuchung', bezug);
  const setzen = (feld: string, wert: Wert) => {
    r = aendern(r, `bei-${neu()}`, id, feld, [eintrag(wert, wer)], wer);
  };
  setzen('datum', datum);
  setzen('art', art);
  setzen('betragCent', betragCent);
  setzen('text', buchungstext);
  return r;
}

export interface LaufErgebnis {
  readonly bestand: Bestand;
  readonly laufId: string;
  readonly gebucht: number;
  readonly schonGebucht: number;
}

/**
 * Books every position of the preview that is not booked yet (all or nothing: an error throws and
 * nothing changes). Booking the same preview again books nothing: `gebucht` is 0 and the error
 * „schon gebucht“ is thrown, so that no empty run is stored.
 */
export function laufBuchen(
  b: Bestand,
  neu: Kennungen,
  vorschau: LaufVorschau,
  wer: Wer,
): LaufErgebnis {
  // judge again on the stock as it is now: the preview may be old
  const aktuell = laufVorschau(b, {
    jahr: vorschau.jahr,
    zeitraum: vorschau.zeitraum as Zeitraum,
    stichtag: vorschau.stichtag,
  });
  const offen = aktuell.zeilen.flatMap((z) => z.positionen).filter((p) => !p.schonGebucht);
  if (offen.length === 0) throw new BestandFehler('Schon gebucht: es gibt nichts Neues zu buchen');
  const laufId = `lauf-${neu()}`;
  let r = b;
  for (const p of offen)
    r = buchungAnlegen(
      r,
      neu,
      {
        mitgliedschaftId: p.mitgliedschaftId,
        ...(p.personId !== undefined ? { personId: p.personId } : {}),
        zuordnungId: p.zuordnungId,
        beitragsartId: p.beitragsartId,
        laufId,
        periode: p.periode,
        zeitraum: vorschau.zeitraum,
      },
      'soll',
      p.datum,
      p.betragCent,
      p.text,
      wer,
    );
  return { bestand: r, laufId, gebucht: offen.length, schonGebucht: aktuell.anzahlSchonGebucht };
}

export interface LaufUebersicht {
  readonly laufId: string;
  readonly zeitraum: string;
  readonly jahr: string;
  readonly erfasstAm: string;
  readonly erfasstVon: string;
  readonly anzahl: number;
  readonly summeCent: number;
  /** Cents still standing (not reversed). */
  readonly offenCent: number;
  readonly rueckgaengig: boolean;
}

const BUCHUNG_SPAET = '9999-12-31';

/** The runs found in the bookings (newest first), with what is still standing. */
export function laeufe(b: Bestand): LaufUebersicht[] {
  const storniert = new Set<string>();
  for (const o of b.objekte.values())
    if (o.art === 'kontobuchung' && o.bezug.storniertId) storniert.add(o.bezug.storniertId);
  const nachLauf = new Map<string, Objekt[]>();
  for (const o of b.objekte.values()) {
    if (o.art !== 'kontobuchung' || o.bezug.laufId === undefined || o.bezug.storniertId) continue;
    const l = nachLauf.get(o.bezug.laufId) ?? [];
    l.push(o);
    nachLauf.set(o.bezug.laufId, l);
  }
  const liste = [...nachLauf].map(([laufId, buchungen]): LaufUebersicht => {
    const cent = (o: Objekt) => Number(wertAm(o.felder.betragCent, BUCHUNG_SPAET) ?? 0);
    const erste = buchungen[0];
    const eintragErste = erste?.felder.betragCent?.[0];
    const stehend = buchungen.filter((o) => !storniert.has(o.id));
    return {
      laufId,
      zeitraum: erste?.bezug.zeitraum ?? '',
      jahr: (erste?.bezug.periode ?? '').slice(0, 4),
      erfasstAm: eintragErste?.erfasstAm ?? '',
      erfasstVon: eintragErste?.erfasstVon ?? '',
      anzahl: buchungen.length,
      summeCent: buchungen.reduce((s, o) => s + cent(o), 0),
      offenCent: stehend.reduce((s, o) => s + cent(o), 0),
      rueckgaengig: stehend.length === 0,
    };
  });
  return liste.sort(
    (x, y) => y.erfasstAm.localeCompare(x.erfasstAm) || y.laufId.localeCompare(x.laufId),
  );
}

/** Reverses a run by counter bookings `stornoSoll` (nothing is deleted); all or nothing. */
export function laufRueckgaengig(b: Bestand, neu: Kennungen, laufId: string, wer: Wer): Bestand {
  const alle = [...b.objekte.values()].filter(
    (o) => o.art === 'kontobuchung' && o.bezug.laufId === laufId && !o.bezug.storniertId,
  );
  if (alle.length === 0) throw new BestandFehler(`Lauf ${laufId} unbekannt`);
  const storniert = new Set<string>();
  for (const o of b.objekte.values())
    if (o.art === 'kontobuchung' && o.bezug.storniertId) storniert.add(o.bezug.storniertId);
  const offen = alle.filter((o) => !storniert.has(o.id));
  if (offen.length === 0) throw new BestandFehler('Dieser Lauf ist schon rückgängig gemacht');
  let r = b;
  for (const o of offen) {
    const datum = text(o, 'datum', BUCHUNG_SPAET);
    r = buchungAnlegen(
      r,
      neu,
      { ...o.bezug, storniertId: o.id },
      'stornoSoll',
      datum,
      Number(wertAm(o.felder.betragCent, BUCHUNG_SPAET) ?? 0),
      `Storno: ${text(o, 'text', BUCHUNG_SPAET)}`,
      wer,
    );
  }
  return r;
}
