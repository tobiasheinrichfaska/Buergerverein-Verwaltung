import { describe, expect, it } from 'vitest';
import { camtLesen } from '../../../src/logic/beitraege/camt';
import {
  eingabeFuer,
  eingabeSetzen,
  zeilenKennung,
  type Eingaben,
} from '../../../src/logic/beitraege/auszugseingaben';
import { zahlungenZuordnen } from '../../../src/logic/beitraege/zahlungen';
import { LEERER_BESTAND } from '../../../src/logic/modell/typen';

const teil = (name: string, betrag: string) =>
  `<TxDtls><AmtDtls><TxAmt><Amt Ccy="EUR">${betrag}</Amt></TxAmt></AmtDtls><RltdPties><Dbtr><Nm>${name}</Nm></Dbtr></RltdPties></TxDtls>`;
const eintrag = (betrag: string, details: string) =>
  `<Ntry><Amt Ccy="EUR">${betrag}</Amt><CdtDbtInd>CRDT</CdtDbtInd><BookgDt><Dt>2026-11-06</Dt></BookgDt><NtryDtls>${details}</NtryDtls></Ntry>`;
// a bank file without line breaks: every booking starts on line 1
const einzeilig =
  '<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt><Stmt><Id>1</Id>' +
  eintrag('30.00', teil('A', '10.00') + teil('B', '20.00')) +
  eintrag('5.00', teil('C', '5.00')) +
  '</Stmt></BkToCstmrStmt></Document>';

describe('entries per statement row', () => {
  const auszug = camtLesen(einzeilig);
  const zeilen = zahlungenZuordnen(LEERER_BESTAND, auszug, '2026-11-27');

  it('a one-line camt file gives rows with the same line number', () => {
    expect(auszug.fehler).toEqual([]);
    expect(zeilen.map((z) => z.zeile.zeile)).toEqual([1, 1, 1]);
  });

  it('every row has its own identity', () => {
    expect(new Set(zeilen.map(zeilenKennung)).size).toBe(3);
  });

  it('what is entered in one row stays in that row', () => {
    const [a, b, c] = zeilen;
    if (!a || !b || !c) throw new Error('missing');
    let e: Eingaben = new Map();
    e = eingabeSetzen(e, a, { gewaehlt: 'm1', nummer: '100', trotzdem: true });
    e = eingabeSetzen(e, a, { gebucht: true });
    expect(eingabeFuer(e, a)).toEqual({
      gewaehlt: 'm1',
      nummer: '100',
      trotzdem: true,
      gebucht: true,
    });
    for (const andere of [b, c])
      expect(eingabeFuer(e, andere)).toEqual({ nummer: '', trotzdem: false, gebucht: false });
  });
});
