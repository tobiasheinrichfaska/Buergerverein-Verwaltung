import { describe, expect, it } from 'vitest';
import type { Bestand, Eintrag, Objekt } from '../../../src/logic/modell/typen';
import { bestandPruefen } from '../../../src/logic/pruefung/feld';
import { vereinFeldHinweis } from '../../../src/logic/pruefung/verein';

const IBAN_DE = 'DE89370400440532013000';
const eintrag = (wert: Eintrag['wert']): Eintrag => ({
  wert,
  erfasstAm: '2026-11-19T10:00:00',
  quelle: 'app',
});
const objekt = (id: string, art: Objekt['art'], felder: Record<string, string>): Objekt => ({
  id,
  art,
  bezug: {},
  felder: Object.fromEntries(Object.entries(felder).map(([k, v]) => [k, [eintrag(v)]])),
});
const bestandMit = (...objekte: Objekt[]): Bestand => ({
  objekte: new Map(objekte.map((o) => [o.id, o])),
  protokoll: [],
});

describe('BIC against the IBAN of the club (verein)', () => {
  it('notes a BIC with a foreign country code on the field bic', () => {
    expect(vereinFeldHinweis('bic', 'TESTFRPP', { iban: IBAN_DE })).toMatch(/FR/);
    expect(vereinFeldHinweis('bic', 'TESTDEFF', { iban: IBAN_DE })).toBeUndefined();
  });
  it('notes an IBAN whose country does not fit the BIC on the field iban', () => {
    expect(vereinFeldHinweis('iban', IBAN_DE, { bic: 'TESTFRPP' })).toMatch(/FR/);
    expect(vereinFeldHinweis('iban', IBAN_DE, { bic: 'TESTDEFF' })).toBeUndefined();
  });
  it('gives no note without the other field', () => {
    expect(vereinFeldHinweis('bic', 'TESTFRPP')).toBeUndefined();
    expect(vereinFeldHinweis('bic', 'TESTFRPP', { iban: '' })).toBeUndefined();
  });
  it('keeps the format check of the BIC itself', () => {
    expect(vereinFeldHinweis('bic', 'TESTQQFF', { iban: IBAN_DE })).toMatch(/Länderkürzel/);
  });
  it('bestandPruefen checks the club object like a bank account', () => {
    const b = bestandMit(objekt('v', 'verein', { iban: IBAN_DE, bic: 'TESTFRPP' }));
    const funde = bestandPruefen(b, '2026-11-19').filter((f) => f.objektart === 'verein');
    expect(funde).toEqual([
      expect.objectContaining({ objektId: 'v', feld: 'bic', art: 'hinweis' }),
    ]);
  });
  it('bestandPruefen gives no note for a fitting club BIC', () => {
    const b = bestandMit(objekt('v', 'verein', { iban: IBAN_DE, bic: 'TESTDEFF' }));
    expect(bestandPruefen(b, '2026-11-19').filter((f) => f.objektart === 'verein')).toEqual([]);
  });
});
