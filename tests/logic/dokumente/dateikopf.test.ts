import { describe, expect, it } from 'vitest';
import { dateikopfPasst } from '../../../src/logic/dokumente/datei';

const bytes = (...werte: number[]): Uint8Array => new Uint8Array(werte);
const text = (s: string): Uint8Array => new TextEncoder().encode(s);
const ZIP = [0x50, 0x4b, 0x03, 0x04];
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPG = [0xff, 0xd8, 0xff, 0xe0];
const MELDUNG = (endung: string) => `Der Inhalt passt nicht zur Dateiendung ‚.${endung}‘.`;

describe('file header matches the extension', () => {
  it('PDF starts with %PDF-', () => {
    expect(dateikopfPasst('Vertrag.pdf', text('%PDF-1.7\n...'))).toBeUndefined();
    expect(dateikopfPasst('Vertrag.pdf', bytes(...PNG, 0x00))).toBe(MELDUNG('pdf'));
  });

  it('PNG needs its eight signature bytes', () => {
    expect(dateikopfPasst('Foto.png', bytes(...PNG, 0x00, 0x00))).toBeUndefined();
    expect(dateikopfPasst('Foto.png', bytes(...JPG, 0x00, 0x00))).toBe(MELDUNG('png'));
  });

  it('JPG and JPEG start with FF D8 FF', () => {
    expect(dateikopfPasst('Scan.jpg', bytes(...JPG, 0x00))).toBeUndefined();
    expect(dateikopfPasst('Scan.jpeg', bytes(...JPG, 0x00))).toBeUndefined();
    expect(dateikopfPasst('Scan.jpeg', text('%PDF-1.4'))).toBe(MELDUNG('jpeg'));
  });

  it('GIF starts with GIF87a or GIF89a', () => {
    expect(dateikopfPasst('Bild.gif', text('GIF87a....'))).toBeUndefined();
    expect(dateikopfPasst('Bild.gif', text('GIF89a....'))).toBeUndefined();
    expect(dateikopfPasst('Bild.gif', bytes(...PNG))).toBe(MELDUNG('gif'));
  });

  it('OOXML and OpenDocument files are ZIP containers', () => {
    for (const e of ['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp']) {
      expect(dateikopfPasst(`Liste.${e}`, bytes(...ZIP, 0x14, 0x00))).toBeUndefined();
      expect(dateikopfPasst(`Liste.${e}`, text('%PDF-1.4'))).toBe(MELDUNG(e));
    }
  });

  it('old Office files start with the OLE signature', () => {
    for (const e of ['doc', 'xls', 'ppt']) {
      expect(dateikopfPasst(`Alt.${e}`, bytes(...OLE, 0x00))).toBeUndefined();
      expect(dateikopfPasst(`Alt.${e}`, bytes(...ZIP, 0x00))).toBe(MELDUNG(e));
    }
  });

  it('the extension is compared in lower case', () => {
    expect(dateikopfPasst('BILD.PNG', bytes(...PNG))).toBeUndefined();
    expect(dateikopfPasst('BILD.PNG', bytes(...JPG))).toBe(MELDUNG('png'));
  });
});

describe('text kinds: no executable, no binary', () => {
  it('a Windows executable (MZ) under .txt is refused', () => {
    expect(dateikopfPasst('Notiz.txt', bytes(0x4d, 0x5a, 0x90, 0x00))).toBe(MELDUNG('txt'));
  });

  it('an ELF binary under .csv is refused', () => {
    expect(dateikopfPasst('Liste.csv', bytes(0x7f, 0x45, 0x4c, 0x46, 0x02))).toBe(MELDUNG('csv'));
  });

  it('a NUL byte within the first 8 KB under .csv is refused', () => {
    const inhalt = text('Nr;Name\n1;Mia\n');
    const mitNul = new Uint8Array(inhalt.length + 1);
    mitNul.set(inhalt, 0);
    mitNul[inhalt.length] = 0x00;
    expect(dateikopfPasst('Liste.csv', mitNul)).toBe(MELDUNG('csv'));
  });

  it('plain text passes, and a NUL after the first 8 KB is not judged', () => {
    expect(dateikopfPasst('Notiz.txt', text('Hallo Welt, ä ö ü ß'))).toBeUndefined();
    const lang = new Uint8Array(9000).fill(0x61);
    lang[8500] = 0x00;
    expect(dateikopfPasst('Notiz.txt', lang)).toBeUndefined();
  });

  it('RTF must start with {\\rtf', () => {
    expect(dateikopfPasst('Brief.rtf', text('{\\rtf1\\ansi Hallo}'))).toBeUndefined();
    expect(dateikopfPasst('Brief.rtf', text('Hallo, kein RTF'))).toBe(MELDUNG('rtf'));
  });
});

describe('no verdict', () => {
  it('an unknown extension is not judged', () => {
    expect(dateikopfPasst('Daten.xyz', bytes(0x00, 0x01, 0x02))).toBeUndefined();
    expect(dateikopfPasst('Scan.tif', bytes(0x00, 0x01))).toBeUndefined();
  });
});
