import { describe, expect, it } from 'vitest';
import { camtLesen, CAMT_MAX_ZEICHEN } from '../../../src/logic/beitraege/camt';
import { zahlungenZuordnen } from '../../../src/logic/beitraege/zahlungen';
import type { Bestand } from '../../../src/logic/modell/typen';

const leer: Bestand = {
  objekte: new Map(),
  aenderungen: [],
  vorschlaege: [],
} as unknown as Bestand;

const huelle = (version: string, ntry: string) => `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.${version}">
  <BkToCstmrStmt><GrpHdr><MsgId>X</MsgId></GrpHdr>
    <Stmt><Id>1</Id>${ntry}</Stmt>
  </BkToCstmrStmt>
</Document>`;

const eingang02 = `<Ntry><Amt Ccy="EUR">1234.50</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts>BOOK</Sts>
  <BookgDt><Dt>2026-11-02</Dt></BookgDt>
  <NtryDtls><TxDtls><Refs><EndToEndId>E2E-1</EndToEndId><MndtId>M-77</MndtId></Refs>
  <RltdPties><Dbtr><Nm>Müller &amp; Söhne</Nm></Dbtr><DbtrAcct><Id><IBAN>DE89 3704 0044 0532 0130 00</IBAN></Id></DbtrAcct>
  <Cdtr><Nm>Verein</Nm></Cdtr></RltdPties>
  <RmtInf><Ustrd>Beitrag 2026</Ustrd><Ustrd>Nr. 12</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>`;

const ausgang08 = `<Ntry><Amt Ccy="EUR">20.05</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
  <BookgDt><Dt>2026-11-03</Dt></BookgDt>
  <NtryDtls><TxDtls><RltdPties><Dbtr><Pty><Nm>Verein</Nm></Pty></Dbtr>
  <Cdtr><Pty><Nm>Druckerei</Nm></Pty></Cdtr><CdtrAcct><Id><IBAN>DE02120300000000202051</IBAN></Id></CdtrAcct></RltdPties>
  <RmtInf><Ustrd>Rechnung 5</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>`;

describe('camtLesen', () => {
  it('reads an incoming booking (.001.02)', () => {
    const r = camtLesen(huelle('02', eingang02));
    expect(r.fehler).toEqual([]);
    expect(r.zeilen).toHaveLength(1);
    expect(r.zeilen[0]).toMatchObject({
      datum: '2026-11-02',
      betragCent: 123450,
      verwendungszweck: 'Beitrag 2026 Nr. 12',
      name: 'Müller & Söhne',
      iban: 'DE89370400440532013000',
      endToEndId: 'E2E-1',
      mandatsreferenz: 'M-77',
      ruecklastschrift: false,
    });
  });

  it('reads an outgoing booking (.001.08) with the creditor as the other side', () => {
    const r = camtLesen(huelle('08', ausgang08));
    expect(r.fehler).toEqual([]);
    expect(r.zeilen[0]).toMatchObject({
      betragCent: -2005,
      name: 'Druckerei',
      iban: 'DE02120300000000202051',
      verwendungszweck: 'Rechnung 5',
    });
  });

  it('reads several entries and gives each its line', () => {
    const r = camtLesen(huelle('02', eingang02 + '\n' + ausgang08));
    expect(r.zeilen.map((z) => z.betragCent)).toEqual([123450, -2005]);
    expect(r.zeilen[1]?.zeile ?? 0).toBeGreaterThan(r.zeilen[0]?.zeile ?? 99999);
  });

  it('reads a CRDT reversal as money coming in and names the creditor of the original', () => {
    const ruecklast = `<Ntry><Amt Ccy="EUR">30.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><RvslInd>true</RvslInd>
      <BookgDt><Dt>2026-11-05</Dt></BookgDt><NtryDtls><TxDtls>
      <RltdPties><Cdtr><Nm>Anna</Nm></Cdtr><CdtrAcct><Id><IBAN>DE89370400440532013000</IBAN></Id></CdtrAcct></RltdPties>
      <RtrInf><Rsn><Cd>AC04</Cd></Rsn></RtrInf></TxDtls></NtryDtls></Ntry>`;
    const r = camtLesen(huelle('08', ruecklast));
    expect(r.fehler).toEqual([]);
    expect(r.zeilen[0]).toMatchObject({
      betragCent: 3000,
      ruecklastschrift: true,
      rueckgrund: 'AC04',
      name: 'Anna',
    });
  });

  it('a reversal entry booked DBIT stays outgoing and names the debtor of the original', () => {
    // ISO 20022: CdtDbtInd is the direction of the reversal entry itself (DBIT: the original was a credit)
    const ruecklast = `<Ntry><Amt Ccy="EUR">30.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><RvslInd>true</RvslInd>
      <BookgDt><Dt>2026-11-05</Dt></BookgDt><NtryDtls><TxDtls>
      <RltdPties><Dbtr><Nm>Anna</Nm></Dbtr><DbtrAcct><Id><IBAN>DE89370400440532013000</IBAN></Id></DbtrAcct>
      <Cdtr><Nm>Verein</Nm></Cdtr></RltdPties></TxDtls></NtryDtls></Ntry>`;
    const r = camtLesen(huelle('08', ruecklast));
    expect(r.fehler).toEqual([]);
    expect(r.zeilen[0]).toMatchObject({
      betragCent: -3000,
      name: 'Anna',
      iban: 'DE89370400440532013000',
    });
  });

  it('splits an entry with several transactions into one row each', () => {
    const sammler = `<Ntry><Amt Ccy="EUR">30.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><BookgDt><Dt>2026-11-06</Dt></BookgDt>
      <NtryDtls>
      <TxDtls><AmtDtls><TxAmt><Amt Ccy="EUR">10.00</Amt></TxAmt></AmtDtls><RltdPties><Dbtr><Nm>A</Nm></Dbtr></RltdPties></TxDtls>
      <TxDtls><AmtDtls><TxAmt><Amt Ccy="EUR">20.00</Amt></TxAmt></AmtDtls><RltdPties><Dbtr><Nm>B</Nm></Dbtr></RltdPties></TxDtls>
      </NtryDtls></Ntry>`;
    const r = camtLesen(huelle('02', sammler));
    expect(r.zeilen.map((z) => [z.name, z.betragCent])).toEqual([
      ['A', 1000],
      ['B', 2000],
    ]);
  });

  it('handles the predefined and numeric entities and CDATA', () => {
    const n = eingang02.replace(
      'Beitrag 2026',
      'a &lt;b&gt; &quot;c&quot; &apos;d&apos; &#228; &#x20AC; <![CDATA[x & y]]>',
    );
    const r = camtLesen(huelle('02', n));
    expect(r.zeilen[0]?.verwendungszweck).toBe('a <b> "c" \'d\' ä € x & y Nr. 12');
  });

  it('produces rows that zahlungenZuordnen takes unchanged', () => {
    const r = camtLesen(huelle('02', eingang02));
    expect(() => zahlungenZuordnen(leer, r, '2026-11-20')).not.toThrow();
  });

  it('refuses a DOCTYPE', () => {
    const x =
      `<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY x SYSTEM "file:///etc/passwd">]>` +
      huelle('02', eingang02);
    const r = camtLesen(x);
    expect(r.zeilen).toEqual([]);
    expect(r.fehler[0]?.text).toContain('DOCTYPE');
  });

  it('refuses unknown entities', () => {
    const r = camtLesen(huelle('02', eingang02.replace('Beitrag 2026', '&xxe;')));
    expect(r.zeilen).toEqual([]);
    expect(r.fehler[0]?.text).toContain('Entität');
  });

  it('reports broken XML with a line', () => {
    const r = camtLesen('<Document>\n<BkToCstmrStmt>\n</Document>');
    expect(r.zeilen).toEqual([]);
    expect(r.fehler[0]).toMatchObject({ zeile: 3 });
  });

  it('reports a wrong amount and keeps the other rows', () => {
    const schlecht = eingang02.replace('1234.50', '12,34');
    const r = camtLesen(huelle('02', schlecht + ausgang08));
    expect(r.fehler).toHaveLength(1);
    expect(r.fehler[0]?.text).toContain('Betrag');
    expect(r.zeilen).toHaveLength(1);
  });

  it('reports a foreign currency, a bad date and a missing indicator', () => {
    expect(camtLesen(huelle('02', eingang02.replace('EUR', 'USD'))).fehler[0]?.text).toContain(
      'Währung',
    );
    expect(
      camtLesen(huelle('02', eingang02.replace('2026-11-02', '2026-02-30'))).fehler[0]?.text,
    ).toContain('Buchungsdatum');
    expect(camtLesen(huelle('02', eingang02.replace('CRDT', 'XXXX'))).fehler[0]?.text).toContain(
      'CdtDbtInd',
    );
  });

  it('refuses a file that is not camt.053, and an oversized one', () => {
    expect(camtLesen('<a/>').fehler[0]?.text).toContain('camt.053');
    const gross = camtLesen('x'.repeat(CAMT_MAX_ZEICHEN + 1));
    expect(gross.fehler[0]?.text).toContain('20 MB');
  });
});
