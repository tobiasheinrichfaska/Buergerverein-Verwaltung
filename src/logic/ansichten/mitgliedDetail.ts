// The detail view of a member (page „Mitglieder“): every field with its entries and validity, the
// family, bank and mandate, fee account, honours, documents and the history. Pure logic over the stock.
import { FELD_PERSON } from '../dokumente/dokumente';
import { istTag, wertAm } from '../modell/eintraege';
import type { Aenderung, Bestand, Feld, Objekt, Objektart, Tag, Wert } from '../modell/typen';

export interface FeldAnsicht {
  readonly objektId: string;
  readonly objektart: Objektart;
  /** Kind of a contact (`bezug.art`), for the checks of the value. */
  readonly kontaktart?: string;
  readonly feld: string;
  readonly bezeichnung: string;
  /** The value on the day (`null` when no entry applies). */
  readonly wert: Wert;
  /** All entries, as stored. */
  readonly eintraege: Feld;
  /** The value on the day as people read it (German labels, `TT.MM.JJJJ`, a planned end „bis …“). */
  readonly text: string;
}

export interface ObjektAnsicht {
  readonly id: string;
  readonly art: Objektart;
  readonly bezug: Readonly<Record<string, string>>;
  readonly titel: string;
  readonly felder: readonly FeldAnsicht[];
}

export interface Teilnehmer {
  readonly personId: string;
  readonly name: string;
  readonly rolle: string;
  readonly ich: boolean;
  /** The participation applies on the day (else it has ended or not begun). */
  readonly gilt: boolean;
}

export interface MitgliedschaftAnsicht {
  readonly objekt: ObjektAnsicht;
  readonly rolle: string;
  /** This person's participation applies on the day. */
  readonly gilt: boolean;
  /** The id of this person's participation (for leaving or splitting off). */
  readonly teilnahmeId: string;
  readonly teilnehmer: readonly Teilnehmer[];
  readonly zuordnungen: readonly (ObjektAnsicht & { readonly beitrag: string })[];
  readonly mandate: readonly ObjektAnsicht[];
  readonly buchungen: readonly ObjektAnsicht[];
  /** Debits (soll, gebuehr, vortrag) minus payments, in cent; positive = the member owes. */
  readonly saldoCent: number;
}

export interface MitgliedDetail {
  readonly personId: string;
  readonly name: string;
  readonly person: ObjektAnsicht;
  readonly anschriften: readonly ObjektAnsicht[];
  readonly kontakte: readonly ObjektAnsicht[];
  readonly banken: readonly ObjektAnsicht[];
  /** The person's own mandates without a membership (a dependant's: valid once they split off). */
  readonly ruhendeMandate: readonly ObjektAnsicht[];
  readonly mitgliedschaften: readonly MitgliedschaftAnsicht[];
  readonly ehrungen: readonly ObjektAnsicht[];
  readonly dokumente: readonly ObjektAnsicht[];
  /** Every change to any of these objects, newest first. */
  readonly verlauf: readonly Aenderung[];
}

const BEZEICHNUNG: Readonly<Record<string, string>> = {
  anrede: 'Anrede',
  titel: 'Titel',
  vorname: 'Vorname',
  nachname: 'Nachname',
  geburtsdatum: 'Geburtsdatum',
  geschlecht: 'Geschlecht',
  briefanrede: 'Briefanrede',
  notiz: 'Notiz',
  geloescht: 'In SPG gelöscht',
  zusatz: 'Zusatz',
  strasse: 'Straße',
  hausnummer: 'Hausnummer',
  plz: 'PLZ',
  ort: 'Ort',
  land: 'Land',
  postfach: 'Postfach',
  postfachPlz: 'Postfach-PLZ',
  postfachOrt: 'Postfach-Ort',
  wert: 'Wert',
  iban: 'IBAN',
  bic: 'BIC',
  mitgliedsnummer: 'Mitgliedsnummer',
  art: 'Art',
  eintritt: 'Eintritt',
  kuendigungAm: 'Kündigung am',
  kuendigungsgrund: 'Kündigungsgrund',
  austritt: 'Austritt',
  zahlerPersonId: 'Zahler (Person)',
  zahlart: 'Zahlart',
  lautetAuf: 'Konto lautet auf',
  kontoinhaberName: 'Name des Kontoinhabers',
  zahlerwechselVermerk: 'Vermerk zum Zahlerwechsel',
  rolle: 'Rolle',
  zahlweise: 'Zahlweise',
  status: 'Status',
  seit: 'Seit',
  referenz: 'Mandatsreferenz',
  datum: 'Datum',
  folge: 'Folge',
  ehrungsart: 'Ehrungsart',
  bezeichnung: 'Bezeichnung',
  betragCent: 'Betrag (Cent)',
  text: 'Text',
  typ: 'Typ',
  name: 'Name',
  gueltig: 'Gültig',
};

/** Names from files must never reach the prototype chain (`__proto__`, `constructor` …). */
const eigen = (tabelle: object, schluessel: string) => Object.hasOwn(tabelle, schluessel);

/**
 * Stored codes and their German names (browser finding 8), per object kind and field. Codes not listed
 * here are shown as stored.
 */
const ZAHLART_NAME: Readonly<Record<string, string>> = {
  // SPG's `tbl_Zahlarten` (as `ohneZahlart.ZAHLARTEN`)
  s: 'SEPA-Lastschrift',
  b: 'Barzahler',
  r: 'Rechnung',
  l: 'Lastschrifteinzug (alt, vor SEPA)',
};
const CODES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'person.art': { natuerlich: 'Person', organisation: 'Firma / Verein' },
  'person.geschlecht': { m: 'männlich', w: 'weiblich', d: 'divers' },
  'mitgliedschaft.art': { einzel: 'Einzelmitgliedschaft', familie: 'Familienmitgliedschaft' },
  'mitgliedschaft.zahlart': ZAHLART_NAME,
  'teilnahme.zahlart': ZAHLART_NAME,
  'beitragszuordnung.zahlweise': {
    j: 'jährlich',
    h: 'halbjährlich',
    v: 'vierteljährlich',
    q: 'vierteljährlich',
    m: 'monatlich',
  },
  // owner decision 27 (2026-11-28): a = active, p = passive
  'beitragszuordnung.status': { a: 'aktiv', p: 'passiv' },
  'bankverbindung.lautetAuf': { anderer: 'andere Person' },
};

/** A day `JJJJ-MM-TT` as `TT.MM.JJJJ`. */
export const tagDeutsch = (t: Tag) => `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`;

/** An amount in euro the German way (`15,00 €`). */
export const euroDeutsch = (betrag: number) => `${betrag.toFixed(2).replace('.', ',')} €`;

/** A stored value as people read it: ja/nein, dates `TT.MM.JJJJ`, codes by name, `–` for none. */
export function wertText(objektart: Objektart, feld: string, w: Wert): string {
  if (w === null || w === '') return '–';
  if (typeof w === 'boolean') return w ? 'ja' : 'nein';
  const s = String(w);
  if (DATUMSFELDER.has(feld) && istTag(s)) return tagDeutsch(s);
  const k = `${objektart}.${feld}`;
  const tabelle = eigen(CODES, k) ? CODES[k] : undefined;
  return tabelle && eigen(tabelle, s) ? (tabelle[s] ?? s) : s;
}

/** The value on the day with a planned end of the entry in force („ja (bis 31.12.2026)“). */
function feldText(objektart: Objektart, feld: string, eintraege: Feld, tag: Tag): string {
  const w = wertAm(eintraege, tag);
  const t = wertText(objektart, feld, w);
  if (w === null) return t;
  const gilt = eintraege.find(
    (e) =>
      (e.gueltigAb === undefined || e.gueltigAb <= tag) &&
      (e.gueltigBis === undefined || e.gueltigBis >= tag),
  );
  return gilt?.gueltigBis !== undefined && istTag(gilt.gueltigBis)
    ? `${t} (bis ${tagDeutsch(gilt.gueltigBis)})`
    : t;
}

export const feldBezeichnung = (feld: string) =>
  eigen(BEZEICHNUNG, feld) ? (BEZEICHNUNG[feld] ?? feld) : feld;

export const KONTAKTART: Readonly<Record<string, string>> = {
  telefon: 'Telefon',
  telefonDienst: 'Telefon dienstlich',
  mobil: 'Mobil',
  fax: 'Fax',
  email: 'E-Mail',
  homepage: 'Homepage',
};

/**
 * The fields known for each kind of object. They show up in the view even without an entry (value
 * `null`, no entries) so that a first value — a leaving, an e-mail — can be entered.
 */
export const BEKANNTE_FELDER: Readonly<Partial<Record<Objektart, readonly string[]>>> = {
  person: [
    'anrede',
    'titel',
    'vorname',
    'nachname',
    'geburtsdatum',
    'geschlecht',
    'briefanrede',
    'notiz',
  ],
  anschrift: [
    'zusatz',
    'strasse',
    'hausnummer',
    'plz',
    'ort',
    'land',
    'postfach',
    'postfachPlz',
    'postfachOrt',
  ],
  kontakt: ['wert'],
  mitgliedschaft: [
    'mitgliedsnummer',
    'art',
    'eintritt',
    'kuendigungAm',
    'kuendigungsgrund',
    'austritt',
    'zahlart',
  ],
  bankverbindung: ['iban', 'bic', 'lautetAuf', 'kontoinhaberName'],
  mandat: ['referenz', 'datum', 'folge'],
};

function ansicht(o: Objekt, tag: Tag, titel: string): ObjektAnsicht {
  const namen = [
    ...Object.keys(o.felder),
    ...(eigen(BEKANNTE_FELDER, o.art) ? (BEKANNTE_FELDER[o.art] ?? []) : []).filter(
      (f) => !(f in o.felder),
    ),
  ];
  return {
    id: o.id,
    art: o.art,
    bezug: o.bezug,
    titel,
    felder: namen.map((feld) => {
      const eintraege = o.felder[feld] ?? [];
      return {
        objektId: o.id,
        objektart: o.art,
        ...(o.bezug.art !== undefined ? { kontaktart: o.bezug.art } : {}),
        feld,
        bezeichnung: feldBezeichnung(feld),
        wert: wertAm(eintraege, tag),
        eintraege,
        text: feldText(o.art, feld, eintraege, tag),
      };
    }),
  };
}

const text = (o: Objekt, feld: string, tag: Tag) => {
  const w = wertAm(o.felder[feld], tag);
  return w === null ? '' : String(w);
};

/** Debit kinds raise what the member owes, payments lower it; donations and unknown kinds do not count. */
export const SOLL: ReadonlySet<string> = new Set(['soll', 'gebuehr', 'vortrag']);
export const ZAHLUNG: ReadonlySet<string> = new Set([
  'zahlung',
  'zahlungGebuehr',
  // counter booking of a run (positive cents) lowers what the member owes
  'stornoSoll',
]);

/**
 * Balance of a fee account in cent on a day: debits minus payments of the bookings up to the day (a
 * booking without a date counts); positive = the member owes. Shared by the member detail and the
 * list of arrears.
 */
export function saldoCent(buchungen: readonly Objekt[], tag: Tag): number {
  let saldo = 0;
  // two devices may both have reversed one payment: only one reversal counts
  const storniert = new Set<string>();
  for (const bu of buchungen) {
    const buTag = wertAm(bu.felder.datum, tag);
    // a booking after the day has not happened yet: it must not take the reversal's place
    if (typeof buTag === 'string' && buTag !== '' && buTag > tag) continue;
    const von = bu.bezug.stornoVon;
    if (von !== undefined) {
      if (storniert.has(von)) continue;
      storniert.add(von);
    }
    const cent = Number(wertAm(bu.felder.betragCent, tag) ?? 0);
    const art = wertAm(bu.felder.art, tag);
    if (typeof art !== 'string') continue;
    if (SOLL.has(art)) saldo += cent;
    else if (ZAHLUNG.has(art)) saldo -= cent;
  }
  return saldo;
}

/**
 * Ids of the bookings reversed by the day and of their counter bookings (a second one of the same booking
 * too): reversed payments (`stornoVon`) and the debits of a reversed fee run (`storniertId`). Each pair
 * cancels out, so the claim a payment had covered, and an older open debt, keep their age.
 */
export function stornoPaare(buchungen: readonly Objekt[], tag: Tag): ReadonlySet<string> {
  const weg = new Set<string>();
  const ids = new Set(buchungen.map((bu) => bu.id));
  for (const bu of buchungen) {
    const { stornoVon, storniertId } = bu.bezug;
    // a counter booking of a run without its debit at hand stays: it still lowers what is owed
    const von =
      stornoVon ?? (storniertId !== undefined && ids.has(storniertId) ? storniertId : undefined);
    if (von === undefined) continue;
    const d = wertAm(bu.felder.datum, tag);
    if (typeof d === 'string' && d !== '' && d > tag) continue;
    weg.add(von);
    weg.add(bu.id);
  }
  return weg;
}

/** Date fields (`JJJJ-MM-TT`): the editor takes only days for these. */
const DATUMSFELDER = new Set([
  'geburtsdatum',
  'eintritt',
  'austritt',
  'kuendigungAm',
  'seit',
  'datum',
]);
export const istDatumsfeld = (feld: string) => DATUMSFELDER.has(feld);

/** A participation applies on the day unless its role has entries and none covers the day. */
export const nimmtTeil = (t: Objekt, tag: Tag) =>
  !t.felder.rolle?.length || wertAm(t.felder.rolle, tag) !== null;

/** The role on the day, else the last one entered (a participation that has ended keeps its role). */
const rolleVon = (t: Objekt, tag: Tag) =>
  text(t, 'rolle', tag) || String(t.felder.rolle?.at(-1)?.wert ?? '');

/** The member (person) with everything that belongs to them; `undefined` if the person is unknown. */
export function mitgliedDetail(b: Bestand, personId: string, tag: Tag): MitgliedDetail | undefined {
  const p = b.objekte.get(personId);
  if (p?.art !== 'person') return undefined;
  const alle = [...b.objekte.values()];
  const von = (art: Objektart, schluessel: string, id: string) =>
    alle.filter((o) => o.art === art && o.bezug[schluessel] === id);
  const name = (id: string) => {
    const o = b.objekte.get(id);
    if (!o) return id;
    const n = [text(o, 'vorname', tag), text(o, 'nachname', tag)].filter(Boolean).join(' ');
    return n || o.bezug.spgMitgliedId || id;
  };

  const anschriften = von('anschrift', 'personId', personId).map((o) =>
    ansicht(o, tag, o.bezug.art === 'post' ? 'Postanschrift' : 'Anschrift'),
  );
  const kontakte = von('kontakt', 'personId', personId).map((o) =>
    ansicht(
      o,
      tag,
      eigen(KONTAKTART, o.bezug.art ?? '')
        ? (KONTAKTART[o.bezug.art ?? ''] ?? 'Kontakt')
        : 'Kontakt',
    ),
  );
  const bankObjekte = von('bankverbindung', 'personId', personId);
  const banken = bankObjekte.map((o) => ansicht(o, tag, 'Bankverbindung'));
  const ruhendeMandate = von('mandat', 'personId', personId)
    .filter((o) => o.bezug.mitgliedschaftId === undefined)
    .map((o) => ansicht(o, tag, 'SEPA-Mandat (ruht, Angehörige/r)'));
  const ehrungen = von('ehrung', 'personId', personId).map((o) =>
    ansicht(o, tag, text(o, 'bezeichnung', tag) || 'Ehrung'),
  );
  // a document belongs to the person it is assigned to on the day (`zugeordnetPerson`), else to `bezug.personId`
  const dokumente = alle
    .filter(
      (o) =>
        o.art === 'dokument' &&
        (text(o, FELD_PERSON, tag) || (o.bezug.personId ?? '')) === personId,
    )
    .map((o) => ansicht(o, tag, text(o, 'name', tag) || 'Dokument'));

  const mitgliedschaften: MitgliedschaftAnsicht[] = [];
  for (const t of von('teilnahme', 'personId', personId)) {
    const m = b.objekte.get(t.bezug.mitgliedschaftId ?? '');
    if (!m) continue;
    const mid = m.id;
    const buchungen = von('kontobuchung', 'mitgliedschaftId', mid).sort((x, y) =>
      text(y, 'datum', tag).localeCompare(text(x, 'datum', tag)),
    );
    const saldo = saldoCent(buchungen, tag);
    mitgliedschaften.push({
      objekt: ansicht(m, tag, `Mitgliedschaft ${text(m, 'mitgliedsnummer', tag)}`),
      rolle: rolleVon(t, tag),
      gilt: nimmtTeil(t, tag),
      teilnahmeId: t.id,
      teilnehmer: von('teilnahme', 'mitgliedschaftId', mid).map((x) => ({
        personId: x.bezug.personId ?? '',
        name: name(x.bezug.personId ?? ''),
        rolle: rolleVon(x, tag),
        ich: x.bezug.personId === personId,
        gilt: nimmtTeil(x, tag),
      })),
      zuordnungen: von('beitragszuordnung', 'mitgliedschaftId', mid).map((z) => {
        const art = b.objekte.get(z.bezug.beitragsartId ?? '');
        const betrag = art ? wertAm(art.felder.betragJahr, tag) : null;
        const bez = art ? text(art, 'bezeichnung', tag) : '';
        return {
          ...ansicht(z, tag, 'Beitrag'),
          beitrag: [bez, betrag === null ? '' : `${euroDeutsch(Number(betrag))}/Jahr`]
            .filter(Boolean)
            .join(' · '),
        };
      }),
      mandate: von('mandat', 'mitgliedschaftId', mid).map((o) => ansicht(o, tag, 'SEPA-Mandat')),
      buchungen: buchungen.map((o) => ansicht(o, tag, text(o, 'text', tag) || 'Buchung')),
      saldoCent: saldo,
    });
  }

  const ids = new Set<string>([personId]);
  for (const x of [
    ...anschriften,
    ...kontakte,
    ...banken,
    ...ruhendeMandate,
    ...ehrungen,
    ...dokumente,
  ])
    ids.add(x.id);
  for (const t of von('teilnahme', 'personId', personId)) ids.add(t.id);
  for (const m of mitgliedschaften) {
    ids.add(m.objekt.id);
    for (const x of [...m.zuordnungen, ...m.mandate, ...m.buchungen]) ids.add(x.id);
  }
  return {
    personId,
    name: name(personId),
    person: ansicht(p, tag, 'Person'),
    anschriften,
    kontakte,
    banken,
    ruhendeMandate,
    mitgliedschaften,
    ehrungen,
    dokumente,
    verlauf: b.protokoll
      .filter((a) => ids.has(a.objektId))
      .sort((x, y) => y.erfasstAm.localeCompare(x.erfasstAm)),
  };
}
