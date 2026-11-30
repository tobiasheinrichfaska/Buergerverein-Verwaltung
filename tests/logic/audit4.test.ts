import { describe, expect, it } from 'vitest';
import { saldoCent } from '../../src/logic/ansichten/mitgliedDetail';
import { platzhalterPruefen } from '../../src/logic/mahnwesen/konfiguration';
import type { Objekt } from '../../src/logic/modell/typen';

const bu = (id: string, art: string, cent: number, bezug: Record<string, string> = {}): Objekt =>
  ({
    id,
    art: 'kontobuchung',
    bezug,
    felder: {
      art: [{ wert: art, erfasstAm: '2026-01-01T00:00:00', quelle: 'app' }],
      betragCent: [{ wert: cent, erfasstAm: '2026-01-01T00:00:00', quelle: 'app' }],
    },
  }) as unknown as Objekt;

describe('audit round 3 regressions', () => {
  it('two reversals of one payment (two devices) count once', () => {
    const l = [
      bu('s', 'soll', 10000),
      bu('z', 'zahlung', 10000),
      bu('a', 'soll', 10000, { stornoVon: 'z' }),
      bu('b', 'soll', 10000, { stornoVon: 'z' }),
    ];
    expect(saldoCent(l, '2026-06-01')).toBe(10000);
  });
  it('three braces in a template are refused', () => {
    expect(() => platzhalterPruefen('Hallo {{{verein}}}')).toThrow();
    expect(platzhalterPruefen('Hallo {{verein}}')).toEqual(['verein']);
  });
});

import { vorschlagBefunde } from '../../src/logic/abgleich/vorschlaege';
import { objektAnlegen, vorschlagEinreichen } from '../../src/logic/modell/bestand';
import { LEERER_BESTAND } from '../../src/logic/modell/typen';

describe('proposals are checked like typed values (measure 6)', () => {
  const wer = { am: '2026-11-20T10:00:00', von: 'anna', geraet: 'b' };
  const eintrag = (wert: string) => ({
    wert,
    erfasstAm: wer.am,
    quelle: 'app' as const,
  });
  it('a wrong IBAN is an error finding, a good one is none', () => {
    let b = objektAnlegen(LEERER_BESTAND, 'bankverbindung:1', 'bankverbindung');
    b = vorschlagEinreichen(b, 'v1', 'bankverbindung:1', 'iban', [], [eintrag('DE00 1234')], wer);
    b = vorschlagEinreichen(
      b,
      'v2',
      'bankverbindung:1',
      'iban',
      [],
      [eintrag('DE89370400440532013000')],
      wer,
    );
    const schlecht = vorschlagBefunde(b, 'v1', '2026-11-20');
    expect(schlecht).toHaveLength(1);
    expect(schlecht[0]?.art).toBe('fehler');
    expect(vorschlagBefunde(b, 'v2', '2026-11-20')).toEqual([]);
  });
});
