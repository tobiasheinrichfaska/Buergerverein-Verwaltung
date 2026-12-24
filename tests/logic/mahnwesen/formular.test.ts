import { describe, expect, it } from 'vitest';
import { LEERER_BESTAND } from '../../../src/logic/modell/typen';
import { mahnFormular } from '../../../src/logic/mahnwesen/formular';
import {
  mahnkonfiguration,
  mahnkonfigurationSetzen,
  STANDARD_STUFEN,
} from '../../../src/logic/mahnwesen/konfiguration';

const wer = { am: '2026-12-23T10:00:00', von: 'anna', geraet: 'pc' };
let n = 0;
const neu = () => `f${++n}`;
const HEUTE = '2026-12-23';
const JAHR = '2027-01-01';

/** Level 2 costs 5 € and the minimum is 10 € from 2027 on. */
const geplant = mahnkonfigurationSetzen(
  LEERER_BESTAND,
  neu,
  {
    stufen: STANDARD_STUFEN.map((s) => (s.stufe === 2 ? { ...s, gebuehrCent: 500 } : s)),
    mindestbetragCent: 1000,
    vorlagen: {},
  },
  JAHR,
  wer,
);

describe('the form of the dunning settings', () => {
  it('shows what applies on the chosen day, so a planned setting is seen', () => {
    const heute = mahnFormular(mahnkonfiguration(geplant, HEUTE), {});
    const dann = mahnFormular(mahnkonfiguration(geplant, JAHR), {});
    expect([heute.mindest, heute.stufen[1]?.gebuehr]).toEqual(['5,00', '0,00']);
    expect([dann.mindest, dann.stufen[1]?.gebuehr]).toEqual(['10,00', '5,00']);
    expect(dann.vorlagen).toHaveLength(3);
  });

  it('keeps what was typed when another day is chosen, and nothing else', () => {
    const eingaben = { 'vorlagen.0.betreff': 'Neu', 'stufen.2.fristTage': '7' };
    const f = mahnFormular(mahnkonfiguration(geplant, JAHR), eingaben);
    expect(f.vorlagen[0]?.betreff).toBe('Neu');
    expect(f.stufen[2]?.fristTage).toBe('7');
    expect(f.mindest).toBe('10,00');
    expect(f.stufen[1]?.gebuehr).toBe('5,00');
  });

  it('the page builds the form for „Gültig ab“ from the inputs', async () => {
    const { readFileSync } = await import('node:fs');
    const s = readFileSync('src/ui/seiten/Mahnvorlagen.tsx', 'utf8').replace(/\s+/g, ' ');
    expect(s).toContain('mahnFormular(mahnkonfiguration(b, istTag(ab) ? ab : heute()), eingaben)');
  });
});
