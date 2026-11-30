import { describe, expect, it } from 'vitest';
import { definitionPruefen } from '../../../src/logic/auswertung/definition';
import {
  entwurfAusDefinition,
  entwurfZuDefinition,
  leererEntwurf,
  verschieben,
} from '../../../src/logic/auswertung/entwurf';
import { VORLAGEN } from '../../../src/logic/auswertung/vorlagen';

describe('configurator working copy', () => {
  it('every template survives definition → working copy → definition', () => {
    for (const v of VORLAGEN) {
      if (!v.definition) continue;
      const d = v.definition('2026-11-19');
      expect(definitionPruefen(entwurfZuDefinition(entwurfAusDefinition(d)))).toEqual(d);
    }
  });

  it('a new working copy needs a name, then passes', () => {
    const e = leererEntwurf('personen');
    expect(() => definitionPruefen(entwurfZuDefinition(e))).toThrow(/Name/);
    expect(definitionPruefen(entwurfZuDefinition({ ...e, name: 'P' })).spalten).toHaveLength(2);
  });

  it('drops sums of columns that are no longer chosen and empty headings', () => {
    const e = {
      ...leererEntwurf('mitglieder'),
      name: 'M',
      spalten: [{ id: 'name', ueberschrift: ' ' }],
      summen: ['jahresbeitrag'],
    };
    const d = definitionPruefen(entwurfZuDefinition(e));
    expect(d.summen).toBeUndefined();
    expect(d.spalten).toEqual([{ id: 'name' }]);
  });

  it('moves entries and stays put at the ends', () => {
    expect(verschieben([1, 2, 3], 1, -1)).toEqual([2, 1, 3]);
    expect(verschieben([1, 2, 3], 1, 1)).toEqual([1, 3, 2]);
    expect(verschieben([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(verschieben([1, 2, 3], 2, 1)).toEqual([1, 2, 3]);
  });
});
