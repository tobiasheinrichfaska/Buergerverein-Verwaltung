import { describe, expect, it } from 'vitest';
import { LEERER_BESTAND } from '../../../src/logic/modell/typen';
import {
  RechteFehler,
  darfRechteVerwalten,
  darfSeiteLesen,
  darfSeiteSchreiben,
  rechteSetzen,
  rechteVon,
} from '../../../src/logic/rechte/rechte';
import { RECHTE_SEITEN } from '../../../src/logic/rechte/seiten';
import {
  VORLAGEN,
  vorlageAlsRechte,
  vorlageAnwenden,
  vorlageVon,
} from '../../../src/logic/rechte/vorlagen';

const wer = { am: '2026-11-20T10:00:00', von: 'anna', geraet: 'pc' };
const TAG = '2026-11-20';
let n = 0;
const id = () => `v${++n}`;
const vorlage = (v: string) => {
  const x = vorlageVon(v);
  if (!x) throw new Error(v);
  return x;
};

describe('templates', () => {
  it('the five templates exist and contain only known pages', () => {
    expect(VORLAGEN.map((v) => v.id)).toEqual([
      'vorstand',
      'kassenwart',
      'mitgliederverwalter',
      'schriftfuehrer',
      'lesezugriff',
    ]);
    for (const v of VORLAGEN)
      for (const s of [...v.lesen, ...v.schreiben]) expect(RECHTE_SEITEN).toContain(s);
  });

  it('Vorstand = everything incl. managing; Lesezugriff = all pages read only', () => {
    const v = vorlageAlsRechte(vorlage('vorstand'));
    expect(v.rechteVerwalten).toBe(true);
    expect(Object.keys(v.seiten)).toHaveLength(RECHTE_SEITEN.length);
    const l = vorlageAlsRechte(vorlage('lesezugriff'));
    expect(l.rechteVerwalten).toBe(false);
    expect(Object.values(l.seiten).every((r) => r.lesen && !r.schreiben)).toBe(true);
    expect(Object.keys(l.seiten)).toHaveLength(RECHTE_SEITEN.length);
  });

  it('Kassenwart writes fees, debit, mandates, arrears, runs; only reads members', () => {
    const r = vorlageAlsRechte(vorlage('kassenwart'));
    for (const s of ['beitraege', 'einzug', 'mandate', 'rueckstaende', 'laeufe'] as const)
      expect(r.seiten[s]?.schreiben).toBe(true);
    expect(r.seiten.mitglieder).toEqual({ lesen: true, schreiben: false });
    expect(r.seiten.dubletten).toBeUndefined();
    expect(r.rechteVerwalten).toBe(false);
  });

  it('Schriftführer reads members and evaluations, writes birthdays and documents', () => {
    const r = vorlageAlsRechte(vorlage('schriftfuehrer'));
    expect(r.seiten.mitglieder?.schreiben).toBe(false);
    expect(r.seiten.auswertungen?.schreiben).toBe(false);
    expect(r.seiten.geburtstage?.schreiben).toBe(true);
    expect(r.seiten.dokumente?.schreiben).toBe(true);
  });

  it("applying a template stores it as the user's rights", () => {
    const b = vorlageAnwenden(LEERER_BESTAND, id(), 'anna', 'bert', 'kassenwart', TAG, wer);
    expect(darfSeiteSchreiben(b, 'bert', 'einzug', TAG)).toBe(true);
    expect(darfSeiteLesen(b, 'bert', 'dubletten', TAG)).toBe(false);
    expect(rechteVon(b, 'anna', TAG).rechteVerwalten).toBe(true);
  });

  it('a template replaces earlier rights', () => {
    let b = vorlageAnwenden(LEERER_BESTAND, id(), 'anna', 'bert', 'kassenwart', TAG, wer);
    b = vorlageAnwenden(b, id(), 'anna', 'bert', 'schriftfuehrer', TAG, wer);
    expect(darfSeiteLesen(b, 'bert', 'einzug', TAG)).toBe(false);
    expect(darfSeiteSchreiben(b, 'bert', 'geburtstage', TAG)).toBe(true);
  });

  it('the same refusals as rechteSetzen: not oneself more, not without the right', () => {
    let b = vorlageAnwenden(LEERER_BESTAND, id(), 'anna', 'bert', 'kassenwart', TAG, wer);
    // bert may not manage rights: no template for anybody, not even himself
    expect(() => vorlageAnwenden(b, id(), 'bert', 'carla', 'lesezugriff', TAG, wer)).toThrow(
      RechteFehler,
    );
    expect(() => vorlageAnwenden(b, id(), 'bert', 'bert', 'lesezugriff', TAG, wer)).toThrow(
      RechteFehler,
    );
    // as a manager with kassenwart rights he cannot give himself more, but can take away
    b = rechteSetzen(
      b,
      id(),
      'anna',
      'bert',
      { ...vorlageAlsRechte(vorlage('kassenwart')), rechteVerwalten: true },
      TAG,
      wer,
    );
    expect(() => vorlageAnwenden(b, id(), 'bert', 'bert', 'vorstand', TAG, wer)).toThrow(
      /selbst keine Rechte/,
    );
    // lesezugriff reads pages he has no right for: more, refused
    expect(() => vorlageAnwenden(b, id(), 'bert', 'bert', 'lesezugriff', TAG, wer)).toThrow(
      /selbst keine Rechte/,
    );
    b = rechteSetzen(
      b,
      id(),
      'bert',
      'bert',
      { seiten: { einzug: { lesen: true, schreiben: false } }, rechteVerwalten: false },
      TAG,
      wer,
    );
    expect(darfSeiteSchreiben(b, 'bert', 'einzug', TAG)).toBe(false);
    expect(darfRechteVerwalten(b, 'bert', TAG)).toBe(false);
  });

  it('an unknown template is refused', () => {
    expect(() => vorlageAnwenden(LEERER_BESTAND, id(), 'anna', 'bert', 'chef', TAG, wer)).toThrow(
      /gibt es nicht/,
    );
  });
});
