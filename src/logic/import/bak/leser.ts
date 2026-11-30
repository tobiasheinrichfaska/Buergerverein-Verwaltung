// Reading the user tables of an uncompressed SQL Server backup, from SQL Server 2005
// on (SPG writes 2014). Pure logic: bytes in, tables out; nothing leaves the device.
//
// Way: the pages of the last backup set → the boot page (1:9) names the first page of
// sysallocunits → the system base tables (sysallocunits, sysrowsets, sysschobjs, syscolpars,
// sysrscols), whose record layouts are fixed and written out here → per user table its rowset, its
// allocation unit and its columns (name and type from syscolpars, place in the record from
// sysrscols) → every data page of that allocation unit (recognised by the page header) → records.

import { istNull, satzLesen, SatzFehler, SATZART, type Datensatz } from './datensatz';
import {
  KOPF,
  SEITENTYP,
  seitenFinden,
  slotOffset,
  zeigerLesen,
  zeigerText,
  zuordnungseinheit,
  type Seite,
} from './seiten';
import {
  ALTE_LOB,
  TYP,
  TYPNAME,
  festeLaenge,
  wertLesen,
  type Spaltentyp,
  type Wert,
} from './typen';
import { lobLesen } from './lob';
import { gesperrtAllgemein } from './gesperrt';

export class BakFehler extends Error {}

export interface Spalte extends Spaltentyp {
  readonly name: string;
  readonly typName: string;
  readonly nullbar: boolean;
}

export interface Tabelle {
  readonly objektId: number;
  readonly schemaId: number;
  readonly name: string;
  /** Allocation unit of the data (from sysallocunits), if the table has one. */
  readonly zuordnung?: string;
  readonly spalten: readonly Spalte[];
  readonly zeilen: readonly (readonly Wert[])[];
  /** What could not be read, in words (per column and kind, with a count). */
  readonly probleme: readonly string[];
}

export interface Sicherung {
  readonly datenbank: string;
  /** Internal database version (SQL Server 2014 = 782). */
  readonly version: number;
  readonly backupSaetze: number;
  readonly tabellen: readonly Tabelle[];
}

// --- fixed layouts of the system base tables (offsets from the record start) ---

const i8 = (s: Datensatz, at: number) =>
  new DataView(s.roh.buffer, s.roh.byteOffset, s.roh.byteLength).getBigInt64(at, true);
const i4 = (s: Datensatz, at: number) =>
  new DataView(s.roh.buffer, s.roh.byteOffset, s.roh.byteLength).getInt32(at, true);
const i2 = (s: Datensatz, at: number) =>
  new DataView(s.roh.buffer, s.roh.byteOffset, s.roh.byteLength).getInt16(at, true);
const u1 = (s: Datensatz, at: number) => s.roh[at] ?? 0;
const utf16 = new TextDecoder('utf-16le');
const nameAus = (s: Datensatz, index: number) => {
  const v = s.variabel[index];
  return v ? utf16.decode(v.daten) : '';
};

interface Zuordnung {
  readonly auid: string;
  readonly typ: number;
  readonly besitzer: string;
}
interface Rowset {
  readonly id: string;
  readonly objekt: number;
  readonly index: number;
  /** 0 none, 1 ROW, 2 PAGE. */
  readonly kompression: number;
}
interface Objekt {
  readonly id: number;
  readonly name: string;
  readonly schema: number;
  readonly typ: string;
}
interface Spaltenbeschreibung {
  readonly objekt: number;
  readonly id: number;
  readonly name: string;
  readonly typ: number;
  readonly laenge: number;
  readonly praezision: number;
  readonly skala: number;
  readonly status: number;
}
interface Ablage {
  readonly rowset: string;
  /** = syscolpars.colid of the column. */
  readonly spalte: number;
  /** >0: byte offset of a fixed column; <0: -(index + 1) of a variable column. */
  readonly offset: number;
  readonly nullbit: number;
  readonly bitpos: number;
}

const SYSALLOCUNITS = '458752'; // object 7, index 0 → 7 << 16

/** Every live record of the data pages of one allocation unit. */
function saetzeVon(seiten: readonly Seite[], fehler: (text: string) => void): Datensatz[] {
  const saetze: Datensatz[] = [];
  for (const { kopf, daten } of seiten) {
    for (let i = 0; i < kopf.slots; i++) {
      const offset = slotOffset(daten, i);
      if (offset === 0) continue;
      if (offset < KOPF || offset >= kopf.freiAb) {
        fehler('Slot zeigt außerhalb der Daten');
        continue;
      }
      try {
        const satz = satzLesen(daten, offset);
        if (satz.art === SATZART.primaer || satz.art === SATZART.weitergeleitet) saetze.push(satz);
      } catch (e) {
        if (!(e instanceof SatzFehler)) throw e;
        fehler(e.message);
      }
    }
  }
  return saetze;
}

/** Reads the user tables of a backup file. */
export interface LeseOptionen {
  /** Columns whose values are never decoded (the import module's list); the general name rule always applies. */
  readonly gesperrt?: (spaltenname: string) => boolean;
}

export function sicherungLesen(datei: Uint8Array, optionen: LeseOptionen = {}): Sicherung {
  const gesperrt = (n: string) => gesperrtAllgemein(n) || (optionen.gesperrt?.(n) ?? false);
  const { seiten, saetze: backupSaetze } = seitenFinden(datei);
  if (seiten.size === 0) {
    throw new BakFehler(
      'Keine Datenbankseiten gefunden – keine unkomprimierte SQL-Server-Sicherung?',
    );
  }
  const boot = seiten.get('1:9');
  if (!boot || boot.kopf.typ !== SEITENTYP.boot) throw new BakFehler('Bootseite (1:9) fehlt');
  const bootSatz = boot.daten.subarray(KOPF);
  const version = (bootSatz[4] ?? 0) | ((bootSatz[5] ?? 0) << 8);
  if (version < 611) {
    throw new BakFehler(`Datenbankversion ${version}: erst ab SQL Server 2005 (611) lesbar`);
  }
  // nchar(128), padded with blanks (2022 pads with U+2020 pairs)
  const datenbank =
    utf16
      .decode(bootSatz.subarray(52, 52 + 256))
      .split(String.fromCharCode(0))[0]
      ?.replace(/[\s\u2020]+$/u, '') ?? '';
  const ersteAllocSeite = zeigerLesen(bootSatz, 516);

  // data pages per allocation unit (from their headers)
  const nachEinheit = new Map<string, Seite[]>();
  for (const seite of seiten.values()) {
    if (seite.kopf.typ !== SEITENTYP.daten) continue;
    const au = zuordnungseinheit(seite.kopf);
    const liste = nachEinheit.get(au) ?? [];
    liste.push(seite);
    nachEinheit.set(au, liste);
  }
  if (
    !nachEinheit
      .get(SYSALLOCUNITS)
      ?.some((s) => zeigerText(s.kopf.seite) === zeigerText(ersteAllocSeite))
  ) {
    throw new BakFehler('sysallocunits nicht an der Stelle, die die Bootseite nennt');
  }
  const ohneFehler = () => undefined;
  const systemSaetze = (au: string) => saetzeVon(nachEinheit.get(au) ?? [], ohneFehler);

  const einheiten: Zuordnung[] = systemSaetze(SYSALLOCUNITS).map((s) => ({
    auid: i8(s, 4).toString(),
    typ: u1(s, 12),
    besitzer: i8(s, 13).toString(),
  }));
  const rowsetsAu = '327680'; // sysrowsets: object 5 → 5 << 16
  const rowsets: Rowset[] = systemSaetze(rowsetsAu).map((s) => ({
    id: i8(s, 4).toString(),
    objekt: i4(s, 13),
    index: i4(s, 17),
    kompression: u1(s, 39),
  }));
  const datenEinheit = (objekt: number) => {
    const rs = rowsets.find((r) => r.objekt === objekt && (r.index === 0 || r.index === 1));
    if (!rs) return undefined;
    const au = einheiten.find((e) => e.besitzer === rs.id && e.typ === 1);
    return au ? { rowset: rs.id, auid: au.auid, kompression: rs.kompression } : undefined;
  };
  const systemTabelle = (objekt: number, name: string) => {
    const e = datenEinheit(objekt);
    if (!e) throw new BakFehler(`Systemtabelle ${name} nicht gefunden`);
    return systemSaetze(e.auid);
  };
  const objekte: Objekt[] = systemTabelle(34, 'sysschobjs').map((s) => ({
    id: i4(s, 4),
    schema: i4(s, 8),
    typ: String.fromCharCode(u1(s, 17), u1(s, 18)).trim(),
    name: nameAus(s, 0),
  }));
  const spalten: Spaltenbeschreibung[] = systemTabelle(41, 'syscolpars').map((s) => ({
    objekt: i4(s, 4),
    id: i4(s, 10),
    typ: u1(s, 14),
    laenge: i2(s, 19),
    praezision: u1(s, 21),
    skala: u1(s, 22),
    status: i4(s, 27),
    name: nameAus(s, 0),
  }));
  const ablagen: Ablage[] = systemSaetze('196608') // sysrscols: object 3 → 3 << 16
    .map((s) => ({
      rowset: i8(s, 4).toString(),
      spalte: i4(s, 12),
      offset: (i4(s, 44) << 16) >> 16,
      // both pack the leaf value into the low 16 bits (2022: the key columns carry more above)
      nullbit: i4(s, 48) & 0xffff,
      bitpos: i2(s, 52),
    }));
  if (objekte.length === 0 || spalten.length === 0 || ablagen.length === 0) {
    throw new BakFehler('Systemtabellen leer – Aufbau der Sicherung unbekannt');
  }

  const lobSeiten = new Map<string, Seite>();
  for (const [k, s] of seiten) {
    if (s.kopf.typ === SEITENTYP.textMix || s.kopf.typ === SEITENTYP.textBaum) lobSeiten.set(k, s);
  }

  const tabellen: Tabelle[] = [];
  for (const objekt of objekte
    .filter((o) => o.typ === 'U')
    .sort((a, b) => a.name.localeCompare(b.name))) {
    const probleme = new Map<string, number>();
    const melden = (text: string) => probleme.set(text, (probleme.get(text) ?? 0) + 1);
    const einheit = datenEinheit(objekt.id);
    const eigeneSpalten = spalten.filter((c) => c.objekt === objekt.id).sort((a, b) => a.id - b.id);
    const ablageVon = new Map(
      ablagen.filter((a) => a.rowset === einheit?.rowset).map((a) => [a.spalte, a]),
    );
    const tabSpalten: (Spalte & { ablage?: Ablage; berechnet: boolean })[] = eigeneSpalten.map(
      (c) => {
        const ablage = ablageVon.get(c.id);
        return {
          name: c.name,
          typ: c.typ,
          typName: TYPNAME[c.typ] ?? `typ${c.typ}`,
          laenge: c.laenge,
          praezision: c.praezision,
          skala: c.skala,
          nullbar: (c.status & 1) === 0, // status bit 1 = NOT NULL in syscolpars
          berechnet: (c.status & 0x10) !== 0,
          ...(ablage ? { ablage } : {}),
        };
      },
    );
    const zeilen: Wert[][] = [];
    if (einheit && einheit.kompression > 0) {
      // row and page compression store records in another format (SPG uses none, spg-katalog.json)
      melden(
        `Tabelle ${einheit.kompression === 1 ? 'zeilen' : 'seiten'}komprimiert – wird nicht gelesen`,
      );
    } else if (einheit) {
      for (const satz of saetzeVon(nachEinheit.get(einheit.auid) ?? [], melden)) {
        zeilen.push(
          tabSpalten.map((sp) => {
            // locked columns are never decoded (passwords, keys): not even in memory
            if (gesperrt(sp.name)) return null;
            const a = sp.ablage;
            if (!a) {
              // a computed column that is not persisted has no place in the record
              if (sp.berechnet) return null;
              melden(`Spalte ${sp.name}: Ablage im Datensatz unbekannt`);
              return null;
            }
            if (!sp.nullbar && a.nullbit > satz.spalten) {
              // a NOT NULL column added later: the record may not hold it, its default is unknown
              melden(`Spalte ${sp.name}: im Datensatz nicht vorhanden (später hinzugefügt?)`);
              return null;
            }
            if (a.nullbit > 0 && istNull(satz, a.nullbit)) return null;
            try {
              if (a.offset > 0) {
                if (sp.typ === TYP.bit) {
                  return (((satz.roh[a.offset] ?? 0) >> a.bitpos) & 1) === 1;
                }
                const n = festeLaenge(sp);
                if (a.offset + n > satz.roh.length) {
                  melden(`Spalte ${sp.name}: hinter dem Satzende`);
                  return null;
                }
                return wertLesen(satz.roh.subarray(a.offset, a.offset + n), sp);
              }
              const v = satz.variabel[-a.offset - 1];
              // trailing empty columns are not stored; NULL was checked above
              if (!v) return wertLesen(new Uint8Array(0), sp);
              if (v.ausgelagert || ALTE_LOB.has(sp.typ)) {
                const bytes = lobLesen(v.daten, v.ausgelagert && !ALTE_LOB.has(sp.typ), lobSeiten);
                if (bytes === undefined) {
                  melden(`Spalte ${sp.name}: ausgelagerter Wert nicht lesbar`);
                  return null;
                }
                return wertLesen(bytes, sp);
              }
              return wertLesen(v.daten, sp);
            } catch (e) {
              melden(`Spalte ${sp.name}: ${e instanceof Error ? e.message : String(e)}`);
              return null;
            }
          }),
        );
      }
    }
    // without a rowset the table has no storage (e.g. tables SQL Server ships in the schema `sys`):
    // no rows, no problem
    tabellen.push({
      objektId: objekt.id,
      schemaId: objekt.schema,
      name: objekt.name,
      ...(einheit ? { zuordnung: einheit.auid } : {}),
      spalten: tabSpalten.map(({ name, typ, typName, laenge, praezision, skala, nullbar }) => ({
        name,
        typ,
        typName,
        laenge,
        praezision,
        skala,
        nullbar,
      })),
      zeilen,
      probleme: [...probleme].map(([text, n]) => (n > 1 ? `${text} (${n}×)` : text)),
    });
  }
  return { datenbank, version, backupSaetze, tabellen };
}
