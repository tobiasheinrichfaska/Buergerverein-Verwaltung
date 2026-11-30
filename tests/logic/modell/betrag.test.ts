import { describe, expect, it } from 'vitest';
import { bearbeitungAnwenden } from '../../../src/logic/abgleich/vorschlaege';
import { betragInCent } from '../../../src/logic/auswertung/definition';
import { kontoauszugLesen } from '../../../src/logic/beitraege/zahlungen';
import {
  betragEingabeLesen,
  betragParsen,
  jahresbetragLesen,
  zahlfeldLesen,
  zahlParsen,
} from '../../../src/logic/modell/betrag';
import { EintragFehler } from '../../../src/logic/modell/eintraege';
import { feldPruefen } from '../../../src/logic/pruefung/feld';
import type { Feld } from '../../../src/logic/modell/typen';

// R12-1: „Beitragsarten“ read a dot as decimal separator, so „1.000“ was stored as 1,00 €/Jahr.
describe('one strict amount parser (R12-1)', () => {
  it.each([
    ['1.000', 100000],
    ['1.000,50', 100050],
    ['1000,5', 100050],
    ['12.50', 1250],
    ['-12,50', -1250],
    ['12,50-', -1250],
    ['  7  ', 700],
    ['1 000,50', 100050],
    ['1\u00a0000,50\u202f€', 100050],
    ['12,50 €', 1250],
    ['€ 12,50', 1250],
    ['€12', 1200],
    ['-5 €', -500],
    ['5 EUR', 500],
    ['1.000.000', 100000000],
    ['1,234.56', 123456],
  ])('%j → %i cent', (s, cent) => {
    expect(betragParsen(s)).toBe(cent);
  });

  it.each([
    '',
    '   ',
    '€',
    '1,000',
    '1,000,000',
    '1.00.0',
    '1.0000',
    '12,345',
    '1€2',
    '12 34',
    '1 2,5',
    '- -5',
    '-5-',
    '+5-',
    '€ +5-',
    '.5',
    ',5',
    '1e3',
    '0x10',
    'Infinity',
  ])('refuses %j', (s) => {
    expect(betragParsen(s)).toBeUndefined();
  });

  it('typed amounts get a German message instead of a guess', () => {
    expect(betragEingabeLesen('1.000')).toEqual({ cent: 100000 });
    expect(betragEingabeLesen('')).toEqual({ fehler: 'Bitte einen Betrag eingeben.' });
    expect(betragEingabeLesen('1,000')).toMatchObject({
      fehler: expect.stringMatching(/nicht eindeutig/),
    });
    expect(betragEingabeLesen('12,345')).toMatchObject({
      fehler: expect.stringMatching(/nicht eindeutig/),
    });
    expect(betragEingabeLesen('1,2345')).toMatchObject({
      fehler: expect.stringMatching(/mehr als zwei Nachkommastellen/),
    });
    expect(betragEingabeLesen('1.00.0')).toMatchObject({
      fehler: expect.stringMatching(/kein Betrag/),
    });
    expect(betragEingabeLesen('-5', 'nichtNegativ')).toMatchObject({
      fehler: expect.stringMatching(/negativ/),
    });
    expect(betragEingabeLesen('0', 'nichtNegativ')).toEqual({ cent: 0 });
    expect(betragEingabeLesen('0', 'positiv')).toMatchObject({
      fehler: expect.stringMatching(/größer als 0/),
    });
  });

  it('the yearly rate of a fee type: „1.000“ is 1000 €, never 1 €', () => {
    expect(jahresbetragLesen('1.000')).toBe(1000);
    expect(jahresbetragLesen('1.200,00')).toBe(1200);
    expect(jahresbetragLesen('12,5')).toBe(12.5);
    expect(jahresbetragLesen('12.50')).toBe(12.5);
    expect(() => jahresbetragLesen('1,000')).toThrow(EintragFehler);
    expect(() => jahresbetragLesen('-30')).toThrow(/negativ/);
    expect(() => jahresbetragLesen('')).toThrow(/Bitte einen Betrag/);
  });

  it('the evaluation configurator reads amounts the same way', () => {
    expect(betragInCent('1.000')).toBe(100000);
    expect(betragInCent('12,5')).toBe(1250);
    expect(betragInCent('-3')).toBe(-300);
    expect(betragInCent('1,000')).toBeUndefined();
  });

  it('a bank statement with dot decimals still reads', () => {
    const a = kontoauszugLesen(
      'Buchungstag;Name Zahlungsbeteiligter;Verwendungszweck;Betrag\r\n' +
        '05.03.2026;Max Mustermann;Beitrag;1234.50\r\n' +
        '06.03.2026;Erika Beispiel;Beitrag;1,234.50\r\n',
    );
    expect(a.fehler).toEqual([]);
    expect(a.zeilen.map((z) => z.betragCent)).toEqual([123450, 123450]);
  });
});

describe('number fields never store a guess (R12-1)', () => {
  it('plain numbers: integer, comma decimal, a stored dot decimal coming back', () => {
    expect(zahlParsen('12')).toBe(12);
    expect(zahlParsen('-3')).toBe(-3);
    expect(zahlParsen('12,5')).toBe(12.5);
    expect(zahlParsen('12.5')).toBe(12.5);
    expect(zahlParsen('1.000')).toBeUndefined();
    expect(zahlParsen('1,000')).toBe(1);
    expect(zahlParsen('1.000,5')).toBeUndefined();
    expect(zahlParsen('1e3')).toBeUndefined();
    expect(zahlParsen('')).toBeUndefined();
  });

  it('per field: cent whole, yearly rate in euro, empty stays empty', () => {
    expect(zahlfeldLesen('betragCent', '2400')).toBe(2400);
    expect(() => zahlfeldLesen('betragCent', '24,00')).toThrow(EintragFehler);
    expect(() => zahlfeldLesen('betragCent', '1.000')).toThrow(EintragFehler);
    expect(zahlfeldLesen('betragJahr', '1.000')).toBe(1000);
    expect(zahlfeldLesen('folge', '3')).toBe(3);
    expect(() => zahlfeldLesen('folge', 'drei')).toThrow(/keine eindeutige Zahl/);
    expect(() => zahlfeldLesen('folge', '1.000')).toThrow(EintragFehler);
    expect(zahlfeldLesen('folge', '')).toBe('');
  });

  it('an edited proposal of a number field: an unclear number is a finding', () => {
    const vorgeschlagen: Feld = [
      { wert: 30, gueltigAb: '2026-01-01', erfasstAm: '2026-11-20T10:00:00', quelle: 'app' },
    ];
    const wer = { am: '2026-11-27T10:00:00', von: 'anna', geraet: 'x' };
    const neu = (wert: string) => [{ ab: '2026-01-01', bis: '', wert }];
    expect(bearbeitungAnwenden(vorgeschlagen, neu('1.000'), wer, 'betragJahr')).toMatchObject({
      feld: [{ wert: 1000 }],
    });
    expect(bearbeitungAnwenden(vorgeschlagen, neu('1,000'), wer, 'betragJahr')).toMatchObject({
      fehler: expect.stringMatching(/nicht eindeutig/),
    });
    expect(bearbeitungAnwenden(vorgeschlagen, neu('1.000'), wer)).toMatchObject({
      fehler: expect.stringMatching(/keine eindeutige Zahl/),
    });
  });

  it('the hint for a yearly rate reads like storing it', () => {
    expect(feldPruefen('beitragsart', 'betragJahr', '1.000')).toMatchObject({ ok: true });
    expect(feldPruefen('beitragsart', 'betragJahr', '1.500')).toMatchObject({
      ok: true,
      meldung: expect.stringMatching(/hoch/),
    });
    expect(feldPruefen('beitragsart', 'betragJahr', '1,000')).toMatchObject({ ok: false });
    expect(feldPruefen('kontobuchung', 'betragCent', '2400')).toMatchObject({ ok: true });
    expect(feldPruefen('kontobuchung', 'betragCent', '1,000')).toMatchObject({ ok: false });
  });
});
