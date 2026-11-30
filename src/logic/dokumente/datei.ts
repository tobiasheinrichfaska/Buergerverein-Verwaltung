// Document files: limits, allowed kinds, cleaning of the file name and the file's
// identifier (SHA-256 of the content). Pure logic; the content itself is kept by `io/dokumentablage`.

/** owner decision 2026-11-20: at most 10 MB per file. */
export const MAX_DATEI_BYTES = 10 * 1024 * 1024;
/** owner decision 2026-11-20: warning from 500 MB in total on the device. */
export const WARNSCHWELLE_BYTES = 500 * 1024 * 1024;

export class DokumentFehler extends Error {}

/** Allowed file kinds: extension → media type. Executables, scripts and web pages are not on it. */
const ERLAUBT: Readonly<Record<string, string>> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  txt: 'text/plain',
  csv: 'text/csv',
  rtf: 'application/rtf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
};

/** Named so the refusal can say why (a file with such an extension is never accepted). */
const AUSFUEHRBAR = new Set([
  'exe', 'com', 'bat', 'cmd', 'msi', 'scr', 'dll', 'lnk', 'js', 'mjs', 'vbs', 'vbe', 'ps1',
  'sh', 'jar', 'apk', 'app', 'reg', 'hta', 'html', 'htm', 'svg', 'xhtml',
]); // prettier-ignore

const MAX_NAME = 120;

/** The extension in lower case without the dot, or `''`. */
export function endung(name: string): string {
  const i = name.lastIndexOf('.');
  return i <= 0 ? '' : name.slice(i + 1).toLowerCase();
}

/**
 * A safe display and download name: no path, no control or reserved characters, no leading dots,
 * at most 120 characters (the extension is kept); `dokument` when nothing is left.
 */
export function dateinameBereinigen(roh: string): string {
  let n = roh.normalize('NFC');
  n = n.slice(Math.max(n.lastIndexOf('/'), n.lastIndexOf('\\')) + 1);
  // eslint-disable-next-line no-control-regex
  n = n.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_');
  // invisible direction marks ("evil\u202Egnp.exe" reads as "evilexe.png") and zero-width characters
  n = n.replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\u061c\ufeff]/g, '');
  n = n
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '');
  if (n === '') return 'dokument';
  if (n.length > MAX_NAME) {
    const e = endung(n);
    const dot = e === '' || e.length > 10 ? '' : `.${e}`;
    n = n.slice(0, MAX_NAME - dot.length).trimEnd() + dot;
  }
  return n;
}

export interface DateiAngaben {
  readonly name: string;
  readonly groesse: number;
  /** As the browser reports it; may be empty. */
  readonly medientyp?: string;
}

export interface GeprueftDatei {
  readonly name: string;
  readonly medientyp: string;
}

/** Checks size and kind; returns the cleaned name and the media type, or throws `DokumentFehler`. */
export function dateiPruefen(d: DateiAngaben): GeprueftDatei {
  if (!Number.isInteger(d.groesse) || d.groesse < 0) throw new DokumentFehler('Ungültige Größe');
  if (d.groesse === 0) throw new DokumentFehler('Die Datei ist leer');
  if (d.groesse > MAX_DATEI_BYTES)
    throw new DokumentFehler(
      `Die Datei ist zu groß (${megabyte(d.groesse)}, erlaubt sind höchstens ${megabyte(MAX_DATEI_BYTES)})`,
    );
  const name = dateinameBereinigen(d.name);
  const e = endung(name);
  if (AUSFUEHRBAR.has(e))
    throw new DokumentFehler(
      `Dateien vom Typ „.${e}“ (ausführbar oder Webseite) sind nicht erlaubt`,
    );
  const erwartet = ERLAUBT[e];
  if (erwartet === undefined)
    throw new DokumentFehler(
      'Erlaubt sind PDF, Bilder, Text- und Office-Dateien (.pdf, .png, .jpg, .txt, .docx, .xlsx …)',
    );
  const gemeldet = (d.medientyp ?? '').toLowerCase().split(';')[0]?.trim() ?? '';
  const neutral = gemeldet === '' || gemeldet === 'application/octet-stream';
  // jpeg/jpg and the like: the extension decides, but a clearly different family is refused
  if (
    !neutral &&
    gemeldet.split('/')[0] !== erwartet.split('/')[0] &&
    !gemeldet.startsWith('application/')
  )
    throw new DokumentFehler('Dateiendung und Dateityp passen nicht zusammen');
  return { name, medientyp: erwartet };
}

const PDF_KOPF = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const PNG_KOPF = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPG_KOPF = [0xff, 0xd8, 0xff];
const GIF87_KOPF = [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]; // GIF87a
const GIF89_KOPF = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]; // GIF89a
const ZIP_KOPF = [0x50, 0x4b, 0x03, 0x04]; // PK\x03\x04
const OLE_KOPF = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const MZ_KOPF = [0x4d, 0x5a]; // Windows executable
const ELF_KOPF = [0x7f, 0x45, 0x4c, 0x46]; // ELF executable
const RTF_KOPF = [0x7b, 0x5c, 0x72, 0x74, 0x66]; // {\rtf

/** Fixed formats: the allowed leading bytes per extension. */
const KOPFE: ReadonlyMap<string, readonly (readonly number[])[]> = new Map([
  ['pdf', [PDF_KOPF]],
  ['png', [PNG_KOPF]],
  ['jpg', [JPG_KOPF]],
  ['jpeg', [JPG_KOPF]],
  ['gif', [GIF87_KOPF, GIF89_KOPF]],
  ['docx', [ZIP_KOPF]],
  ['xlsx', [ZIP_KOPF]],
  ['pptx', [ZIP_KOPF]],
  ['odt', [ZIP_KOPF]],
  ['ods', [ZIP_KOPF]],
  ['odp', [ZIP_KOPF]],
  ['doc', [OLE_KOPF]],
  ['xls', [OLE_KOPF]],
  ['ppt', [OLE_KOPF]],
]);

/** Text kinds: refused when they are executables or contain a NUL byte in their first 8 KB. */
const TEXTE = new Set(['txt', 'csv', 'rtf']);
const NUL_PRUEFBEREICH = 8 * 1024;

function beginntMit(bytes: Uint8Array, kopf: readonly number[]): boolean {
  return bytes.length >= kopf.length && kopf.every((x, i) => bytes[i] === x);
}

/**
 * Checks that the content fits the file's extension (not only the name): a fixed format must start
 * with its signature; a text kind must not be an executable or binary; RTF must start with `{\rtf`.
 * Returns `undefined` when it fits or when there is no verdict (unknown extension), else a German message.
 */
export function dateikopfPasst(name: string, bytes: Uint8Array): string | undefined {
  const e = endung(dateinameBereinigen(name));
  const meldung = `Der Inhalt passt nicht zur Dateiendung ‚.${e}‘.`;
  const kopfe = KOPFE.get(e);
  if (kopfe !== undefined) return kopfe.some((k) => beginntMit(bytes, k)) ? undefined : meldung;
  if (!TEXTE.has(e)) return undefined;
  if (beginntMit(bytes, MZ_KOPF) || beginntMit(bytes, ELF_KOPF)) return meldung;
  const ende = Math.min(bytes.length, NUL_PRUEFBEREICH);
  for (let i = 0; i < ende; i++) if (bytes[i] === 0) return meldung;
  if (e === 'rtf' && !beginntMit(bytes, RTF_KOPF)) return meldung;
  return undefined;
}

/** Megabytes with one decimal and a German comma: `2,5 MB`. */
export function megabyte(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

/** SHA-256 of the content as lower-case hex: the file's identifier (same content = same file). */
export async function kennungVon(inhalt: Uint8Array): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new Uint8Array(inhalt));
  return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export const istKennung = (s: string): boolean => /^[0-9a-f]{64}$/.test(s);

export type Fuellstand = 'ok' | 'warnung';

/** `warnung` from 500 MB in total. */
export function fuellstand(gesamtBytes: number): Fuellstand {
  return gesamtBytes >= WARNSCHWELLE_BYTES ? 'warnung' : 'ok';
}
