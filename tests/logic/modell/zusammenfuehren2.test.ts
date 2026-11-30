import { describe, expect, it } from 'vitest';
import { aendern, objektAnlegen, type Wer } from '../../../src/logic/modell/bestand';
import { personenZusammenfuehren } from '../../../src/logic/modell/zusammenfuehren';
import type { Bestand, Wert } from '../../../src/logic/modell/typen';

const wer: Wer = { am: '2026-11-19T10:00:00', von: 'anna', geraet: 'pc' };

let n = 0;
const zaehler = () => () => `z${++n}`;

function mit(
  b: Bestand,
  id: string,
  art: 'person' | 'mitgliedschaft' | 'teilnahme',
  bezug: Record<string, string>,
  felder: Record<string, Wert>,
): Bestand {
  let r = objektAnlegen(b, id, art, bezug);
  let k = 0;
  for (const [f, w] of Object.entries(felder)) {
    r = aendern(
      r,
      `${id}-${f}-${k++}`,
      id,
      f,
      [{ wert: w, gueltigAb: '2000-01-01', erfasstAm: '2020-01-01T00:00:00', quelle: 'spg-stand' }],
      wer,
    );
  }
  return r;
}

/** Two persons, each with an own membership (number 123 for the dropped one, 456 for the kept one). */
function zweiMitglieder(): Bestand {
  let b: Bestand = { objekte: new Map(), protokoll: [] };
  b = mit(b, 'links', 'person', {}, { vorname: 'Anna', nachname: 'Huber' });
  b = mit(b, 'rechts', 'person', {}, { vorname: 'Franz', nachname: 'Huber' });
  b = mit(b, 'm-links', 'mitgliedschaft', {}, { mitgliedsnummer: '456', art: 'einzel' });
  b = mit(b, 'm-rechts', 'mitgliedschaft', {}, { mitgliedsnummer: '123', art: 'einzel' });
  b = mit(
    b,
    't-links',
    'teilnahme',
    { mitgliedschaftId: 'm-links', personId: 'links' },
    { rolle: 'haupt' },
  );
  b = mit(
    b,
    't-rechts',
    'teilnahme',
    { mitgliedschaftId: 'm-rechts', personId: 'rechts' },
    { rolle: 'haupt' },
  );
  return b;
}

describe('merge: information about memberships that stay', () => {
  it('gives one info with the number and the name of the dropped person’s membership', () => {
    const r = personenZusammenfuehren(zweiMitglieder(), zaehler(), 'links', 'rechts', wer);
    expect(r.infos).toHaveLength(1);
    const info = r.infos[0] ?? '';
    expect(info).toContain('123');
    expect(info).toContain('Franz Huber');
    expect(info).toContain('Anna Huber');
    expect(info).toContain('bitte prüfen');
  });

  it('gives no info when the dropped person has no membership of its own', () => {
    let b = zweiMitglieder();
    b = mit(b, 'nur', 'person', {}, { vorname: 'Lea', nachname: 'Huber' });
    const r = personenZusammenfuehren(b, zaehler(), 'links', 'nur', wer);
    expect(r.infos).toEqual([]);
  });

  it('gives a different info when the dropped person only took part in a membership headed by someone else', () => {
    let b = zweiMitglieder();
    b = mit(b, 'fam', 'mitgliedschaft', {}, { mitgliedsnummer: '789', art: 'familie' });
    b = mit(
      b,
      't-fam',
      'teilnahme',
      { mitgliedschaftId: 'fam', personId: 'rechts' },
      { rolle: 'partner' },
    );
    const r = personenZusammenfuehren(b, zaehler(), 'links', 'rechts', wer);
    const teil = r.infos.filter((i) => i.includes('789'));
    expect(teil).toHaveLength(1);
    expect(teil[0]).toContain('Franz Huber');
    expect(teil[0]).not.toContain('bleibt bestehen');
    expect(r.infos.some((i) => i.includes('123'))).toBe(true);
  });

  it('keeps the existing conflicts and notes unchanged', () => {
    const r = personenZusammenfuehren(zweiMitglieder(), zaehler(), 'links', 'rechts', wer);
    expect(r.konflikte).toEqual([{ feld: 'vorname', behalten: 'Anna', entfallend: 'Franz' }]);
    expect(r.hinweise).toEqual([
      'Die behaltene Person ist nun in 2 Mitgliedschaften Hauptmitglied – ggf. die Mitgliedschaften zusammenlegen.',
    ]);
  });
});
