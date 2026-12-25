// Running an evaluation: source rows → filter → sort → group → table. Pure logic over the
// stock; nothing is changed.
import { alterAm } from '../ansichten/familien';
import { zaehlendeZuordnungen } from '../ansichten/beitragsarten';

export { alterAm };
import { hauptanschriftenAm } from '../ansichten/hauptanschrift';
import { saldoCent } from '../ansichten/mitgliedDetail';
import { mitgliederliste, type Mitgliedszeile } from '../ansichten/mitgliederliste';
import { beendetAm, inCent, inKraftAm, SATZ_FELD } from '../modell/beitraege';
import { istTag, wertAm } from '../modell/eintraege';
import type { Bestand, Objekt, Tag } from '../modell/typen';
import { FELD_ZUSAMMENGEFUEHRT } from '../modell/zusammenfuehren';
import {
  AuswertungFehler,
  definitionPruefen,
  wertLesen,
  type Bedingung,
  type Definition,
} from './definition';
import { spalteFinden, type Quelle, type Spaltenart } from './katalog';

/** A cell: text, whole number (cent for amounts), day or nothing. */
export type Zelle = string | number | null;

export interface TabellenSpalte {
  readonly id: string;
  readonly ueberschrift: string;
  readonly art: Spaltenart;
}

export interface Gruppe {
  /** Shown value of the group column (`(leer)` for none). */
  readonly schluessel: string;
  readonly zeilen: readonly (readonly Zelle[])[];
  readonly anzahl: number;
  /** Sums of the summed columns (cent for amounts). */
  readonly summen: Readonly<Record<string, number>>;
}

export interface Tabelle {
  readonly name: string;
  readonly quelle: Quelle;
  readonly tag: Tag;
  readonly spalten: readonly TabellenSpalte[];
  /** In final order (grouped: group after group). */
  readonly zeilen: readonly (readonly Zelle[])[];
  /** Empty when the definition has no grouping. */
  readonly gruppen: readonly Gruppe[];
  readonly anzahl: number;
  /** Sums over all rows; empty when none are asked for. */
  readonly summen: Readonly<Record<string, number>>;
  /** Group column heading when grouped. */
  readonly gruppenSpalte?: string;
}

interface Zeile {
  readonly werte: Readonly<Record<string, Zelle>>;
  /** `personId|mitgliedschaftId` for the condition „member on the day“. */
  readonly schluessel?: string;
}

const text = (w: unknown): string => (w === null || w === undefined ? '' : String(w));
const leerZuNull = (s: string): string | null => (s === '' ? null : s);

function wert(o: Objekt | undefined, feld: string, tag: Tag): string {
  return o ? text(wertAm(o.felder[feld], tag)) : '';
}

/** Everything a source needs, looked up once per run. */
function sichtAuf(b: Bestand, tag: Tag) {
  const objekteVon = (art: Objekt['art']) => [...b.objekte.values()].filter((o) => o.art === art);
  const anschrift = hauptanschriftenAm(b, tag);
  const kontakt = new Map<string, Map<string, string>>();
  for (const o of objekteVon('kontakt')) {
    const p = o.bezug.personId ?? '';
    const w = wert(o, 'wert', tag);
    if (w === '') continue;
    const m = kontakt.get(p) ?? new Map<string, string>();
    if (!m.has(o.bezug.art ?? '')) m.set(o.bezug.art ?? '', w);
    kontakt.set(p, m);
  }
  const bank = new Map<string, string>();
  for (const o of objekteVon('bankverbindung')) {
    const p = o.bezug.personId ?? '';
    const iban = wert(o, 'iban', tag);
    if (iban !== '' && !bank.has(p)) bank.set(p, iban);
  }
  const zuordnungen = new Map<string, Objekt[]>();
  for (const o of objekteVon('beitragszuordnung')) {
    if (!inKraftAm(o, tag)) continue;
    const seit = wert(o, 'seit', tag);
    if (seit !== '' && seit > tag) continue;
    const m = o.bezug.mitgliedschaftId ?? '';
    zuordnungen.set(m, [...(zuordnungen.get(m) ?? []), o]);
  }
  return { anschrift, kontakt, bank, zuordnungen };
}

type Sicht = ReturnType<typeof sichtAuf>;

function personenWerte(
  b: Bestand,
  s: Sicht,
  tag: Tag,
  personId: string,
  nummer: string,
): Record<string, Zelle> {
  const p = b.objekte.get(personId);
  const a = s.anschrift.get(personId);
  const k = s.kontakt.get(personId);
  const nach = wert(p, 'nachname', tag);
  const vor = wert(p, 'vorname', tag);
  const geburt = wert(p, 'geburtsdatum', tag);
  return {
    nummer: leerZuNull(nummer),
    name: leerZuNull(nach + (vor ? `, ${vor}` : '')),
    nachname: leerZuNull(nach),
    vorname: leerZuNull(vor),
    strasse: leerZuNull(
      [wert(a, 'strasse', tag), wert(a, 'hausnummer', tag)].filter(Boolean).join(' '),
    ),
    plz: leerZuNull(wert(a, 'plz', tag)),
    ort: leerZuNull(wert(a, 'ort', tag)),
    email: leerZuNull(k?.get('email') ?? ''),
    telefon: leerZuNull(k?.get('telefon') ?? ''),
    mobil: leerZuNull(k?.get('mobil') ?? ''),
    geburtsdatum: leerZuNull(geburt),
    alter: geburt ? alterAm(geburt, tag) : null,
    iban: leerZuNull(s.bank.get(personId) ?? ''),
  };
}

/** SPG's honour kind „GS“ as it stands in the field `ehrungsart`. */
const EHRUNGSART_GS = 'gs';

/**
 * Honours per person that exist on the day: awarded on or before it (SPG has no validity; an honour
 * without a day counts always). Names in the order of the day, each only once.
 */
function ehrungenAm(b: Bestand, tag: Tag): Map<string, { namen: string[]; gs: boolean }> {
  const liste: { personId: string; datum: string; name: string; gs: boolean }[] = [];
  for (const o of b.objekte.values()) {
    if (o.art !== 'ehrung' || !o.bezug.personId) continue;
    const art = wert(o, 'ehrungsart', tag);
    const name = wert(o, 'bezeichnung', tag) || art;
    if (art === '' && name === '') continue;
    const datum = wert(o, 'datum', tag);
    if (datum !== '' && datum > tag) continue;
    liste.push({
      personId: o.bezug.personId,
      datum,
      name,
      gs: art.trim().toLowerCase() === EHRUNGSART_GS,
    });
  }
  liste.sort((x, y) => x.datum.localeCompare(y.datum) || x.name.localeCompare(y.name, 'de'));
  const aus = new Map<string, { namen: string[]; gs: boolean }>();
  for (const e of liste) {
    const p = aus.get(e.personId) ?? { namen: [], gs: false };
    if (e.name !== '' && !p.namen.includes(e.name)) p.namen.push(e.name);
    if (e.gs) p.gs = true;
    aus.set(e.personId, p);
  }
  return aus;
}

/**
 * The head of every membership as the rows of the member list show it on the day: who is `haupt` then. A
 * membership that has left has no roles any more; there it is who was `haupt` on the leaving day.
 */
function hauptDerZeilen(
  b: Bestand,
  tag: Tag,
  zeilen: readonly Mitgliedszeile[],
): (z: Mitgliedszeile) => boolean {
  // one row per membership, so that the balance counts once: a person who was removed and taken in again
  // has two, and before the day of a merge both entries of a duplicate are listed (the kept one counts)
  const zusammengefuehrt = (z: Mitgliedszeile) =>
    (b.objekte.get(z.personId)?.felder[FELD_ZUSAMMENGEFUEHRT]?.length ?? 0) > 0;
  const kopf = new Map<string, Mitgliedszeile>();
  const nehmen = (z: Mitgliedszeile) => {
    const bisher = kopf.get(z.mitgliedschaftId);
    if (!bisher || (zusammengefuehrt(bisher) && !zusammengefuehrt(z)))
      kopf.set(z.mitgliedschaftId, z);
  };
  for (const z of zeilen) if (z.rolle === 'haupt') nehmen(z);
  const ausgetreten = new Map(
    zeilen
      .filter((z) => z.austritt !== '' && z.austritt < tag && !kopf.has(z.mitgliedschaftId))
      .map((z) => [z.mitgliedschaftId, z.austritt]),
  );
  const zeileVon = new Map(zeilen.map((z) => [`${z.personId}|${z.mitgliedschaftId}`, z]));
  for (const o of b.objekte.values()) {
    if (o.art !== 'teilnahme') continue;
    const mid = o.bezug.mitgliedschaftId ?? '';
    const austritt = ausgetreten.get(mid);
    if (austritt === undefined || wert(o, 'rolle', austritt) !== 'haupt') continue;
    const zeile = zeileVon.get(`${o.bezug.personId}|${mid}`);
    if (zeile) nehmen(zeile);
  }
  const koepfe = new Set(kopf.values());
  return (z) => koepfe.has(z);
}

function mitgliederZeilen(b: Bestand, tag: Tag, s: Sicht): Zeile[] {
  const ehrungen = ehrungenAm(b, tag);
  const zeilen = mitgliederliste(b, tag);
  // balance per membership: the member detail's own rule (MIT-13: a reversal after the day must not
  // take the place of one before it)
  const buchungen = new Map<string, Objekt[]>();
  for (const o of b.objekte.values()) {
    if (o.art !== 'kontobuchung') continue;
    const m = o.bezug.mitgliedschaftId ?? '';
    buchungen.set(m, [...(buchungen.get(m) ?? []), o]);
  }
  const saldo = new Map([...buchungen].map(([m, l]) => [m, saldoCent(l, tag)]));
  const istHaupt = hauptDerZeilen(b, tag, zeilen);
  return zeilen.map((z: Mitgliedszeile) => {
    const m = b.objekte.get(z.mitgliedschaftId);
    const eigene = (s.zuordnungen.get(z.mitgliedschaftId) ?? []).filter((o) =>
      o.bezug.personId ? o.bezug.personId === z.personId : istHaupt(z),
    );
    // an ended fee type is not charged any more: neither named nor summed
    const arten = eigene
      .map((o) => b.objekte.get(o.bezug.beitragsartId ?? ''))
      .filter((a) => !a || !beendetAm(a, tag));
    const namen = arten.map((a) => wert(a, 'bezeichnung', tag) || (a?.bezug.code ?? ''));
    let jahr = 0;
    let hatSatz = false;
    for (const a of arten) {
      const satz = a ? wertAm(a.felder[SATZ_FELD], tag) : null;
      if (typeof satz === 'number') {
        jahr += inCent(satz);
        hatSatz = true;
      }
    }
    // the payer's bank account counts for a dependant, who has none of their own
    const zahler = wert(m, 'zahlerPersonId', tag);
    const werte = personenWerte(b, s, tag, z.personId, z.nummer);
    const ehre = ehrungen.get(z.personId);
    if (werte.iban === null && zahler) werte.iban = leerZuNull(s.bank.get(zahler) ?? '');
    return {
      schluessel: `${z.personId}|${z.mitgliedschaftId}`,
      werte: {
        ...werte,
        art: leerZuNull(z.art),
        rolle: leerZuNull(z.rolle),
        eintritt: leerZuNull(z.eintritt),
        austritt: leerZuNull(z.austritt),
        beitragsart: leerZuNull(namen.join(' + ')),
        jahresbeitrag: hatSatz ? jahr : null,
        // only on the head's row, so that sums do not count a family twice
        saldo: istHaupt(z) ? (saldo.get(z.mitgliedschaftId) ?? 0) : null,
        ehrungen: leerZuNull((ehre?.namen ?? []).join(', ')),
        ehrungGs: ehre?.gs ? 'Ja' : 'Nein',
      },
    };
  });
}

function personenZeilen(b: Bestand, tag: Tag, s: Sicht): Zeile[] {
  const nummer = new Map<string, string>();
  for (const z of mitgliederliste(b, tag))
    if (!nummer.has(z.personId)) nummer.set(z.personId, z.nummer);
  const aus: Zeile[] = [];
  for (const p of b.objekte.values()) {
    if (p.art !== 'person' || wert(p, FELD_ZUSAMMENGEFUEHRT, tag) !== '') continue;
    aus.push({
      werte: {
        ...personenWerte(b, s, tag, p.id, nummer.get(p.id) ?? p.bezug.spgMitgliedId ?? ''),
        geschlecht: leerZuNull(wert(p, 'geschlecht', tag)),
        geloescht: leerZuNull(wert(p, 'geloescht', tag)),
      },
    });
  }
  return aus;
}

function zuordnungsZeilen(b: Bestand, tag: Tag, s: Sicht): Zeile[] {
  const haupt = new Map<string, Mitgliedszeile>();
  const person = new Map<string, Mitgliedszeile>();
  for (const z of mitgliederliste(b, tag)) {
    if (z.rolle === 'haupt' && !haupt.has(z.mitgliedschaftId)) haupt.set(z.mitgliedschaftId, z);
    person.set(`${z.personId}|${z.mitgliedschaftId}`, z);
  }
  const aus: Zeile[] = [];
  // like the Soll of the fee types: only assignments of memberships active on the day
  const zaehlend = new Set(zaehlendeZuordnungen(b, tag).map((o) => o.id));
  for (const [mid, liste] of s.zuordnungen) {
    for (const o of liste) {
      if (!zaehlend.has(o.id)) continue;
      const z = o.bezug.personId ? person.get(`${o.bezug.personId}|${mid}`) : haupt.get(mid);
      const a = b.objekte.get(o.bezug.beitragsartId ?? '');
      if (a && beendetAm(a, tag)) continue;
      const satz = a ? wertAm(a.felder[SATZ_FELD], tag) : null;
      aus.push({
        werte: {
          nummer: leerZuNull(z?.nummer ?? ''),
          name: leerZuNull(z ? z.nachname + (z.vorname ? `, ${z.vorname}` : '') : ''),
          beitragsartCode: leerZuNull(a?.bezug.code ?? ''),
          beitragsart: leerZuNull(wert(a, 'bezeichnung', tag)),
          satz: typeof satz === 'number' ? inCent(satz) : null,
          zahlweise: leerZuNull(wert(o, 'zahlweise', tag)),
          status: leerZuNull(wert(o, 'status', tag)),
          seit: leerZuNull(wert(o, 'seit', tag)),
        },
      });
    }
  }
  return aus;
}

function buchungsZeilen(b: Bestand, tag: Tag): Zeile[] {
  const person = new Map<string, Mitgliedszeile>();
  // a fee or payment row of the membership itself names its head (MIT-6); a dependant's own fee keeps the
  // dependant (`bezug.personId`)
  const haupt = new Map<string, Mitgliedszeile>();
  for (const z of mitgliederliste(b, tag)) {
    if (!person.has(z.personId)) person.set(z.personId, z);
    if (z.rolle === 'haupt' && (!haupt.has(z.mitgliedschaftId) || z.aktiv))
      haupt.set(z.mitgliedschaftId, z);
  }
  const aus: Zeile[] = [];
  for (const o of b.objekte.values()) {
    if (o.art !== 'kontobuchung') continue;
    const datum = wert(o, 'datum', tag);
    if (datum !== '' && datum > tag) continue;
    const mid = o.bezug.mitgliedschaftId ?? '';
    const eigene = person.get(o.bezug.personId ?? '');
    const z = eigene ?? haupt.get(mid);
    const cent = wertAm(o.felder.betragCent, tag);
    aus.push({
      werte: {
        nummer: leerZuNull(
          eigene?.nummer ?? (wert(b.objekte.get(mid), 'mitgliedsnummer', tag) || z?.nummer || ''),
        ),
        name: leerZuNull(z ? z.nachname + (z.vorname ? `, ${z.vorname}` : '') : ''),
        datum: leerZuNull(datum),
        buchungsart: leerZuNull(wert(o, 'art', tag)),
        betrag: typeof cent === 'number' ? cent : null,
        text: leerZuNull(wert(o, 'text', tag)),
      },
    });
  }
  return aus;
}

const klein = (s: string) => s.toLocaleLowerCase('de');

function vergleichen(art: Spaltenart, a: Zelle, c: Zelle): number {
  if (typeof a === 'number' && typeof c === 'number') return a - c;
  return art === 'text' || art === 'datum'
    ? text(a).localeCompare(text(c), 'de')
    : Number(a) - Number(c);
}

function bedingungErfuellt(
  quelle: Quelle,
  c: Bedingung,
  z: Zeile,
  aktivAm: (tag: Tag) => ReadonlySet<string>,
  stichtag: Tag,
): boolean {
  if (c.operator === 'aktiv') return aktivAm(c.wert ?? stichtag).has(z.schluessel ?? '');
  const sp = spalteFinden(quelle, c.spalte ?? '');
  if (!sp) throw new AuswertungFehler(`Unbekannte Spalte „${c.spalte}“`);
  const w = z.werte[sp.id] ?? null;
  if (c.operator === 'leer') return w === null;
  if (c.operator === 'nichtLeer') return w !== null;
  // an empty value is allowed for text equals/not equal: it means the cell is empty / not empty
  if (sp.art === 'text' && (c.wert ?? '') === '') {
    const istLeer = w === null || text(w) === '';
    if (c.operator === 'gleich') return istLeer;
    if (c.operator === 'ungleich') return !istLeer;
  }
  if (c.operator === 'ungleich' && w === null) return true;
  if (w === null) return false;
  if (sp.art === 'text') {
    const soll = klein(c.wert ?? '');
    const ist = klein(text(w));
    if (c.operator === 'gleich') return ist === soll;
    if (c.operator === 'ungleich') return ist !== soll;
    return ist.includes(soll);
  }
  const x = wertLesen(sp.art, c.wert ?? '');
  const y = c.operator === 'zwischen' ? wertLesen(sp.art, c.bis ?? '') : undefined;
  if (x === undefined) return false;
  const v = vergleichen(sp.art, w, x);
  switch (c.operator) {
    case 'gleich':
      return v === 0;
    case 'ungleich':
      return v !== 0;
    case 'groesser':
      return v > 0;
    case 'kleiner':
      return v < 0;
    case 'zwischen':
      return y !== undefined && v >= 0 && vergleichen(sp.art, w, y) <= 0;
    default:
      return false;
  }
}

/** Display text of a cell (days as `TT.MM.JJJJ`, amounts as `1.234,50`, nothing as ''). */
export function zelleText(art: Spaltenart, w: Zelle): string {
  if (w === null) return '';
  if (art === 'datum') {
    const s = String(w);
    return istTag(s) ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}` : s;
  }
  if (art === 'betrag') return betragText(Number(w));
  return String(w);
}

/** Cent as German euro text without a currency sign: `-1.234,50`. */
export function betragText(cent: number): string {
  const minus = cent < 0 ? '-' : '';
  const a = Math.abs(cent);
  const euro = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${minus}${euro},${String(a % 100).padStart(2, '0')}`;
}

/**
 * Runs a definition on a day: the stock as it stands on `tag` (members active on that day, amounts of that
 * day). The definition is checked first (a stored one is data from outside). Throws `AuswertungFehler`.
 */
/** Does a definition use the IBAN anywhere (column, condition, sort key, group, sum)? */
export function definitionNutztIban(d: Definition): boolean {
  return (
    d.spalten.some((s) => s.id === 'iban') ||
    (d.filter?.bedingungen ?? []).some((c) => c.spalte === 'iban') ||
    (d.sortierung ?? []).some((k) => k.spalte === 'iban') ||
    d.gruppierung?.spalte === 'iban' ||
    (d.summen ?? []).includes('iban')
  );
}

export interface AusfuehrenOptionen {
  /**
   * May the IBAN be read? Owner decision 28 (2026-11-28): only with the read right of „Mitglieder“. Without it a
   * definition that uses the IBAN is refused (default: allowed, for callers that checked the right).
   */
  readonly ibanErlaubt?: boolean;
}

export function auswertungAusfuehren(
  b: Bestand,
  definition: Definition,
  tag: Tag,
  optionen: AusfuehrenOptionen = {},
): Tabelle {
  if (!istTag(tag)) throw new AuswertungFehler('Stichtag: kein gültiger Tag');
  const d = definitionPruefen(definition);
  if (optionen.ibanErlaubt === false && definitionNutztIban(d))
    throw new AuswertungFehler(
      'Die IBAN darf nur mit dem Leserecht „Mitglieder“ ausgewertet werden. Nehmen Sie die Spalte IBAN heraus.',
    );
  const s = sichtAuf(b, tag);
  let zeilen: Zeile[] =
    d.quelle === 'mitglieder'
      ? mitgliederZeilen(b, tag, s)
      : d.quelle === 'personen'
        ? personenZeilen(b, tag, s)
        : d.quelle === 'beitragszuordnungen'
          ? zuordnungsZeilen(b, tag, s)
          : buchungsZeilen(b, tag);

  const cache = new Map<Tag, ReadonlySet<string>>();
  const aktivAm = (t: Tag): ReadonlySet<string> => {
    let m = cache.get(t);
    if (!m) {
      m = new Set(
        mitgliederliste(b, t)
          .filter((x) => x.aktiv)
          .map((x) => `${x.personId}|${x.mitgliedschaftId}`),
      );
      cache.set(t, m);
    }
    return m;
  };
  const f = d.filter;
  if (f && f.bedingungen.length > 0) {
    const pruefen = (z: Zeile, c: Bedingung) => bedingungErfuellt(d.quelle, c, z, aktivAm, tag);
    zeilen = zeilen.filter((z) =>
      f.verknuepfung === 'und'
        ? f.bedingungen.every((c) => pruefen(z, c))
        : f.bedingungen.some((c) => pruefen(z, c)),
    );
  }

  // sort: group column first (when grouped, in the direction of its own sort key if there is one), then the
  // sort keys; empty cells always last
  const gruppe = d.gruppierung?.spalte;
  const schluessel = [
    ...(gruppe !== undefined
      ? [
          {
            spalte: gruppe,
            richtung: d.sortierung?.find((k) => k.spalte === gruppe)?.richtung ?? ('auf' as const),
          },
        ]
      : []),
    ...(d.sortierung ?? []),
  ];
  if (schluessel.length > 0) {
    const arten = schluessel.map((k) => spalteFinden(d.quelle, k.spalte)?.art ?? 'text');
    zeilen = [...zeilen].sort((x, y) => {
      for (const [i, k] of schluessel.entries()) {
        const a = x.werte[k.spalte] ?? null;
        const c = y.werte[k.spalte] ?? null;
        if (a === null && c === null) continue;
        if (a === null) return 1;
        if (c === null) return -1;
        const v = vergleichen(arten[i] ?? 'text', a, c);
        if (v !== 0) return k.richtung === 'auf' ? v : -v;
      }
      return 0;
    });
  }

  const spalten: TabellenSpalte[] = d.spalten.map((sp) => {
    const k = spalteFinden(d.quelle, sp.id);
    return { id: sp.id, ueberschrift: sp.ueberschrift ?? k?.name ?? sp.id, art: k?.art ?? 'text' };
  });
  const summenSpalten = d.summen ?? [];
  const summiere = (rows: readonly Zeile[]): Record<string, number> => {
    const aus: Record<string, number> = {};
    for (const id of summenSpalten)
      aus[id] = rows.reduce((n, r) => n + Number(r.werte[id] ?? 0), 0);
    return aus;
  };
  const projekt = (z: Zeile): Zelle[] => spalten.map((sp) => z.werte[sp.id] ?? null);

  let gruppen: Gruppe[] = [];
  if (d.gruppierung) {
    const gs = spalteFinden(d.quelle, d.gruppierung.spalte);
    const aufgeteilt: { schluessel: string; rows: Zeile[] }[] = [];
    for (const z of zeilen) {
      const w = z.werte[d.gruppierung.spalte] ?? null;
      const name = w === null ? '(leer)' : zelleText(gs?.art ?? 'text', w);
      const letzte = aufgeteilt[aufgeteilt.length - 1];
      if (letzte?.schluessel === name) letzte.rows.push(z);
      else aufgeteilt.push({ schluessel: name, rows: [z] });
    }
    gruppen = aufgeteilt.map((g) => ({
      schluessel: g.schluessel,
      zeilen: g.rows.map(projekt),
      anzahl: g.rows.length,
      summen: summiere(g.rows),
    }));
  }
  const gruppenName =
    d.gruppierung &&
    (spalten.find((x) => x.id === d.gruppierung?.spalte)?.ueberschrift ??
      spalteFinden(d.quelle, d.gruppierung.spalte)?.name);
  return {
    name: d.name,
    quelle: d.quelle,
    tag,
    spalten,
    zeilen: gruppen.length > 0 ? gruppen.flatMap((g) => g.zeilen) : zeilen.map(projekt),
    gruppen,
    anzahl: zeilen.length,
    summen: summiere(zeilen),
    ...(gruppenName ? { gruppenSpalte: gruppenName } : {}),
  };
}
