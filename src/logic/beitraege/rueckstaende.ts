// Arrears: per membership the open balance on a day (debits minus payments), the age of the oldest
// open claim, the status and the contact person; filters and CSV. Pure logic over the stock.
import { mitgliedschaftAktivAm } from '../ansichten/beitragsarten';
import { saldoCent, SOLL, stornoPaare, ZAHLUNG } from '../ansichten/mitgliedDetail';
import { csvZahl, csvZelle } from '../ansichten/csv';
import { wertAm } from '../modell/eintraege';
import type { Bestand, Objekt, Tag } from '../modell/typen';
import { zahlerVon } from './zahlungen';

export interface Rueckstand {
  readonly mitgliedschaftId: string;
  readonly nummer: string;
  /** `familie` or `einzel` as stored. */
  readonly art: string;
  readonly aktiv: boolean;
  readonly status: 'aktiv' | 'ausgetreten';
  readonly austritt: string;
  /** The head of the membership (the contact person); the payer without a head. */
  readonly ansprechPersonId: string;
  readonly ansprechName: string;
  /** Open balance in cent (always above 0 here). */
  readonly offenCent: number;
  /** Day of the oldest claim not yet covered by payments (payments settle the oldest first). */
  readonly aeltesteForderung: Tag | null;
  /** Days between that day and the day asked for. */
  readonly alterTage: number | null;
}

export interface RueckstandFilter {
  readonly nurAktive?: boolean;
  /** Only balances of at least this many cent. */
  readonly abBetragCent?: number;
  /** Only claims older than this many days (the oldest open one). */
  readonly aelterAlsTage?: number;
}

export interface Rueckstaende {
  readonly tag: Tag;
  readonly zeilen: readonly Rueckstand[];
  /** Sum of the rows shown, in cent. */
  readonly summeCent: number;
}

const tageZwischen = (von: Tag, bis: Tag) =>
  Math.round((Date.parse(`${bis}T00:00:00Z`) - Date.parse(`${von}T00:00:00Z`)) / 86_400_000);

const text = (o: Objekt | undefined, feld: string, tag: Tag): string => {
  const w = o ? wertAm(o.felder[feld], tag) : null;
  return w === null ? '' : String(w);
};

/**
 * Oldest day whose debit is not covered: payments (up to the day) are set against the oldest debits
 * first; a reversed payment and its reversal are left out. `null` when nothing is open or the open claim
 * has no date.
 */
export function aeltesteOffene(buchungen: readonly Objekt[], tag: Tag): Tag | null {
  const soll: { tag: string; cent: number }[] = [];
  let zahlung = 0;
  // a reversed payment and its reversal drop out together: the claim does not start again on the
  // reversal day
  const weg = stornoPaare(buchungen, tag);
  for (const bu of buchungen) {
    if (weg.has(bu.id)) continue;
    const d = text(bu, 'datum', tag);
    if (d !== '' && d > tag) continue;
    const cent = Number(wertAm(bu.felder.betragCent, tag) ?? 0);
    const art = text(bu, 'art', tag);
    // a negative debit is a credit: it covers claims like a payment (as `offenePosten` reads it)
    if (SOLL.has(art)) {
      if (cent < 0) zahlung -= cent;
      // nothing is open on a claim of 0 cent, also when the payments add up to less than nothing
      else if (cent > 0) soll.push({ tag: d, cent });
    } else if (ZAHLUNG.has(art)) zahlung += cent;
  }
  soll.sort((a, b) => a.tag.localeCompare(b.tag));
  for (const s of soll) {
    if (zahlung >= s.cent) zahlung -= s.cent;
    else return s.tag === '' ? null : s.tag;
  }
  return null;
}

/** Memberships that owe money on the day, largest balance first. */
export function rueckstaende(b: Bestand, tag: Tag, filter: RueckstandFilter = {}): Rueckstaende {
  const buchungenVon = new Map<string, Objekt[]>();
  const teilnahmenVon = new Map<string, Objekt[]>();
  for (const o of b.objekte.values()) {
    const mid = o.bezug.mitgliedschaftId;
    if (mid === undefined) continue;
    const ziel =
      o.art === 'kontobuchung' ? buchungenVon : o.art === 'teilnahme' ? teilnahmenVon : undefined;
    if (ziel) ziel.set(mid, [...(ziel.get(mid) ?? []), o]);
  }
  const name = (id: string) => {
    const p = b.objekte.get(id);
    const n = [text(p, 'nachname', tag), text(p, 'vorname', tag)].filter(Boolean).join(', ');
    return n || (p?.bezug.spgMitgliedId ?? '');
  };
  const zeilen: Rueckstand[] = [];
  for (const m of b.objekte.values()) {
    if (m.art !== 'mitgliedschaft') continue;
    const buchungen = buchungenVon.get(m.id) ?? [];
    const offen = saldoCent(buchungen, tag);
    if (offen <= 0) continue;
    const aktiv = mitgliedschaftAktivAm(b, m.id, tag);
    if (filter.nurAktive && !aktiv) continue;
    if (filter.abBetragCent !== undefined && offen < filter.abBetragCent) continue;
    const aeltest = aeltesteOffene(buchungen, tag);
    const alter = aeltest === null ? null : Math.max(0, tageZwischen(aeltest, tag));
    if (filter.aelterAlsTage !== undefined && (alter === null || alter <= filter.aelterAlsTage))
      continue;
    const teilnahmen = teilnahmenVon.get(m.id) ?? [];
    const haupt =
      teilnahmen.find((t) => wertAm(t.felder.rolle, tag) === 'haupt') ??
      teilnahmen.find((t) => (t.felder.rolle ?? []).some((e) => e.wert === 'haupt'));
    const pid = haupt?.bezug.personId ?? zahlerVon(b, m.id, tag) ?? '';
    zeilen.push({
      mitgliedschaftId: m.id,
      nummer: text(m, 'mitgliedsnummer', tag),
      art: text(m, 'art', tag),
      aktiv,
      status: aktiv ? 'aktiv' : 'ausgetreten',
      austritt: text(m, 'austritt', tag),
      ansprechPersonId: pid,
      ansprechName: pid === '' ? '' : name(pid),
      offenCent: offen,
      aeltesteForderung: aeltest,
      alterTage: alter,
    });
  }
  zeilen.sort(
    (x, y) =>
      y.offenCent - x.offenCent ||
      x.nummer.localeCompare(y.nummer, 'de', { numeric: true }) ||
      x.mitgliedschaftId.localeCompare(y.mitgliedschaftId),
  );
  return { tag, zeilen, summeCent: zeilen.reduce((a, z) => a + z.offenCent, 0) };
}

/** Euro text with a decimal comma, without a currency sign (`1234,50`). */
export const centAlsEuro = (cent: number): string => {
  const a = Math.abs(cent);
  return `${cent < 0 ? '-' : ''}${Math.floor(a / 100)},${String(a % 100).padStart(2, '0')}`;
};

const zelle = (s: string) => (/^-?\d[\d.,]*$/.test(s) ? csvZahl(s) : csvZelle(s));

/** CSV for download: semicolon, German amounts, header line (the page adds the UTF-8 BOM). */
export function rueckstaendeAlsCsv(r: Rueckstaende): string {
  const kopf = [
    'Nummer',
    'Ansprechperson',
    'Status',
    'Offen (EUR)',
    'Älteste Forderung',
    'Alter (Tage)',
  ];
  const de = (t: string | null) => (t ? `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}` : '');
  const zeilen = r.zeilen.map((z) =>
    [
      z.nummer,
      z.ansprechName,
      z.status,
      centAlsEuro(z.offenCent),
      de(z.aeltesteForderung),
      z.alterTage === null ? '' : String(z.alterTage),
    ]
      .map(zelle)
      .join(';'),
  );
  return (
    [kopf.join(';'), ...zeilen, ['Summe', '', '', centAlsEuro(r.summeCent), '', ''].join(';')].join(
      '\r\n',
    ) + '\r\n'
  );
}
