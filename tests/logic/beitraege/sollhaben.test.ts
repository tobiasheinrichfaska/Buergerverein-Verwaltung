// GLD-18: bank exports with amounts without a sign and a debit/credit mark, or debit and credit in two
// columns; invented rows.
import { describe, expect, it } from 'vitest';
import { kontoauszugLesen } from '../../../src/logic/beitraege/zahlungen';

describe('CSV with a debit/credit mark (GLD-18)', () => {
  it('„S“ makes the amount an outgoing one, „H“ keeps it incoming', () => {
    const csv = [
      'Buchungstag;Name;Verwendungszweck;Betrag;Soll/Haben',
      '02.03.2026;Stadtwerke;Strom;45,00;S',
      '03.03.2026;Max Muster;Beitrag 0042;30,00;H',
    ].join('\n');
    const a = kontoauszugLesen(csv);
    expect(a.fehler).toEqual([]);
    expect(a.zeilen.map((z) => z.betragCent)).toEqual([-4500, 3000]);
  });

  it('a mark other than S or H is refused with the row', () => {
    const a = kontoauszugLesen('Buchungstag;Betrag;S/H\n02.03.2026;45,00;X');
    expect(a.zeilen).toEqual([]);
    expect(a.fehler[0]?.text).toContain('Soll/Haben-Kennzeichen „X“');
  });

  it('debit and credit in two columns are netted; both filled is refused', () => {
    const csv = [
      'Buchungstag;Verwendungszweck;Soll;Haben',
      '02.03.2026;Strom;45,00;',
      '03.03.2026;Beitrag 0042;;30,00',
      '04.03.2026;Unklar;1,00;2,00',
    ].join('\n');
    const a = kontoauszugLesen(csv);
    expect(a.zeilen.map((z) => z.betragCent)).toEqual([-4500, 3000]);
    expect(a.fehler.map((f) => [f.zeile, f.text])).toEqual([
      [4, 'Soll und Haben sind beide gefüllt'],
    ]);
  });

  it('columns „Betrag Soll“ and „Betrag Haben“ are read as two columns, not as the amount', () => {
    const a = kontoauszugLesen('Buchungsdatum;Betrag Soll;Betrag Haben\n02.03.2026;12,50;');
    expect(a.zeilen.map((z) => z.betragCent)).toEqual([-1250]);
  });
});
