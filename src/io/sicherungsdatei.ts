// Getting the `.bak` out of the file the user picked: the SPG ZIP (it can be large; only the backup
// entry is unpacked, with the browser's own deflate) or a bare `.bak`. Nothing leaves the device.
import {
  CRC_START,
  ZipFehler,
  crcFertig,
  crcWeiter,
  datenAb,
  endeLesen,
  verzeichnisLesen,
  type ZipEintrag,
} from '../logic/import/zip';

const bytes = async (datei: Blob, von: number, bis: number) =>
  new Uint8Array(await datei.slice(von, bis).arrayBuffer());

export interface Ausgepackt {
  readonly name: string;
  readonly daten: Uint8Array;
  /** Every entry of the ZIP (names only), empty for a bare `.bak`. */
  readonly inhalt: readonly ZipEintrag[];
  /** SPG's `BackUpDatum.txt` (the time of the backup), if there is one. */
  readonly info?: string;
}

/**
 * Upper limit for the unpacked size of one entry, checked before any memory is reserved for it.
 * A backup can be a few hundred MB; a manipulated central directory must not make the browser
 * allocate gigabytes.
 */
export const MAX_ENTPACKT_BYTES = 256 * 1024 * 1024;

async function eintragLesen(datei: Blob, e: ZipEintrag): Promise<Uint8Array> {
  if (e.verschluesselt) throw new ZipFehler(`${e.name}: verschlüsselt`);
  if (e.entpackt > MAX_ENTPACKT_BYTES)
    throw new ZipFehler(
      `${e.name}: angegebene entpackte Größe (${e.entpackt} Byte) liegt über der Obergrenze von 256 MB`,
    );
  // the declared size is only believed within what the packing method can produce
  const hoechstens = e.methode === 0 ? e.gepackt : e.gepackt * 1032;
  if (e.entpackt > hoechstens || (e.methode === 0 && e.entpackt !== e.gepackt))
    throw new ZipFehler(`${e.name}: angegebene Größe passt nicht zur gepackten Größe`);
  const kopf = await bytes(datei, e.lokal, e.lokal + 30 + 65535 * 2);
  const ab = datenAb(kopf, e);
  const roh = datei.slice(ab, ab + e.gepackt);
  let strom: ReadableStream<Uint8Array>;
  if (e.methode === 0) strom = roh.stream();
  else if (e.methode === 8)
    strom = roh.stream().pipeThrough(new DecompressionStream('deflate-raw'));
  else throw new ZipFehler(`${e.name}: Packverfahren ${e.methode} unbekannt`);
  const out = new Uint8Array(e.entpackt);
  let at = 0;
  let crc = CRC_START;
  const leser = strom.getReader();
  for (;;) {
    const { done, value } = await leser.read();
    if (done) break;
    if (at + value.length > out.length) throw new ZipFehler(`${e.name}: größer als angegeben`);
    out.set(value, at);
    at += value.length;
    crc = crcWeiter(crc, value);
  }
  if (at !== out.length) throw new ZipFehler(`${e.name}: kürzer als angegeben`);
  if (crcFertig(crc) !== e.crc32) throw new ZipFehler(`${e.name}: Prüfsumme stimmt nicht`);
  return out;
}

/** The backup inside the picked file. */
export async function sicherungAusDatei(
  datei: Blob & { readonly name: string },
): Promise<Ausgepackt> {
  const anfang = await bytes(datei, 0, 4);
  const istZip = anfang[0] === 0x50 && anfang[1] === 0x4b;
  if (!istZip) return { name: datei.name, daten: await bytes(datei, 0, datei.size), inhalt: [] };
  const schwanzLaenge = Math.min(datei.size, 65_536 + 98);
  const ende = endeLesen(await bytes(datei, datei.size - schwanzLaenge, datei.size), datei.size);
  const inhalt = verzeichnisLesen(
    await bytes(datei, ende.verzeichnisAb, ende.verzeichnisAb + ende.verzeichnisLaenge),
    ende,
  );
  const namen = new Set<string>();
  for (const e of inhalt) {
    if (namen.has(e.name)) throw new ZipFehler(`${e.name}: im ZIP doppelt vorhanden`);
    namen.add(e.name);
  }
  const bak = inhalt.filter((e) => !e.name.includes('/') && e.name.toLowerCase().endsWith('.bak'));
  if (bak.length !== 1) {
    throw new ZipFehler(
      bak.length === 0
        ? 'Im ZIP liegt keine .bak-Datei auf oberster Ebene.'
        : 'Im ZIP liegen mehrere .bak-Dateien.',
    );
  }
  const infoEintrag = inhalt.find(
    (e) => !e.name.includes('/') && e.name.toLowerCase().endsWith('.txt') && e.entpackt < 4096,
  );
  const info = infoEintrag
    ? new TextDecoder('windows-1252').decode(await eintragLesen(datei, infoEintrag))
    : undefined;
  const eintrag = bak[0];
  if (!eintrag) throw new ZipFehler('Im ZIP liegt keine .bak-Datei.');
  return {
    name: eintrag.name,
    daten: await eintragLesen(datei, eintrag),
    inhalt,
    ...(info !== undefined ? { info } : {}),
  };
}
