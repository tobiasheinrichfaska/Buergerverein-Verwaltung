import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { beitragsarten } from '../../../src/logic/ansichten/beitragsarten';
import { mitgliedDetail } from '../../../src/logic/ansichten/mitgliedDetail';
import {
  beitragsartAnlegen,
  beitragsartBeenden,
  beitragszuordnungAnlegen,
  beitragszuordnungBeenden,
  geplantesEnde,
} from '../../../src/logic/modell/beitraege';
import { LEERER_BESTAND, type Bestand } from '../../../src/logic/modell/typen';
import { beispielAbbildung } from '../speicher/beispielstand';

const wer = { am: '2026-11-19T10:00:00', von: 'anna', geraet: 'pc' };
const zaehler = () => {
  let n = 0;
  return () => `t${++n}`;
};

function zuordnung(seit = '2026-01-01') {
  const neu = zaehler();
  const a = beitragsartAnlegen(
    LEERER_BESTAND,
    neu,
    { code: 'E', bezeichnung: 'Einzel', familie: false, betrag: 30, ab: '2020-01-01' },
    wer,
  );
  const b: Bestand = {
    ...a.bestand,
    objekte: new Map(a.bestand.objekte).set('m1', {
      id: 'm1',
      art: 'mitgliedschaft',
      bezug: {},
      felder: {},
    }),
  };
  const z = beitragszuordnungAnlegen(
    b,
    neu,
    { mitgliedschaftId: 'm1', beitragsartId: a.id, zahlweise: 'j', status: 'aktiv', seit },
    wer,
  );
  return { b: z.bestand, id: z.id, art: a.id, neu };
}

// browser finding 4: ending an assignment showed nothing; an end before the start said „schon beendet“
describe('ending a fee assignment', () => {
  it('an end before the start says so', () => {
    const { b, id, neu } = zuordnung('2026-06-01');
    expect(() => beitragszuordnungBeenden(b, neu, id, '2026-05-31', wer)).toThrow(
      'Der letzte Tag (31.05.2026) liegt vor dem Beginn am 01.06.2026',
    );
  });

  it('an end after an earlier end says „schon beendet“ with the day', () => {
    const { b, id, neu } = zuordnung();
    const r = beitragszuordnungBeenden(b, neu, id, '2026-12-31', wer);
    expect(() => beitragszuordnungBeenden(r, neu, id, '2027-03-01', wer)).toThrow(
      'Ist am 01.03.2027 schon beendet',
    );
  });

  it('the planned end is known while still in force, and an earlier end is possible', () => {
    const { b, id, neu } = zuordnung();
    const r = beitragszuordnungBeenden(b, neu, id, '2026-12-31', wer);
    const o = r.objekte.get(id);
    if (!o) throw new Error('weg');
    expect(geplantesEnde(o, '2026-11-27')).toBe('2026-12-31');
    expect(geplantesEnde(o, '2027-01-01')).toBeUndefined();
    const frueher = beitragszuordnungBeenden(r, neu, id, '2026-11-30', wer).objekte.get(id);
    expect(frueher && geplantesEnde(frueher, '2026-11-27')).toBe('2026-11-30');
  });

  it('the member detail shows the end of the assignment', () => {
    const b = beispielAbbildung().bestand;
    const z = [...b.objekte.values()].find((o) => o.art === 'beitragszuordnung');
    const t = z && b.objekte.get(z.bezug.mitgliedschaftId ?? '');
    const p = [...b.objekte.values()].find(
      (o) => o.art === 'teilnahme' && o.bezug.mitgliedschaftId === t?.id,
    );
    if (!z || !p) throw new Error('kein Beispiel');
    const r = beitragszuordnungBeenden(b, zaehler(), z.id, '2026-12-31', wer);
    const d = mitgliedDetail(r, p.bezug.personId ?? '', '2026-11-27');
    const ansicht = d?.mitgliedschaften.flatMap((m) => m.zuordnungen).find((x) => x.id === z.id);
    expect(ansicht?.felder.find((f) => f.feld === 'gueltig')?.text).toBe('ja (bis 31.12.2026)');
  });

  it('the page shows the planned end and a confirmation', () => {
    const s = readFileSync('src/ui/seiten/BeitragZuordnen.tsx', 'utf8');
    // R7A-1: for a future assignment the end is read from its first day (`ab`), today otherwise
    expect(s).toContain('geplantesEnde(o, ab)');
    expect(s).toContain('früher beenden (bisher bis ${datum(ende)})');
    expect(s).toContain('endet mit dem ${datum(bis)} (letzter Tag).');
  });
});

// browser finding 5: „Beitragsart beenden“ with today as the day changed nothing visible
describe('ending a fee type today', () => {
  it('the row carries the last day while the type is still in force', () => {
    const { b, art, neu } = zuordnung();
    const r = beitragsartBeenden(b, neu, art, '2026-11-27', wer);
    const zeile = beitragsarten(r, '2026-11-27').zeilen.find((z) => z.id === art);
    expect(zeile).toMatchObject({ inKraft: true, endetAm: '2026-11-27' });
    expect(
      beitragsarten(b, '2026-11-27').zeilen.find((z) => z.id === art)?.endetAm,
    ).toBeUndefined();
  });

  it('the page shows it and confirms', () => {
    const s = readFileSync('src/ui/seiten/Beitragsarten.tsx', 'utf8');
    expect(s).toContain('(letzter Tag ${datum(z.endetAm)})');
    expect(s).toContain('gilt bis einschließlich ${datum(tag)}');
  });
});
