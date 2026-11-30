import { describe, expect, it } from 'vitest';
import { ankerAus, ankerLesen } from '../../../src/logic/abgleich/anker';
import { objektAnlegen } from '../../../src/logic/modell/bestand';
import { LEERER_BESTAND } from '../../../src/logic/modell/typen';

describe('trust anchors', () => {
  it('only active devices with a key; reading is strict', () => {
    const wer = { am: '2026-11-21T10:00:00', von: 'anna', geraet: 'x' };
    const e = (wert: string) => ({ wert, erfasstAm: wer.am, quelle: 'app' as const });
    let b = LEERER_BESTAND;
    for (const [id, status] of [
      ['a'.repeat(32), 'aktiv'],
      ['b'.repeat(32), 'gesperrt'],
    ] as const) {
      b = objektAnlegen(b, `geraet:${id}`, 'geraet', {
        signaturSchluessel: `key-${id.slice(0, 1)}`,
      });
      b = {
        ...b,
        objekte: new Map(b.objekte).set(`geraet:${id}`, {
          ...(b.objekte.get(`geraet:${id}`) as NonNullable<ReturnType<typeof b.objekte.get>>),
          felder: { status: [e(status)] },
        }),
      };
    }
    expect(ankerAus(b)).toEqual([{ kennung: 'a'.repeat(32), signaturSchluessel: 'key-a' }]);
    expect(ankerLesen([{ kennung: 'k', signaturSchluessel: 's' }])).toEqual([
      { kennung: 'k', signaturSchluessel: 's' },
    ]);
    expect(ankerLesen([{ kennung: 'k' }])).toBeUndefined();
    expect(ankerLesen('x')).toBeUndefined();
  });
});
