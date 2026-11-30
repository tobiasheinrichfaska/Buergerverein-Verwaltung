import { describe, expect, it } from 'vitest';
import { ibanPruefen } from 'sepa-lastschrift';
import { wertAm } from '../../../src/logic/modell/eintraege';
import { beispielstandMitDokumenten } from './beispielstand';

// browser finding 2: the creditor IBAN of the built-in example club had a wrong check digit, so the page
// „Lastschrift“ never made a file with it
describe('the built-in example club', () => {
  const b = beispielstandMitDokumenten().abbildung.bestand;

  it('has a valid (invented) creditor IBAN', () => {
    const verein = b.objekte.get('verein');
    const iban = verein ? wertAm(verein.felder.iban ?? [], '2026-11-27') : undefined;
    expect(iban).toBe('DE97999999990000012345');
    expect(ibanPruefen(String(iban)).ok).toBe(true);
  });

  it('every IBAN in it passes the check', () => {
    const falsch: string[] = [];
    for (const o of b.objekte.values())
      for (const e of o.felder.iban ?? [])
        if (typeof e.wert === 'string' && !ibanPruefen(e.wert).ok)
          falsch.push(`${o.id}: ${e.wert}`);
    expect(falsch).toEqual([]);
  });
});
