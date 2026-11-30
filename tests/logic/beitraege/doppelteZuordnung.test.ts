// R7A-1: a fee type assigned twice to a membership must never be charged twice — neither when the second
// assignment is entered while a later one exists, nor for overlapping data that came from an import or from
// two devices offline.
import { describe, expect, it } from 'vitest';
import { laufBuchen, laufVorschau } from '../../../src/logic/beitraege/lauf';
import {
  beitragsartAnlegen,
  beitragszuordnungAnlegen,
  beitragszuordnungBeenden,
  beitragszuordnungZuruecknehmen,
  doppelteZuordnungen,
  zuordnungZaehltAb,
  zuordnungenUeberschneiden,
} from '../../../src/logic/modell/beitraege';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';
import { LEERER_BESTAND, type Bestand, type Eintrag } from '../../../src/logic/modell/typen';

const wer = { am: '2026-06-01T10:00:00', von: 'anna', geraet: 'pc' };
const e = (wert: Eintrag['wert'], gueltigAb?: string): Eintrag => ({
  wert,
  ...(gueltigAb ? { gueltigAb } : {}),
  erfasstAm: wer.am,
  quelle: 'app',
});
const MID = 'mitgliedschaft:1';

function grund() {
  let n = 0;
  const neu = () => `t${++n}`;
  let b: Bestand = objektAnlegen(LEERER_BESTAND, MID, 'mitgliedschaft');
  b = aendern(b, 'c1', MID, 'mitgliedsnummer', [e('100')], wer);
  b = aendern(b, 'c2', MID, 'eintritt', [e('2020-01-01')], wer);
  const art = beitragsartAnlegen(
    b,
    neu,
    { code: 'E', bezeichnung: 'Einzel', familie: false, betrag: 30, ab: '2020-01-01' },
    wer,
  );
  return { b: art.bestand, neu, art: art.id };
}
const zu = (art: string, seit: string, zahlweise = 'j') => ({
  mitgliedschaftId: MID,
  beitragsartId: art,
  zahlweise,
  status: 'a',
  seit,
});
const lauf2027 = { jahr: 2027, zeitraum: 'jahr' as const, stichtag: '2027-01-01' };

describe('R7A-1: assigning the same fee type again', () => {
  it('the audit scenario: E from 2027 exists, E again from 2026-06-01 is refused (was 60 € instead of 30 €)', () => {
    const { b, neu, art } = grund();
    const kuenftig = beitragszuordnungAnlegen(b, neu, zu(art, '2027-01-01'), wer).bestand;
    expect(() => beitragszuordnungAnlegen(kuenftig, neu, zu(art, '2026-06-01'), wer)).toThrow(
      /schon zugeordnet, ab 01\.01\.2027/,
    );
  });

  it('R8-2: without a planned end no later day helps, so the message does not advise one', () => {
    const { b, neu, art } = grund();
    const kuenftig = beitragszuordnungAnlegen(b, neu, zu(art, '2027-01-01'), wer).bestand;
    let meldung = '';
    try {
      beitragszuordnungAnlegen(kuenftig, neu, zu(art, '2026-06-01'), wer);
    } catch (f) {
      meldung = (f as Error).message;
    }
    expect(meldung).toMatch(/ab 01\.01\.2027: bitte jene Zuordnung zurücknehmen$/);
    expect(meldung).not.toMatch(/späteren Tag/);
    // the advice it used to give really never works
    expect(() => beitragszuordnungAnlegen(kuenftig, neu, zu(art, '2030-01-01'), wer)).toThrow();
  });

  it('R8-2: with a planned end the message names the first possible day, and that day works', () => {
    const { b, neu, art } = grund();
    const k = beitragszuordnungAnlegen(b, neu, zu(art, '2027-01-01'), wer);
    const r = beitragszuordnungBeenden(k.bestand, neu, k.id, '2027-06-30', wer);
    expect(() => beitragszuordnungAnlegen(r, neu, zu(art, '2026-06-01'), wer)).toThrow(
      /zurücknehmen oder als „Seit“ frühestens den 01\.07\.2027 wählen$/,
    );
    expect(() => beitragszuordnungAnlegen(r, neu, zu(art, '2027-06-30'), wer)).toThrow();
    expect(() => beitragszuordnungAnlegen(r, neu, zu(art, '2027-07-01'), wer)).not.toThrow();
  });

  it('an assignment that ended before „Seit“ is no duplicate; one ending on or after it is', () => {
    const { b, neu, art } = grund();
    const z = beitragszuordnungAnlegen(b, neu, zu(art, '2024-01-01'), wer);
    const beendet = beitragszuordnungBeenden(z.bestand, neu, z.id, '2026-05-31', wer);
    expect(() => beitragszuordnungAnlegen(beendet, neu, zu(art, '2026-06-01'), wer)).not.toThrow();
    expect(() => beitragszuordnungAnlegen(beendet, neu, zu(art, '2026-05-31'), wer)).toThrow(
      /schon zugeordnet/,
    );
  });

  it('an imported assignment (no `gueltig`, `seit` later) counts from its `seit` on', () => {
    const { b, neu, art } = grund();
    const id = 'beitragszuordnung:spg-1';
    let r = objektAnlegen(b, id, 'beitragszuordnung', {
      mitgliedschaftId: MID,
      beitragsartId: art,
    });
    r = aendern(r, 'i1', id, 'zahlweise', [e('j')], wer);
    r = aendern(r, 'i2', id, 'seit', [e('2027-01-01')], wer);
    const o = r.objekte.get(id);
    if (!o) throw new Error('missing');
    expect(zuordnungZaehltAb(o, '2026-06-01')).toBe('2027-01-01');
    expect(() => beitragszuordnungAnlegen(r, neu, zu(art, '2026-06-01'), wer)).toThrow(
      /ab 01\.01\.2027/,
    );
  });
});

describe('R7A-1: the fee run never books one cover twice', () => {
  /** Two overlapping assignments of E written straight in (as an import or two offline devices leave them). */
  function doppelt(zweiteZahlweise = 'j') {
    const { b, neu, art } = grund();
    const a = beitragszuordnungAnlegen(b, neu, zu(art, '2026-06-01'), wer);
    const id = 'beitragszuordnung:app-zweites-geraet';
    let r = objektAnlegen(a.bestand, id, 'beitragszuordnung', {
      mitgliedschaftId: MID,
      beitragsartId: art,
    });
    r = aendern(r, 'd1', id, 'zahlweise', [e(zweiteZahlweise, '2027-01-01')], wer);
    r = aendern(r, 'd2', id, 'status', [e('a', '2027-01-01')], wer);
    r = aendern(r, 'd3', id, 'seit', [e('2027-01-01', '2027-01-01')], wer);
    r = aendern(r, 'd4', id, 'gueltig', [e(true, '2027-01-01')], wer);
    return { r, neu, ersteId: a.id, zweiteId: id };
  }

  it('the second assignment is reported as not assignable, only 30 € are booked', () => {
    const { r, neu, ersteId, zweiteId } = doppelt();
    const v = laufVorschau(r, lauf2027);
    expect(v.anzahlNeu).toBe(1);
    expect(v.summeCent).toBe(3000);
    expect(v.nichtZuordenbar).toEqual([
      expect.objectContaining({
        zuordnungId: zweiteId,
        grund: expect.stringMatching(/doppelt zugeordnet/),
      }),
    ]);
    const l = laufBuchen(r, neu, v, wer);
    expect(l.gebucht).toBe(1);
    expect(
      [...l.bestand.objekte.values()].filter((o) => o.art === 'kontobuchung' && o.bezug.laufId),
    ).toHaveLength(1);
    expect(v.zeilen[0]?.positionen.map((p) => p.zuordnungId)).toEqual([ersteId]);
    expect(doppelteZuordnungen(r, MID)).toEqual(new Set([ersteId, zweiteId]));
  });

  it('a monthly second assignment over a yearly first one: all its months are held back, one message', () => {
    const { r } = doppelt('m');
    const v = laufVorschau(r, lauf2027);
    expect(v.summeCent).toBe(3000);
    expect(v.nichtZuordenbar.filter((x) => /doppelt/.test(x.grund))).toHaveLength(1);
  });

  it('assignments of the same type that do not overlap are both booked in their own years', () => {
    const { b, neu, art } = grund();
    const a = beitragszuordnungAnlegen(b, neu, zu(art, '2025-01-01'), wer);
    const r = beitragszuordnungBeenden(a.bestand, neu, a.id, '2026-12-31', wer);
    const r2 = beitragszuordnungAnlegen(r, neu, zu(art, '2027-01-01'), wer).bestand;
    expect(doppelteZuordnungen(r2, MID).size).toBe(0);
    expect(laufVorschau(r2, lauf2027).nichtZuordenbar).toEqual([]);
    expect(laufVorschau(r2, lauf2027).summeCent).toBe(3000);
  });
});

describe('R7A-1: a future assignment can be taken back', () => {
  it('not begun yet: taken back, then it never counts and E can be assigned again', () => {
    const { b, neu, art } = grund();
    const z = beitragszuordnungAnlegen(b, neu, zu(art, '2027-01-01'), wer);
    const r = beitragszuordnungZuruecknehmen(z.bestand, neu, z.id, '2026-06-01', wer);
    const o = r.objekte.get(z.id);
    if (!o) throw new Error('missing');
    expect(zuordnungZaehltAb(o, '2026-06-01')).toBeUndefined();
    expect(laufVorschau(r, lauf2027).anzahlNeu).toBe(0);
    expect(() => beitragszuordnungAnlegen(r, neu, zu(art, '2026-06-01'), wer)).not.toThrow();
    // the history keeps it
    expect(r.protokoll.at(-1)).toMatchObject({ objektId: z.id, feld: 'gueltig' });
  });

  it('one that already counts is not taken back but ended; a future one may also be ended after its start', () => {
    const { b, neu, art } = grund();
    const z = beitragszuordnungAnlegen(b, neu, zu(art, '2026-01-01'), wer);
    expect(() => beitragszuordnungZuruecknehmen(z.bestand, neu, z.id, '2026-06-01', wer)).toThrow(
      /mit einem letzten Tag beenden/,
    );
    const k = beitragszuordnungAnlegen(grund().b, neu, zu(art, '2027-01-01'), wer);
    const r = beitragszuordnungBeenden(k.bestand, neu, k.id, '2027-06-30', wer);
    const o = r.objekte.get(k.id);
    if (!o) throw new Error('missing');
    expect(zuordnungZaehltAb(o, '2027-07-01')).toBeUndefined();
  });

  it('overlap is symmetric and respects ends', () => {
    const { b, neu, art } = grund();
    const a = beitragszuordnungAnlegen(b, neu, zu(art, '2025-01-01'), wer);
    const r = beitragszuordnungBeenden(a.bestand, neu, a.id, '2026-12-31', wer);
    const c = beitragszuordnungAnlegen(r, neu, zu(art, '2027-01-01'), wer);
    const x = c.bestand.objekte.get(a.id);
    const y = c.bestand.objekte.get(c.id);
    if (!x || !y) throw new Error('missing');
    expect(zuordnungenUeberschneiden(x, y)).toBe(false);
    expect(zuordnungenUeberschneiden(y, x)).toBe(false);
  });
});
