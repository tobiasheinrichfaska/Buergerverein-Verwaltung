import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  auszugLesen,
  auszugText,
  rueckgabeText,
  ruecklaeufer,
  ruecklastschriftText,
} from '../../../src/logic/beitraege/kontoauszug';

const csv = `Buchungstag;Betrag;Verwendungszweck;Name;IBAN
02.11.2026;12,50;Beitrag Nr. 12;Erika Muster;DE89370400440532013000
`;

const camt = (ntry: string) => `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt><Stmt><Id>1</Id>${ntry}</Stmt></BkToCstmrStmt></Document>`;
const eingang = `<Ntry><Amt Ccy="EUR">12.50</Amt><CdtDbtInd>CRDT</CdtDbtInd><BookgDt><Dt>2026-11-02</Dt></BookgDt>
<NtryDtls><TxDtls><RltdPties><Dbtr><Nm>Erika Muster</Nm></Dbtr></RltdPties><RmtInf><Ustrd>Beitrag</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>`;
const rueck = `<Ntry><Amt Ccy="EUR">12.50</Amt><CdtDbtInd>DBIT</CdtDbtInd><BookgDt><Dt>2026-11-05</Dt></BookgDt>
<NtryDtls><TxDtls><RltdPties><Dbtr><Nm>Erika Muster</Nm></Dbtr></RltdPties><RtrInf><Rsn><Cd>AC04</Cd></Rsn></RtrInf></TxDtls></NtryDtls></Ntry>`;

describe('auszugLesen', () => {
  it('.xml goes to the camt reader', () => {
    const r = auszugLesen('auszug.xml', camt(eingang));
    expect(r.art).toBe('camt');
    expect(r.fehler).toEqual([]);
    expect(r.zeilen).toHaveLength(1);
    expect(r.zeilen[0]?.betragCent).toBe(1250);
  });

  it('.csv goes to the CSV reader (also upper case, also .txt)', () => {
    for (const name of ['a.csv', 'A.CSV', 'a.txt']) {
      const r = auszugLesen(name, csv);
      expect(r.art).toBe('csv');
      expect(r.fehler).toEqual([]);
      expect(r.zeilen[0]?.betragCent).toBe(1250);
    }
  });

  it('an unknown ending is told apart by the content (after a BOM and blanks)', () => {
    expect(auszugLesen('auszug', `\uFEFF  \n${camt(eingang)}`).art).toBe('camt');
    expect(auszugLesen('auszug', csv).art).toBe('csv');
  });

  it('a .xml that is not camt gives an error with a line, not a throw', () => {
    const r = auszugLesen('x.xml', '<a><b></a>');
    expect(r.fehler.length).toBeGreaterThan(0);
    expect(r.fehler[0]?.zeile).toBeGreaterThanOrEqual(1);
    expect(r.zeilen).toEqual([]);
  });

  it('a CSV error keeps its line number', () => {
    const r = auszugLesen('x.csv', `${csv}xx;yy;zz;aa;bb\n`);
    expect(r.fehler.length).toBeGreaterThan(0);
    expect(r.fehler.every((f) => f.zeile >= 1)).toBe(true);
  });

  it('the ending decides: CSV text in a .xml file is an error', () => {
    expect(auszugLesen('x.xml', csv).fehler.length).toBeGreaterThan(0);
  });

  it('an empty text is an error in both readers', () => {
    expect(auszugLesen('x.xml', '').fehler.length).toBeGreaterThan(0);
    expect(auszugLesen('x.csv', '').fehler.length).toBeGreaterThan(0);
  });
});

describe('CSV columns', () => {
  it('„Verwendungszweck“ wins over a „Buchungstext“ that stands before it', () => {
    const r = auszugLesen(
      'a.csv',
      `Buchungstag;Buchungstext;Verwendungszweck;Beguenstigter/Zahlungspflichtiger;Kontonummer/IBAN;Betrag
02.11.2026;GUTSCHR. UEBERWEISUNG;Mitglied 1042;Erika Muster;DE89370400440532013000;30,00
`,
    );
    expect(r.fehler).toEqual([]);
    expect(r.zeilen[0]).toMatchObject({
      verwendungszweck: 'Mitglied 1042',
      name: 'Erika Muster',
      iban: 'DE89370400440532013000',
    });
  });

  it('the other party’s columns win over general ones that stand before them', () => {
    const r = auszugLesen(
      'a.csv',
      `Buchungstag;Name;IBAN;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;Verwendungszweck;Betrag
02.11.2026;Verein;DE02120300000000202051;Erika Muster;DE89370400440532013000;Beitrag;30,00
`,
    );
    expect(r.zeilen[0]).toMatchObject({ name: 'Erika Muster', iban: 'DE89370400440532013000' });
  });

  it('a „Buchungstext“ alone is still read as the purpose', () => {
    const r = auszugLesen('a.csv', 'Buchungstag;Buchungstext;Betrag\n02.11.2026;Beitrag;30,00\n');
    expect(r.zeilen[0]?.verwendungszweck).toBe('Beitrag');
  });
});

describe('returned direct debits', () => {
  const r = auszugLesen('a.xml', camt(eingang + rueck));
  it('are recognised and described, normal lines are not', () => {
    expect(r.fehler).toEqual([]);
    expect(r.zeilen).toHaveLength(2);
    const [a, b] = r.zeilen;
    expect(a && ruecklastschriftText(a)).toBeUndefined();
    expect(b && ruecklastschriftText(b)).toBe('Rücklastschrift – Grund: AC04');
  });
  it('a CSV line is never a return', () => {
    const z = auszugLesen('a.csv', csv).zeilen[0];
    expect(z && ruecklastschriftText(z)).toBeUndefined();
  });
  it('ruecklaeufer counts them', () => {
    expect(ruecklaeufer(r)).toBe(1);
    expect(ruecklaeufer(auszugLesen('a.csv', csv))).toBe(0);
  });
  it('without a reason it still says so', () => {
    const o = auszugLesen('a.xml', camt(rueck.replace('<Rsn><Cd>AC04</Cd></Rsn>', '')));
    const z = o.zeilen[0];
    expect(o.fehler).toEqual([]);
    expect(z && ruecklastschriftText(z)).toBe('Rücklastschrift');
  });
});

describe('a return that brings money in', () => {
  // a payment of the club came back: CRDT with return information, with and without RvslInd
  const zurueck = rueck.replace('DBIT</CdtDbtInd>', 'CRDT</CdtDbtInd>');
  const storno = zurueck.replace('</CdtDbtInd>', '</CdtDbtInd><RvslInd>true</RvslInd>');
  const r = auszugLesen('a.xml', camt(zurueck + storno));

  it('is not a returned debit of the club', () => {
    expect(r.fehler).toEqual([]);
    expect(r.zeilen.map((z) => z.betragCent)).toEqual([1250, 1250]);
    expect(r.zeilen.map((z) => ruecklastschriftText(z))).toEqual([undefined, undefined]);
    expect(ruecklaeufer(r)).toBe(0);
  });

  it('is still pointed out, with the reason of the bank', () => {
    expect(r.zeilen.map((z) => rueckgabeText(z))).toEqual([
      'Rückgabe – Grund: AC04',
      'Rückgabe – Grund: AC04',
    ]);
  });

  it('nothing else is called a return', () => {
    const andere = auszugLesen('a.xml', camt(eingang + rueck)).zeilen;
    expect(andere.map((z) => rueckgabeText(z))).toEqual([undefined, undefined]);
  });
});

describe('a reversal that brings money in without return information', () => {
  const storno = rueck
    .replace('DBIT</CdtDbtInd>', 'CRDT</CdtDbtInd><RvslInd>true</RvslInd>')
    .replace(/<RtrInf>[\s\S]*<\/RtrInf>/, '');
  const r = auszugLesen('a.xml', camt(storno + eingang));

  it('is pointed out like a return, so it is not booked unchecked', () => {
    expect(storno).not.toContain('RtrInf');
    expect(r.fehler).toEqual([]);
    expect(r.zeilen.map((z) => z.betragCent > 0)).toEqual([true, true]);
    expect(r.zeilen.map((z) => rueckgabeText(z))).toEqual(['Rückgabe', undefined]);
    expect(ruecklaeufer(r)).toBe(0);
  });
});

describe('auszugText (GLD-13)', () => {
  const zeile = `Buchungstag;Betrag;Verwendungszweck;Name;IBAN
02.11.2026;12,50;Beitrag;Jürgen Müßig;DE89370400440532013000
`;
  it('reads a Windows-1252 CSV with its umlauts', () => {
    const ue = zeile.indexOf('ü');
    expect(ue).toBeGreaterThan(0);
    // Windows-1252: one byte per character of this text (ü = 0xFC, ß = 0xDF)
    const bytes = Uint8Array.from([...zeile].map((c) => c.charCodeAt(0)));
    const t = auszugText(bytes);
    expect(t).toContain('Jürgen Müßig');
    expect(auszugLesen('a.csv', t).zeilen[0]?.name).toBe('Jürgen Müßig');
  });
  it('reads UTF-8 (with or without BOM) unchanged', () => {
    const utf8 = new TextEncoder().encode(zeile);
    expect(auszugText(utf8)).toBe(zeile);
    expect(auszugText(Uint8Array.from([0xef, 0xbb, 0xbf, ...utf8]))).toBe(zeile);
  });
  it('the page decodes the file with it instead of reading it as UTF-8', () => {
    const seite = readFileSync('src/ui/seiten/Rueckstaende.tsx', 'utf-8');
    expect(seite).not.toContain('datei.text()');
    expect(seite).toContain('auszugText(');
  });
});
