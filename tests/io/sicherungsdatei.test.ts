// Unpacking limits of the picked ZIP (`sicherungsdatei.ts`), with small synthetic archives.
import { describe, expect, it } from 'vitest';
import { MAX_ENTPACKT_BYTES, sicherungAusDatei } from '../../src/io/sicherungsdatei';
import { ZipFehler, crc32 } from '../../src/logic/import/zip';

interface Teil {
  name: string;
  daten: Uint8Array;
  /** Declared unpacked size in the central directory, if it should lie. */
  erklaert?: number;
}

/** A ZIP of stored entries; the declared unpacked size can be changed. */
function zip(teile: Teil[]): File {
  const lokale: Uint8Array[] = [];
  const zentral: Uint8Array[] = [];
  let at = 0;
  for (const t of teile) {
    const name = new TextEncoder().encode(t.name);
    const kopf = new Uint8Array(30 + name.length);
    const k = new DataView(kopf.buffer);
    k.setUint32(0, 0x04034b50, true);
    k.setUint32(14, crc32(t.daten), true);
    k.setUint32(18, t.daten.length, true);
    k.setUint32(22, t.daten.length, true);
    k.setUint16(26, name.length, true);
    kopf.set(name, 30);
    const z = new Uint8Array(46 + name.length);
    const v = new DataView(z.buffer);
    v.setUint32(0, 0x02014b50, true);
    v.setUint32(16, crc32(t.daten), true);
    v.setUint32(20, t.daten.length, true);
    v.setUint32(24, t.erklaert ?? t.daten.length, true);
    v.setUint16(28, name.length, true);
    v.setUint32(42, at, true);
    z.set(name, 46);
    lokale.push(kopf, t.daten);
    zentral.push(z);
    at += kopf.length + t.daten.length;
  }
  const zLaenge = zentral.reduce((n, z) => n + z.length, 0);
  const ende = new Uint8Array(22);
  const e = new DataView(ende.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, teile.length, true);
  e.setUint16(10, teile.length, true);
  e.setUint32(12, zLaenge, true);
  e.setUint32(16, at, true);
  return new File([...lokale, ...zentral, ende] as BlobPart[], 'test.zip');
}

const bak = new TextEncoder().encode('inhalt');

describe('unpacking a backup ZIP', () => {
  it('reads a plain archive', async () => {
    const r = await sicherungAusDatei(zip([{ name: 'a.bak', daten: bak }]));
    expect(r.name).toBe('a.bak');
    expect(r.daten).toEqual(bak);
  });

  it('caps one entry at 256 MB', () => {
    expect(MAX_ENTPACKT_BYTES).toBe(256 * 1024 * 1024);
  });

  it('refuses a declared size above the cap before reading anything', async () => {
    const datei = zip([{ name: 'a.bak', daten: bak, erklaert: MAX_ENTPACKT_BYTES + 1 }]);
    await expect(sicherungAusDatei(datei)).rejects.toThrow(/Obergrenze von 256 MB/);
  });

  it('refuses a declared size above 1032 times the packed size', async () => {
    const datei = zip([{ name: 'a.bak', daten: bak, erklaert: bak.length * 1032 + 1 }]);
    await expect(sicherungAusDatei(datei)).rejects.toThrow(ZipFehler);
  });

  it('refuses duplicate entry names', async () => {
    const datei = zip([
      { name: 'a.bak', daten: bak },
      { name: 'a.bak', daten: bak },
    ]);
    await expect(sicherungAusDatei(datei)).rejects.toThrow(/doppelt/);
  });
});
