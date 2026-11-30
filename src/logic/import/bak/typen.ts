// Values of the SQL Server column types as JavaScript values. Exact numbers (decimal, money) and
// integers beyond the safe range become strings, dates ISO strings, binary data hex strings.

export type Wert = string | number | boolean | null;

/** The system type ids (sys.types.system_type_id) the reader knows. */
export const TYP = {
  image: 34,
  text: 35,
  uniqueidentifier: 36,
  date: 40,
  time: 41,
  datetime2: 42,
  datetimeoffset: 43,
  tinyint: 48,
  smallint: 52,
  int: 56,
  smalldatetime: 58,
  real: 59,
  money: 60,
  datetime: 61,
  float: 62,
  sql_variant: 98,
  ntext: 99,
  bit: 104,
  decimal: 106,
  numeric: 108,
  smallmoney: 122,
  bigint: 127,
  varbinary: 165,
  varchar: 167,
  binary: 173,
  char: 175,
  timestamp: 189,
  nvarchar: 231,
  nchar: 239,
  xml: 241,
} as const;

export const TYPNAME: Readonly<Record<number, string>> = Object.fromEntries(
  Object.entries(TYP).map(([name, id]) => [id, name]),
);

/** Types whose values live outside the record as LOB data (a text pointer in the record). */
export const ALTE_LOB = new Set<number>([TYP.text, TYP.ntext, TYP.image]);

export interface Spaltentyp {
  readonly typ: number;
  /** Bytes in the record for fixed types; max length (-1 = max) for variable ones. */
  readonly laenge: number;
  readonly praezision: number;
  readonly skala: number;
}

export class TypFehler extends Error {}

const utf16 = new TextDecoder('utf-16le');
// SPG uses a Latin collation; varchar/char are Windows-1252 there.
const cp1252 = new TextDecoder('windows-1252');

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

function ganzzahl(v: bigint): number | string {
  return v >= BigInt(Number.MIN_SAFE_INTEGER) && v <= BigInt(Number.MAX_SAFE_INTEGER)
    ? Number(v)
    : v.toString();
}

/** Unsigned little-endian integer of any length. */
function uint(b: Uint8Array): bigint {
  let v = 0n;
  for (let i = b.length - 1; i >= 0; i--) v = (v << 8n) | BigInt(b[i] ?? 0);
  return v;
}

function mitKomma(v: bigint, skala: number): string {
  const negativ = v < 0n;
  const ziffern = (negativ ? -v : v).toString().padStart(skala + 1, '0');
  const text = skala > 0 ? `${ziffern.slice(0, -skala)}.${ziffern.slice(-skala)}` : ziffern;
  return negativ ? `-${text}` : text;
}

const TAG_MS = 86_400_000;
const BASIS_1900 = Date.UTC(1900, 0, 1);
const BASIS_0001 = Date.UTC(2000, 0, 1) - 730_119 * TAG_MS; // 0001-01-01 (proleptic Gregorian)

function iso(ms: number, mitZeit: boolean, nachkomma = ''): string {
  const d = new Date(ms);
  const jahr = d.getUTCFullYear().toString().padStart(4, '0');
  const datum = `${jahr}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
    d.getUTCDate(),
  ).padStart(2, '0')}`;
  if (!mitZeit) return datum;
  const zeit = [d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()]
    .map((x) => String(x).padStart(2, '0'))
    .join(':');
  return `${datum}T${zeit}${nachkomma}`;
}

/** Bytes of the time part of time/datetime2/datetimeoffset for a scale. */
export function zeitBytes(skala: number): number {
  return skala <= 2 ? 3 : skala <= 4 ? 4 : 5;
}

function zeitTeil(b: Uint8Array, skala: number): { ms: number; nachkomma: string } {
  const einheiten = uint(b); // units of 10^-skala seconds since midnight
  const teiler = 10n ** BigInt(skala);
  const sekunden = Number(einheiten / teiler);
  const rest = einheiten % teiler;
  // as SQL Server's own JSON shows them: a zero fraction is left out, any other keeps all `skala` digits
  const bruch = skala > 0 && rest > 0n ? rest.toString().padStart(skala, '0') : '';
  return { ms: sekunden * 1000, nachkomma: bruch ? `.${bruch}` : '' };
}

/** Bytes a fixed-length type takes in the record. */
export function festeLaenge(t: Spaltentyp): number {
  switch (t.typ) {
    case TYP.date:
      return 3;
    case TYP.time:
      return zeitBytes(t.skala);
    case TYP.datetime2:
      return zeitBytes(t.skala) + 3;
    case TYP.datetimeoffset:
      return zeitBytes(t.skala) + 5;
    default:
      return t.laenge;
  }
}

/** Decodes the bytes of one column. */
export function wertLesen(b: Uint8Array, t: Spaltentyp): Wert {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  switch (t.typ) {
    case TYP.tinyint:
      return b[0] ?? 0;
    case TYP.smallint:
      return dv.getInt16(0, true);
    case TYP.int:
      return dv.getInt32(0, true);
    case TYP.bigint:
      return ganzzahl(dv.getBigInt64(0, true));
    case TYP.bit:
      throw new TypFehler('bit wird über die Bitposition gelesen');
    case TYP.real:
      return dv.getFloat32(0, true);
    case TYP.float:
      return dv.getFloat64(0, true);
    case TYP.money:
      return mitKomma(dv.getBigInt64(0, true), 4);
    case TYP.smallmoney:
      return mitKomma(BigInt(dv.getInt32(0, true)), 4);
    case TYP.decimal:
    case TYP.numeric: {
      const betrag = uint(b.subarray(1));
      return mitKomma(b[0] === 1 ? betrag : -betrag, t.skala);
    }
    case TYP.datetime: {
      const tage = dv.getInt32(4, true);
      const ticks = dv.getUint32(0, true); // 1/300 s
      const ms = BASIS_1900 + tage * TAG_MS + Math.round((ticks * 10) / 3);
      const msTeil = new Date(ms).getUTCMilliseconds();
      return iso(ms, true, msTeil ? `.${String(msTeil).padStart(3, '0')}` : '');
    }
    case TYP.smalldatetime: {
      const minuten = dv.getUint16(0, true);
      const tage = dv.getUint16(2, true);
      return iso(BASIS_1900 + tage * TAG_MS + minuten * 60_000, true);
    }
    case TYP.date:
      return iso(BASIS_0001 + Number(uint(b.subarray(0, 3))) * TAG_MS, false);
    case TYP.time: {
      const z = zeitTeil(b, t.skala);
      return iso(z.ms, true, z.nachkomma).slice(11);
    }
    case TYP.datetime2: {
      const n = zeitBytes(t.skala);
      const z = zeitTeil(b.subarray(0, n), t.skala);
      const tage = Number(uint(b.subarray(n, n + 3)));
      return iso(BASIS_0001 + tage * TAG_MS + z.ms, true, z.nachkomma);
    }
    case TYP.datetimeoffset: {
      const n = zeitBytes(t.skala);
      const z = zeitTeil(b.subarray(0, n), t.skala);
      const tage = Number(uint(b.subarray(n, n + 3)));
      const versatz = dv.getInt16(n + 3, true); // minutes; the stored time is UTC
      const ms = BASIS_0001 + tage * TAG_MS + z.ms + versatz * 60_000;
      const vz = versatz < 0 ? '-' : '+';
      const a = Math.abs(versatz);
      return `${iso(ms, true, z.nachkomma)}${vz}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
    }
    case TYP.uniqueidentifier: {
      const h = hex(b);
      const r = (s: string) => (s.match(/../g) ?? []).reverse().join('');
      return `${r(h.slice(0, 8))}-${r(h.slice(8, 12))}-${r(h.slice(12, 16))}-${h.slice(16, 20)}-${h.slice(20)}`;
    }
    case TYP.nchar:
    case TYP.nvarchar:
    case TYP.ntext:
    case TYP.xml:
      // xml is stored as SQL Server's binary XML; shown as hex until a decoder exists
      return t.typ === TYP.xml ? hex(b) : utf16.decode(b);
    case TYP.char:
    case TYP.varchar:
    case TYP.text:
      return cp1252.decode(b);
    case TYP.binary:
    case TYP.varbinary:
    case TYP.image:
    case TYP.timestamp:
      return hex(b);
    default:
      throw new TypFehler(`Typ ${t.typ} unbekannt`);
  }
}
