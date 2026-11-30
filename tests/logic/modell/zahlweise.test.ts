import { describe, expect, it } from 'vitest';
import { ZAHLWEISEN_WAEHLBAR } from '../../../src/logic/modell/beitraege';
import { wertAm } from '../../../src/logic/modell/eintraege';
import type { Eintrag, Objekt } from '../../../src/logic/modell/typen';

const eintrag = (wert: string, erfasstAm: string): Eintrag => ({
  wert,
  erfasstAm,
  quelle: 'app',
});

describe('selectable payment modes', () => {
  it('offers yearly, half-yearly, quarterly and monthly', () => {
    expect([...ZAHLWEISEN_WAEHLBAR]).toEqual(['j', 'h', 'v', 'm']);
  });

  it('keeps an existing half-yearly assignment readable', () => {
    const alt: Objekt = {
      id: 'beitragszuordnung:alt',
      art: 'beitragszuordnung',
      bezug: { mitgliedschaftId: 'm1', beitragsartId: 'beitragsart:e' },
      felder: {
        zahlweise: [eintrag('h', '2019-01-01T00:00:00')],
        status: [eintrag('aktiv', '2019-01-01T00:00:00')],
        seit: [eintrag('2019-01-01', '2019-01-01T00:00:00')],
      },
    };
    expect(wertAm(alt.felder.zahlweise ?? [], '2026-11-20')).toBe('h');
    expect(wertAm(alt.felder.status ?? [], '2026-11-20')).toBe('aktiv');
  });
});
