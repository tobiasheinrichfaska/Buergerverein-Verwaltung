import { describe, expect, it } from 'vitest';
import { mandateListe } from '../../../src/logic/ansichten/mandate';
import { einzugAusBestand } from '../../../src/logic/lastschrift/einzug';
import {
  bisherEingezogen,
  einzugVermerken,
  einzugsverlauf,
} from '../../../src/logic/lastschrift/verlauf';
import { aendern, BestandFehler, objektAnlegen } from '../../../src/logic/modell/bestand';
import type { Bestand, Feld } from '../../../src/logic/modell/typen';
import { IBAN_A } from 'sepa-lastschrift/testhilfen';
import { beispielAbbildung } from '../speicher/beispielstand';

const { bestand } = beispielAbbildung();
const tag = '2026-11-19';
const glaeubiger = { name: 'Beispielverein', iban: IBAN_A, glaeubigerId: 'DE98ZZZ09999999999' };
const wer = { am: '2026-11-19T10:00:00', von: 'tester' };
const zaehler = () => {
  let n = 0;
  return () => `t${++n}`;
};
const lauf = (b: Bestand) => einzugAusBestand(b, tag, { glaeubiger });
const eintrag = (wert: string): Feld => [{ wert, erfasstAm: '2026-11-01T09:30:00', quelle: 'app' }];
const angaben = { ausfuehrungsdatum: '2026-11-23', dateiname: 'einzug-2026-11-23.xml' };

describe('einzugVermerken', () => {
  const e = lauf(bestand);
  const summe = e.zeilen.reduce((s, z) => s + z.posten.betragCent, 0);
  const r = einzugVermerken(bestand, zaehler(), e, angaben, wer);

  it('stores one object of kind einzug with its fields', () => {
    const o = r.bestand.objekte.get(r.id);
    expect(o?.art).toBe('einzug');
    expect(o?.felder.ausfuehrungsdatum?.at(-1)?.wert).toBe('2026-11-23');
    expect(o?.felder.dateiname?.at(-1)?.wert).toBe('einzug-2026-11-23.xml');
    expect(o?.felder.summeCent?.at(-1)?.wert).toBe(summe);
    const liste = JSON.parse(String(o?.felder.mitgliedschaften?.at(-1)?.wert)) as unknown[];
    expect(liste).toHaveLength(e.zeilen.length);
  });

  it('is readable as history', () => {
    const verlauf = einzugsverlauf(r.bestand);
    expect(verlauf).toHaveLength(1);
    expect(verlauf[0]?.posten).toHaveLength(e.zeilen.length);
    expect(verlauf[0]?.summeCent).toBe(summe);
    expect(verlauf[0]?.dateiname).toBe(angaben.dateiname);
  });

  it('records every mandate with the execution day', () => {
    const m = bisherEingezogen(r.bestand);
    expect(m.size).toBe(e.zeilen.length);
    for (const z of e.zeilen) expect(m.get(z.mandatId)).toBe('2026-11-23');
    expect(bisherEingezogen(bestand).size).toBe(0);
  });

  it('refuses the same run twice, an empty run and a bad day', () => {
    expect(() => einzugVermerken(r.bestand, zaehler(), e, angaben, wer)).toThrow(BestandFehler);
    expect(() =>
      einzugVermerken(bestand, zaehler(), { ...e, einzug: undefined, zeilen: [] }, angaben, wer),
    ).toThrow(BestandFehler);
    expect(() =>
      einzugVermerken(bestand, zaehler(), e, { ...angaben, ausfuehrungsdatum: '2026-02-30' }, wer),
    ).toThrow(BestandFehler);
  });

  it('a mandate marked first-time becomes a follow-up after the run is noted', () => {
    const mandatId = e.zeilen[0]?.mandatId as string;
    const erst = aendern(bestand, 'x1', mandatId, 'folge', eintrag('erst'), wer);
    const vorher = lauf(erst).zeilen.find((z) => z.mandatId === mandatId);
    expect(vorher?.sequenztyp).toBe('FRST');
    const v = einzugVermerken(erst, zaehler(), lauf(erst), angaben, wer);
    // the noted amount is not collected again: a new claim shows the sequence type
    const mid = vorher?.mitgliedschaftId as string;
    const id = 'buchung:test:1';
    let neu = objektAnlegen(v.bestand, id, 'kontobuchung', { mitgliedschaftId: mid });
    neu = aendern(neu, 'x2', id, 'art', eintrag('soll'), wer);
    neu = aendern(
      neu,
      'x3',
      id,
      'betragCent',
      [{ wert: 500, erfasstAm: wer.am, quelle: 'app' }],
      wer,
    );
    const nachher = lauf(neu).zeilen.find((z) => z.mandatId === mandatId);
    expect(nachher?.sequenztyp).toBe('RCUR');
  });

  it('an explicit map is merged: the later day wins', () => {
    const mandatId = e.zeilen[0]?.mandatId as string;
    const l = mandateListe(r.bestand, tag, {
      bisherEingezogen: new Map([[mandatId, '2026-12-31']]),
    });
    expect(l.find((z) => z.mandatId === mandatId)?.letzteNutzung).toBe('2026-12-31');
  });
});

describe('mandate page reads the history', () => {
  it('sequence and last use follow the noted collection', () => {
    const e = lauf(bestand);
    const mandatId = e.zeilen[0]?.mandatId as string;
    const erst = aendern(bestand, 'x1', mandatId, 'folge', eintrag('erst'), wer);
    const v = einzugVermerken(erst, zaehler(), lauf(erst), angaben, wer);
    const vorher = mandateListe(erst, tag).find((z) => z.mandatId === mandatId);
    const nachher = mandateListe(v.bestand, tag).find((z) => z.mandatId === mandatId);
    expect(vorher?.sequenz).toBe('erst');
    expect(nachher?.sequenz).toBe('folge');
    expect(nachher?.letzteNutzung).toBe('2026-11-23');
  });
});

describe('einzugsverlauf is strict about what it reads', () => {
  it('skips an entry whose list is not valid JSON of the expected shape', () => {
    const e = lauf(bestand);
    const r = einzugVermerken(bestand, zaehler(), e, angaben, wer);
    for (const kaputt of ['{kein json', '{"a":1}', '[{"m":1}]', '[]']) {
      const b = aendern(r.bestand, `x-${kaputt}`, r.id, 'mitgliedschaften', eintrag(kaputt), wer);
      expect(einzugsverlauf(b)).toEqual([]);
      expect(bisherEingezogen(b).size).toBe(0);
    }
  });
});
