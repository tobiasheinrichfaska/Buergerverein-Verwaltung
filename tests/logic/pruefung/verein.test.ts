import { describe, expect, it } from 'vitest';
import {
  registernummerPruefen,
  steuernummerPruefen,
  ustIdPruefen,
  vereinFeldHinweis,
} from '../../../src/logic/pruefung/verein';

describe('club field checks', () => {
  it('VAT number', () => {
    expect(ustIdPruefen('de 123 456 789')).toMatchObject({ ok: true, normalisiert: 'DE123456789' });
    expect(ustIdPruefen('DE12345').ok).toBe(false);
    expect(ustIdPruefen('').ok).toBe(false);
  });
  it('tax number', () => {
    expect(steuernummerPruefen('12/345/67890').ok).toBe(true);
    expect(steuernummerPruefen('123').ok).toBe(false);
    expect(steuernummerPruefen('12-345-67890').ok).toBe(false);
  });
  it('register number is free text, only very long entries are noted', () => {
    expect(registernummerPruefen('VR 1234').ok).toBe(true);
    expect(registernummerPruefen('x'.repeat(61)).ok).toBe(false);
  });
  it('hint per field; empty and unchecked fields give none', () => {
    // valid creditor id (checksum) from the checks' own tests
    expect(vereinFeldHinweis('glaeubigerId', 'DE98ZZZ09999999999')).toBeUndefined();
    expect(vereinFeldHinweis('glaeubigerId', 'DE00ZZZ09999999999')).toMatch(/Gläubiger/);
    expect(vereinFeldHinweis('ustId', 'DE1')).toMatch(/USt-IdNr/);
    expect(vereinFeldHinweis('iban', 'DE00')).toBeDefined();
    expect(vereinFeldHinweis('email', 'kein-at')).toBeDefined();
    expect(vereinFeldHinweis('ustId', '  ')).toBeUndefined();
    expect(vereinFeldHinweis('name', 'Bürgerverein')).toBeUndefined();
  });
});
