// The table of contents of a ZIP file (the SPG backup is one). Pure logic on the bytes
// the IO layer reads: the end record (with ZIP64), then the central directory. Names without the
// UTF-8 flag are in an old DOS code page (SPG: cp437).

export class ZipFehler extends Error {}

export interface ZipEintrag {
  readonly name: string;
  readonly methode: number; // 0 stored, 8 deflate
  readonly gepackt: number;
  readonly entpackt: number;
  readonly crc32: number;
  /** Offset of the local header in the file. */
  readonly lokal: number;
  readonly verschluesselt: boolean;
}

export interface ZipEnde {
  readonly verzeichnisAb: number;
  readonly verzeichnisLaenge: number;
  readonly eintraege: number;
}

// cp437, bytes 0x80–0xFF
const CP437 =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';

export function cp437(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += x < 0x80 ? String.fromCharCode(x) : (CP437[x - 0x80] ?? '?');
  return s;
}

const u16 = (dv: DataView, at: number) => dv.getUint16(at, true);
const u32 = (dv: DataView, at: number) => dv.getUint32(at, true);
const u64 = (dv: DataView, at: number) => {
  const v = dv.getBigUint64(at, true);
  if (v > BigInt(Number.MAX_SAFE_INTEGER)) throw new ZipFehler('ZIP zu groß');
  return Number(v);
};

/**
 * Finds the end record in the last bytes of the file (`schwanz`, at most 64 KB + 98 bytes) and
 * reads where the central directory lies. `dateiLaenge` is the length of the whole file.
 */
export function endeLesen(schwanz: Uint8Array, dateiLaenge: number): ZipEnde {
  const dv = new DataView(schwanz.buffer, schwanz.byteOffset, schwanz.byteLength);
  const basis = dateiLaenge - schwanz.length;
  for (let at = schwanz.length - 22; at >= 0; at--) {
    if (u32(dv, at) !== 0x06054b50) continue;
    let eintraege = u16(dv, at + 10);
    let verzeichnisLaenge = u32(dv, at + 12);
    let verzeichnisAb = u32(dv, at + 16);
    // an end record counts only if its comment ends exactly at the end of the file; a signature
    // inside a comment is passed over
    if (at + 22 + u16(dv, at + 20) !== schwanz.length) continue;
    if (eintraege === 0xffff || verzeichnisAb === 0xffffffff || verzeichnisLaenge === 0xffffffff) {
      // ZIP64: the locator stands right before the end record
      const loc = at - 20;
      if (loc < 0 || u32(dv, loc) !== 0x07064b50) throw new ZipFehler('ZIP64-Verweis fehlt');
      const ende64 = u64(dv, loc + 8) - basis;
      if (ende64 < 0 || ende64 + 56 > schwanz.length || u32(dv, ende64) !== 0x06064b50) {
        throw new ZipFehler('ZIP64-Ende nicht lesbar');
      }
      eintraege = u64(dv, ende64 + 32);
      verzeichnisLaenge = u64(dv, ende64 + 40);
      verzeichnisAb = u64(dv, ende64 + 48);
    }
    if (verzeichnisAb + verzeichnisLaenge > dateiLaenge) {
      throw new ZipFehler('Inhaltsverzeichnis außerhalb der Datei');
    }
    return { verzeichnisAb, verzeichnisLaenge, eintraege };
  }
  throw new ZipFehler('Keine ZIP-Datei (Ende-Kennung fehlt)');
}

const utf8 = new TextDecoder('utf-8', { fatal: false });

/** The entries of the central directory. */
export function verzeichnisLesen(daten: Uint8Array, ende: ZipEnde): ZipEintrag[] {
  const dv = new DataView(daten.buffer, daten.byteOffset, daten.byteLength);
  const eintraege: ZipEintrag[] = [];
  let at = 0;
  for (let i = 0; i < ende.eintraege; i++) {
    if (at + 46 > daten.length || u32(dv, at) !== 0x02014b50) {
      throw new ZipFehler('Inhaltsverzeichnis beschädigt');
    }
    const flags = u16(dv, at + 8);
    const methode = u16(dv, at + 10);
    const crc32 = u32(dv, at + 16);
    let gepackt = u32(dv, at + 20);
    let entpackt = u32(dv, at + 24);
    const nameLaenge = u16(dv, at + 28);
    const extraLaenge = u16(dv, at + 30);
    const kommentarLaenge = u16(dv, at + 32);
    // name, extra field and comment must lie inside the directory before anything is read from them
    if (at + 46 + nameLaenge + extraLaenge + kommentarLaenge > daten.length) {
      throw new ZipFehler('Inhaltsverzeichnis beschädigt');
    }
    let lokal = u32(dv, at + 42);
    const nameBytes = daten.subarray(at + 46, at + 46 + nameLaenge);
    const name = flags & 0x800 ? utf8.decode(nameBytes) : cp437(nameBytes);
    // ZIP64 extra field: the values that are 0xFFFFFFFF, in this order
    let e = at + 46 + nameLaenge;
    const eEnde = e + extraLaenge;
    while (e + 4 <= eEnde) {
      const id = u16(dv, e);
      const n = u16(dv, e + 2);
      if (id === 1) {
        let f = e + 4;
        const ende = Math.min(eEnde, e + 4 + n);
        const lesen = () => {
          if (f + 8 > ende) throw new ZipFehler(`${name}: ZIP64-Zusatzfeld zu kurz`);
          const w = u64(dv, f);
          f += 8;
          return w;
        };
        if (entpackt === 0xffffffff) entpackt = lesen();
        if (gepackt === 0xffffffff) gepackt = lesen();
        if (lokal === 0xffffffff) lokal = lesen();
      }
      e += 4 + n;
    }
    eintraege.push({
      name,
      methode,
      gepackt,
      entpackt,
      crc32,
      lokal,
      verschluesselt: (flags & 1) !== 0,
    });
    at = eEnde + kommentarLaenge;
  }
  return eintraege;
}

/** Where the data of an entry starts, from its local header (30 bytes + name + extra). */
export function datenAb(lokalerKopf: Uint8Array, eintrag: ZipEintrag): number {
  const dv = new DataView(lokalerKopf.buffer, lokalerKopf.byteOffset, lokalerKopf.byteLength);
  if (lokalerKopf.length < 30 || u32(dv, 0) !== 0x04034b50) {
    throw new ZipFehler(`Eintrag ${eintrag.name}: lokaler Kopf fehlt`);
  }
  return eintrag.lokal + 30 + u16(dv, 26) + u16(dv, 28);
}

const TABELLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** CRC-32 (IEEE) over pieces: start with `CRC_START`, finish with `crcFertig`. */
export const CRC_START = 0xffffffff;
export function crcWeiter(c: number, b: Uint8Array): number {
  for (const x of b) c = (TABELLE[(c ^ x) & 0xff] ?? 0) ^ (c >>> 8);
  return c >>> 0;
}
export const crcFertig = (c: number) => (c ^ 0xffffffff) >>> 0;
export const crc32 = (b: Uint8Array) => crcFertig(crcWeiter(CRC_START, b));
