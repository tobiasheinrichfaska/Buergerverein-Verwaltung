import { deflateRawSync } from 'node:zlib';
import {
  ZipFehler,
  cp437,
  crc32,
  datenAb,
  endeLesen,
  verzeichnisLesen,
} from '../../../src/logic/import/zip';

interface Teil {
  name: Uint8Array;
  daten: Uint8Array;
  gepackt: boolean;
  utf8?: boolean;
}

/** A small ZIP built by hand (stored and deflated entries). */
function zip(teile: Teil[]): Uint8Array {
  const lokale: Uint8Array[] = [];
  const zentral: Uint8Array[] = [];
  let at = 0;
  for (const t of teile) {
    const inhalt = t.gepackt ? new Uint8Array(deflateRawSync(t.daten)) : t.daten;
    const flags = t.utf8 ? 0x800 : 0;
    const kopf = new Uint8Array(30 + t.name.length);
    const k = new DataView(kopf.buffer);
    k.setUint32(0, 0x04034b50, true);
    k.setUint16(6, flags, true);
    k.setUint16(8, t.gepackt ? 8 : 0, true);
    k.setUint32(14, crc32(t.daten), true);
    k.setUint32(18, inhalt.length, true);
    k.setUint32(22, t.daten.length, true);
    k.setUint16(26, t.name.length, true);
    kopf.set(t.name, 30);
    const z = new Uint8Array(46 + t.name.length);
    const v = new DataView(z.buffer);
    v.setUint32(0, 0x02014b50, true);
    v.setUint16(8, flags, true);
    v.setUint16(10, t.gepackt ? 8 : 0, true);
    v.setUint32(16, crc32(t.daten), true);
    v.setUint32(20, inhalt.length, true);
    v.setUint32(24, t.daten.length, true);
    v.setUint16(28, t.name.length, true);
    v.setUint32(42, at, true);
    z.set(t.name, 46);
    lokale.push(kopf, inhalt);
    zentral.push(z);
    at += kopf.length + inhalt.length;
  }
  const zLaenge = zentral.reduce((n, z) => n + z.length, 0);
  const ende = new Uint8Array(22);
  const e = new DataView(ende.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, teile.length, true);
  e.setUint16(10, teile.length, true);
  e.setUint32(12, zLaenge, true);
  e.setUint32(16, at, true);
  const alle = [...lokale, ...zentral, ende];
  const out = new Uint8Array(alle.reduce((n, x) => n + x.length, 0));
  let p = 0;
  for (const x of alle) {
    out.set(x, p);
    p += x.length;
  }
  return out;
}

const text = (s: string) => new TextEncoder().encode(s);

describe('ZIP table of contents', () => {
  const daten = text('x'.repeat(5000));
  const datei = zip([
    { name: text('verein_2026.bak'), daten, gepackt: true },
    // „Kündigung.pdf“ in cp437 (ü = 0x81), as SPG writes its names
    {
      name: new Uint8Array([0x4b, 0x81, 0x6e, 0x64, 0x2e, 0x70, 0x64, 0x66]),
      daten: text('pdf'),
      gepackt: false,
    },
    { name: text('Größe.txt'), daten: text('t'), gepackt: false, utf8: true },
  ]);

  it('finds the directory and lists the entries; names in cp437 or UTF-8', () => {
    const ende = endeLesen(datei.subarray(Math.max(0, datei.length - 65_634)), datei.length);
    expect(ende.eintraege).toBe(3);
    const liste = verzeichnisLesen(
      datei.subarray(ende.verzeichnisAb, ende.verzeichnisAb + ende.verzeichnisLaenge),
      ende,
    );
    expect(liste.map((e) => e.name)).toEqual(['verein_2026.bak', 'Künd.pdf', 'Größe.txt']);
    expect(liste[0]).toMatchObject({ methode: 8, entpackt: 5000, lokal: 0, verschluesselt: false });
    expect(liste[0]?.gepackt).toBeLessThan(5000);
    const erster = liste[0];
    if (!erster) throw new Error('kein Eintrag');
    expect(datenAb(datei.subarray(0, 100), erster)).toBe(30 + 'verein_2026.bak'.length);
  });

  it('refuses what is no ZIP', () => {
    expect(() => endeLesen(new Uint8Array(100), 100)).toThrow(ZipFehler);
  });

  it('cp437 and CRC-32', () => {
    expect(cp437(new Uint8Array([0x84, 0x94, 0x81, 0xe1]))).toBe('äöüß');
    expect(crc32(text('123456789'))).toBe(0xcbf43926);
  });
});

describe('hostile ZIP data', () => {
  it('a ZIP64 extra field that is too short for the value it announces is refused', () => {
    const d = zip([{ name: text('a'), daten: text('abc'), gepackt: false }]);
    const lokal = d.subarray(0, 34);
    const zentral = d.subarray(34, 34 + 47);
    const ende = d.slice(34 + 47);
    const z = new Uint8Array(zentral.length + 4);
    z.set(zentral.subarray(0, 46 + 1));
    const dv = new DataView(z.buffer);
    dv.setUint32(24, 0xffffffff, true); // size says: look in the ZIP64 field
    dv.setUint16(30, 4, true); // extra field length
    dv.setUint16(47, 1, true); // id 1 (ZIP64) …
    dv.setUint16(49, 0, true); // … with no room for the value
    const e = new DataView(ende.buffer);
    e.setUint32(12, z.length, true);
    const alles = new Uint8Array(lokal.length + z.length + ende.length);
    alles.set(lokal);
    alles.set(z, lokal.length);
    alles.set(ende, lokal.length + z.length);
    const kopf = endeLesen(alles, alles.length);
    expect(() =>
      verzeichnisLesen(
        alles.subarray(kopf.verzeichnisAb, kopf.verzeichnisAb + kopf.verzeichnisLaenge),
        kopf,
      ),
    ).toThrow(ZipFehler);
  });
});
