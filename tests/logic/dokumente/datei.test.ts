import { describe, expect, it } from 'vitest';
import {
  DokumentFehler,
  MAX_DATEI_BYTES,
  WARNSCHWELLE_BYTES,
  dateiPruefen,
  dateinameBereinigen,
  fuellstand,
  kennungVon,
} from '../../../src/logic/dokumente/datei';

describe('file name cleaning', () => {
  it('drops paths, control and reserved characters', () => {
    expect(dateinameBereinigen('C:\\x\\..\\Rechnung 2026.pdf')).toBe('Rechnung 2026.pdf');
    expect(dateinameBereinigen('../../etc/passwd')).toBe('passwd');
    expect(dateinameBereinigen('a<b>:"c|d?e*.pdf')).toBe('a_b___c_d_e_.pdf');
    expect(dateinameBereinigen('a\u0000b\nc.txt')).toBe('a_b_c.txt');
  });
  it('no leading dots, nothing left → dokument', () => {
    expect(dateinameBereinigen('...hidden.txt')).toBe('hidden.txt');
    expect(dateinameBereinigen('   ')).toBe('dokument');
    expect(dateinameBereinigen('/')).toBe('dokument');
  });
  it('long names are cut but keep the extension', () => {
    const n = dateinameBereinigen(`${'a'.repeat(300)}.pdf`);
    expect(n.length).toBe(120);
    expect(n.endsWith('.pdf')).toBe(true);
  });
});

describe('size and kind check', () => {
  it('accepts PDF, images, text, office', () => {
    expect(dateiPruefen({ name: 'a.PDF', groesse: 10, medientyp: 'application/pdf' })).toEqual({
      name: 'a.PDF',
      medientyp: 'application/pdf',
    });
    expect(dateiPruefen({ name: 'f.jpeg', groesse: 10, medientyp: '' }).medientyp).toBe(
      'image/jpeg',
    );
    expect(
      dateiPruefen({ name: 'n.txt', groesse: 1, medientyp: 'text/plain;charset=utf-8' }).name,
    ).toBe('n.txt');
    expect(dateiPruefen({ name: 'x.docx', groesse: 1 }).medientyp).toContain('wordprocessingml');
  });
  it('size limit: 10 MB is fine, one byte more is not; empty is not', () => {
    expect(() => dateiPruefen({ name: 'a.pdf', groesse: MAX_DATEI_BYTES })).not.toThrow();
    expect(() => dateiPruefen({ name: 'a.pdf', groesse: MAX_DATEI_BYTES + 1 })).toThrow(/zu groß/);
    expect(() => dateiPruefen({ name: 'a.pdf', groesse: 0 })).toThrow(DokumentFehler);
    expect(() => dateiPruefen({ name: 'a.pdf', groesse: 1.5 })).toThrow(DokumentFehler);
  });
  it('executables, scripts, web pages and unknown kinds are refused', () => {
    for (const n of [
      'a.exe',
      'a.BAT',
      'a.js',
      'a.html',
      'a.svg',
      'a.sh',
      'a.pdf.exe',
      'a.zip',
      'a',
      'a.',
    ])
      expect(() => dateiPruefen({ name: n, groesse: 5 }), n).toThrow(DokumentFehler);
  });
  it('a reported type of another family than the extension is refused', () => {
    expect(() => dateiPruefen({ name: 'a.pdf', groesse: 5, medientyp: 'image/png' })).toThrow(
      /passen nicht/,
    );
  });
});

describe('identifier and threshold', () => {
  it('SHA-256 hex of the content', async () => {
    expect(await kennungVon(new TextEncoder().encode('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
  it('warning from 500 MB', () => {
    expect(fuellstand(WARNSCHWELLE_BYTES - 1)).toBe('ok');
    expect(fuellstand(WARNSCHWELLE_BYTES)).toBe('warnung');
  });
});
