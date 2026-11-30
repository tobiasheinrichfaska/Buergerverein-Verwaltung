import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { alsBearbeitung, bearbeitungAnwenden } from '../../../src/logic/abgleich/vorschlaege';
import type { Feld } from '../../../src/logic/modell/typen';

const VORGESCHLAGEN: Feld = [
  {
    wert: 'Lindenweg 3',
    gueltigAb: '2026-01-01',
    erfasstAm: '2026-11-20T10:00:00',
    quelle: 'app',
  },
];
const WER = { am: '2026-11-27T10:00:00', von: 'anna', geraet: 'x' };

// UI-11: a half-typed date in a proposal threw while the page rendered; the edit was lost
describe('editing a proposed entry', () => {
  it('unchanged texts keep the proposed list as it is', () => {
    const r = bearbeitungAnwenden(VORGESCHLAGEN, alsBearbeitung(VORGESCHLAGEN), WER);
    expect(r).toEqual({ feld: VORGESCHLAGEN });
  });

  it('a changed value and bound go in', () => {
    const r = bearbeitungAnwenden(
      VORGESCHLAGEN,
      [{ wert: 'Lindenweg 5', ab: '2026-02-01', bis: '' }],
      WER,
    );
    expect('feld' in r && r.feld[0]).toMatchObject({
      wert: 'Lindenweg 5',
      gueltigAb: '2026-02-01',
    });
  });

  it('an end typed half way (before the start) is a finding, not a throw', () => {
    const r = bearbeitungAnwenden(
      VORGESCHLAGEN,
      [{ wert: 'Lindenweg 3', ab: '2026-01-01', bis: '0002-01-01' }],
      WER,
    );
    expect(r).toEqual({
      fehler: expect.stringContaining('gilt ab 2026-01-01 nach gilt bis 0002-01-01'),
    });
  });

  it('a text that is no day is a finding too', () => {
    const r = bearbeitungAnwenden(
      VORGESCHLAGEN,
      [{ wert: 'Lindenweg 3', ab: '2026-13-01', bis: '' }],
      WER,
    );
    expect(r).toEqual({ fehler: expect.stringContaining('Kein Tag: 2026-13-01') });
  });

  it('the page renders through it and locks „Übernehmen“ on a finding', () => {
    const s = readFileSync('src/ui/seiten/Vorschlaege.tsx', 'utf8');
    expect(s).toMatch(/bearbeitungAnwenden\(\s*p\.vorgeschlagen,\s*werte,/);
    expect(s).not.toContain('eintragErsetzen(');
    expect(s).toContain('disabled={sperrt || z.gruppe || eingabeFehler !== undefined}');
  });
});
