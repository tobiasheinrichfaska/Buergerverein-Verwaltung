import { describe, expect, it } from 'vitest';
import {
  auszugsklasse,
  auszugsnummer,
  auszugsschluessel,
  istAuszugsschluessel,
} from '../../../src/logic/beitraege/auszugsschluessel';
import { camtLesen } from '../../../src/logic/beitraege/camt';
import { auszugLesen } from '../../../src/logic/beitraege/kontoauszug';
import {
  zahlungErfassen,
  zahlungStornieren,
  zahlungenZuordnen,
} from '../../../src/logic/beitraege/zahlungen';
import { mitgliedAnlegen } from '../../../src/logic/modell/mitglied';
import { LEERER_BESTAND } from '../../../src/logic/modell/typen';

const AM = '2026-11-20T10:00:00';
const wer = { am: AM, von: 'anna', geraet: 'A' };
const zeile = (z: Partial<Parameters<typeof auszugsschluessel>[0][number]> = {}) => ({
  datum: '2026-11-02',
  betragCent: 2400,
  verwendungszweck: 'Beitrag 0001',
  name: 'Anna Eins',
  iban: 'DE89370400440532013000',
  ...z,
});

const CSV = (zeilen: string[]) =>
  ['Buchungstag;Betrag;Verwendungszweck;Name;IBAN', ...zeilen].join('\n');

const camt = (ntry: string) => `<?xml version="1.0"?><Document><BkToCstmrStmt><Stmt><Id>1</Id>
<Acct><Id><IBAN>DE02120300000000202051</IBAN></Id></Acct>${ntry}</Stmt></BkToCstmrStmt></Document>`;
const eintrag = (
  ref: string,
  zweck: string,
) => `<Ntry><Amt Ccy="EUR">24.00</Amt><CdtDbtInd>CRDT</CdtDbtInd>
<BookgDt><Dt>2026-11-02</Dt></BookgDt>${ref}<NtryDtls><TxDtls><RltdPties><Dbtr><Nm>Anna Eins</Nm></Dbtr>
<DbtrAcct><Id><IBAN>DE89370400440532013000</IBAN></Id></DbtrAcct></RltdPties><RmtInf><Ustrd>${zweck}</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>`;

describe('Auszugsschlüssel', () => {
  it('has the form zahlung:kontoauszug:<32 hex>:<n> and holds no plain text', () => {
    const [k] = auszugsschluessel([zeile()]);
    expect(istAuszugsschluessel(k as string)).toBe(true);
    expect(k).toMatch(/^zahlung:kontoauszug:[0-9a-f]{32}:1$/);
    expect(k).not.toMatch(/DE89|Anna|Beitrag/i);
  });

  it('same row, other position or spelling: same key (CSV, line number does not count)', () => {
    const a = auszugLesen(
      'a.csv',
      CSV([
        '01.11.2026;5,00;Spende;Egon;',
        '02.11.2026;24,00;Beitrag  0001;Anna Eins;DE89 3704 0044 0532 0130 00',
      ]),
    );
    const b = auszugLesen(
      'b.csv',
      CSV([
        '03.11.2026;1,00;Anderes;X;',
        '04.11.2026;2,00;Noch;Y;',
        '02.11.2026;24,00;beitrag 0001;ANNA EINS;DE89370400440532013000',
      ]),
    );
    expect(a.fehler).toEqual([]);
    const ka = auszugsschluessel(a.zeilen);
    const kb = auszugsschluessel(b.zeilen);
    expect(ka[1]).toBe(kb[2]);
    expect(new Set([...ka, ...kb]).size).toBe(4);
  });

  it('every field matters: day, amount, counterpart, purpose', () => {
    const basis = auszugsschluessel([zeile()])[0];
    for (const x of [
      { datum: '2026-11-03' },
      { betragCent: 2401 },
      { iban: 'DE02120300000000202051' },
      { verwendungszweck: 'Beitrag 0002' },
    ])
      expect(auszugsschluessel([zeile(x)])[0]).not.toBe(basis);
  });

  it('identical rows get running numbers, in any order of the statement', () => {
    const k = auszugsschluessel([zeile(), zeile({ betragCent: 5 }), zeile()]);
    expect(k.map(auszugsnummer)).toEqual([1, 1, 2]);
    expect(auszugsklasse(k[0] as string)).toBe(auszugsklasse(k[2] as string));
    const umgekehrt = auszugsschluessel([zeile(), zeile(), zeile({ betragCent: 5 })]);
    expect(new Set(umgekehrt)).toEqual(new Set(k));
  });

  it('camt with a bank reference: stable against another wording; placeholders do not count', () => {
    const a = camtLesen(camt(eintrag('<AcctSvcrRef>REF-1</AcctSvcrRef>', 'Beitrag')));
    const b = camtLesen(
      camt(eintrag('<AcctSvcrRef>REF-1</AcctSvcrRef>', 'Beitrag (neu formuliert)')),
    );
    const c = camtLesen(camt(eintrag('<AcctSvcrRef>REF-2</AcctSvcrRef>', 'Beitrag')));
    expect(a.zeilen[0]?.bankReferenz).toBe('REF-1');
    expect(a.zeilen[0]?.kontoIban).toBe('DE02120300000000202051');
    const [ka, kb, kc] = [a, b, c].map((x) => auszugsschluessel(x.zeilen)[0]);
    expect(ka).toBe(kb);
    expect(ka).not.toBe(kc);
    const leer = camtLesen(camt(eintrag('<AcctSvcrRef>NOTPROVIDED</AcctSvcrRef>', 'Beitrag')));
    expect(leer.zeilen[0]?.bankReferenz).toBe('');
    // without reference the content hash is used, equal to the CSV row with the same fields
    const csv = auszugLesen(
      'x.csv',
      CSV(['02.11.2026;24,00;Beitrag;Anna Eins;DE89370400440532013000']),
    );
    expect(auszugsschluessel(leer.zeilen)[0]).toBe(auszugsschluessel(csv.zeilen)[0]);
  });
});

describe('zahlungErfassen mit Auszugsschlüssel, Zuordnung', () => {
  const start = () => {
    let n = 0;
    const neu = () => `n${++n}`;
    const m = mitgliedAnlegen(
      LEERER_BESTAND,
      neu,
      { nachname: 'Eins', vorname: 'Anna', eintritt: '2020-01-01' },
      wer,
    );
    return { b: m.bestand, neu, mid: m.mitgliedschaftId };
  };
  const auszug = () =>
    auszugLesen(
      'a.csv',
      CSV([
        '02.11.2026;24,00;Beitrag;Anna Eins;',
        '02.11.2026;24,00;Beitrag;Anna Eins;',
        '03.11.2026;10,00;Spende;Egon;',
      ]),
    );

  it('marks a booked row, books each identical row once, frees it after a reversal', () => {
    const { b, neu, mid } = start();
    const a = auszug();
    let zu = zahlungenZuordnen(b, a, '2026-11-21');
    expect(zu.every((z) => z.bereitsGebucht === undefined)).toBe(true);
    expect(zu[0]?.zaehlerHinweis).toMatch(/2-mal/);
    const neuZ = (i: number) => ({
      mitgliedschaftId: mid,
      datum: '2026-11-02',
      betragCent: 2400,
      text: 'x',
      auszug: zu[i]?.schluessel as string,
    });
    const r1 = zahlungErfassen(b, neu, neuZ(0), wer);
    zu = zahlungenZuordnen(r1.bestand, a, '2026-11-21');
    expect(zu[0]?.bereitsGebucht).toMatch(/bereits gebucht von anna am 20\.11\.2026/);
    expect(zu[1]?.bereitsGebucht).toBeUndefined();
    expect(() => zahlungErfassen(r1.bestand, neu, neuZ(0), wer)).toThrow(/bereits gebucht/);
    const r2 = zahlungErfassen(r1.bestand, neu, neuZ(1), wer);
    // reversal frees the row
    const s = zahlungStornieren(r2.bestand, neu, r1.id, '2026-11-22', wer);
    zu = zahlungenZuordnen(s.bestand, a, '2026-11-22');
    expect(zu[0]?.bereitsGebucht).toBeUndefined();
    expect(zu[1]?.bereitsGebucht).toBeDefined();
    expect(() => zahlungErfassen(s.bestand, neu, neuZ(0), wer)).not.toThrow();
  });

  it('a row booked with the column choice before 2026-11-27 is still recognised (NA-8)', () => {
    const { b, neu, mid } = start();
    const a = auszugLesen(
      'a.csv',
      [
        'Buchungstag;Betrag;Buchungstext;Verwendungszweck;Name;IBAN',
        '02.11.2026;24,00;GUTSCHR. UEBERWEISUNG;Beitrag 0001;Anna Eins;',
      ].join('\n'),
    );
    const z0 = a.zeilen[0];
    if (!z0) throw new Error('keine Zeile');
    expect(z0.verwendungszweck).toBe('Beitrag 0001');
    expect(z0.frueher?.verwendungszweck).toBe('GUTSCHR. UEBERWEISUNG');
    // the old version made the key from the posting text
    const [alt] = auszugsschluessel([{ ...z0, verwendungszweck: 'GUTSCHR. UEBERWEISUNG' }]);
    const gebucht = zahlungErfassen(
      b,
      neu,
      {
        mitgliedschaftId: mid,
        datum: '2026-11-02',
        betragCent: 2400,
        text: 'x',
        auszug: alt as string,
      },
      wer,
    );
    const [zu] = zahlungenZuordnen(gebucht.bestand, a, '2026-11-21');
    expect(zu?.schluessel).not.toBe(alt);
    expect(zu?.bereitsGebucht).toMatch(/bereits gebucht von anna/);
    // without that booking the row is free
    expect(zahlungenZuordnen(b, a, '2026-11-21')[0]?.bereitsGebucht).toBeUndefined();
    // a CSV whose columns are read the same way by both versions carries no earlier values
    expect(auszug().zeilen.every((x) => x.frueher === undefined)).toBe(true);
  });

  it('warns (yellow) when another cut of a statement holds a higher number', () => {
    const { b, neu, mid } = start();
    const voll = auszug();
    const zuVoll = zahlungenZuordnen(b, voll, '2026-11-21');
    const r = zahlungErfassen(
      b,
      neu,
      {
        mitgliedschaftId: mid,
        datum: '2026-11-02',
        betragCent: 2400,
        text: 'x',
        auszug: zuVoll[1]?.schluessel as string,
      },
      wer,
    );
    const ausschnitt = auszugLesen('b.csv', CSV(['02.11.2026;24,00;Beitrag;Anna Eins;']));
    const zu = zahlungenZuordnen(r.bestand, ausschnitt, '2026-11-21');
    expect(zu[0]?.bereitsGebucht).toBeUndefined();
    expect(zu[0]?.schonGebucht).toBe(true);
    expect(zu[0]?.zaehlerHinweis).toMatch(/anderer Ausschnitt/);
  });

  it('a payment without a key (by hand) stays possible and unchecked; a wrong key is refused', () => {
    const { b, neu, mid } = start();
    const p = { mitgliedschaftId: mid, datum: '2026-11-02', betragCent: 100, text: 'bar' };
    const r = zahlungErfassen(zahlungErfassen(b, neu, p, wer).bestand, neu, p, wer);
    expect(r.id).toBeDefined();
    expect(() => zahlungErfassen(b, neu, { ...p, auszug: 'zahlung:kontoauszug:xyz' }, wer)).toThrow(
      /ungültig/,
    );
  });
});
