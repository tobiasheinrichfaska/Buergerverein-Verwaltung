import { describe, expect, it } from 'vitest';
import { dublettenFinden } from '../../../src/logic/ansichten/dubletten';
import { aendern, objektAnlegen, type Wer } from '../../../src/logic/modell/bestand';
import type { Bestand, Objektart, Wert } from '../../../src/logic/modell/typen';

const wer: Wer = { am: '2026-11-19T10:00:00', von: 'anna' };
const TAG = '2026-11-19';
let zaehler = 0;

function mit(
  b: Bestand,
  id: string,
  art: Objektart,
  bezug: Record<string, string>,
  felder: Record<string, Wert>,
): Bestand {
  let r = objektAnlegen(b, id, art, bezug);
  for (const [f, w] of Object.entries(felder)) {
    r = aendern(r, `u${++zaehler}`, id, f, [{ wert: w, erfasstAm: wer.am, quelle: 'app' }], wer);
  }
  return r;
}
const leer: Bestand = { objekte: new Map(), protokoll: [] };

/**
 * Two namesakes (same name, no other reason). Person p2 is a member of m2; m2 may be deleted on TAG.
 * With `extra`, p2 also takes part in an active membership m3.
 */
function namensgleiche(m2Geloescht: Wert, extra = false): Bestand {
  let b = mit(leer, 'p1', 'person', {}, { nachname: 'Meier', vorname: 'Anna' });
  b = mit(b, 'p2', 'person', {}, { nachname: 'Meier', vorname: 'Anna' });
  b = mit(b, 'm1', 'mitgliedschaft', {}, { mitgliedsnummer: '1' });
  b = mit(
    b,
    'm2',
    'mitgliedschaft',
    {},
    m2Geloescht === null
      ? { mitgliedsnummer: '2' }
      : { mitgliedsnummer: '2', geloescht: m2Geloescht },
  );
  b = mit(b, 't1', 'teilnahme', { personId: 'p1', mitgliedschaftId: 'm1' }, { rolle: 'haupt' });
  b = mit(b, 't2', 'teilnahme', { personId: 'p2', mitgliedschaftId: 'm2' }, { rolle: 'haupt' });
  if (extra) {
    b = mit(b, 'm3', 'mitgliedschaft', {}, { mitgliedsnummer: '3' });
    b = mit(b, 't3', 'teilnahme', { personId: 'p2', mitgliedschaftId: 'm3' }, { rolle: 'partner' });
  }
  return b;
}

describe('dublettenFinden and deleted memberships', () => {
  it('pairs two namesakes whose memberships are both active', () => {
    expect(dublettenFinden(namensgleiche(null), TAG)).toHaveLength(1);
  });

  it('does not pair a person whose only membership is deleted', () => {
    expect(dublettenFinden(namensgleiche('2026-01-01'), TAG)).toHaveLength(0);
  });

  it('still pairs a person that has one deleted and one active membership', () => {
    expect(dublettenFinden(namensgleiche('2026-01-01', true), TAG)).toHaveLength(1);
  });

  it('ignores the deletion once it lies after the day', () => {
    // the deletion is entered valid from 2026-12-31 only
    let b = namensgleiche(null);
    b = aendern(
      b,
      'spaet',
      'm2',
      'geloescht',
      [{ wert: '2026-12-31', gueltigAb: '2026-12-31', erfasstAm: wer.am, quelle: 'app' }],
      wer,
    );
    expect(dublettenFinden(b, TAG)).toHaveLength(1);
  });
});
