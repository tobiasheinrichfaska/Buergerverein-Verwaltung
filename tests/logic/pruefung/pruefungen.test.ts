import { describe, expect, it } from 'vitest';
import {
  datumPruefen,
  emailPruefen,
  geburtsdatumPruefen,
  plzPruefen,
  steuerIdPruefen,
  svNummerPruefen,
  telefonPruefen,
  zahlPruefen,
} from '../../../src/logic/pruefung/pruefungen';

describe('plzPruefen', () => {
  it('accepts five digits for Germany (no land, D, Deutschland)', () => {
    expect(plzPruefen('99993')).toMatchObject({ ok: true, normalisiert: '99993' });
    expect(plzPruefen('D-99993', 'Deutschland').normalisiert).toBe('99993');
    expect(plzPruefen(' 01067 ', 'DE').ok).toBe(true);
  });
  it('rejects four digits, letters and 00xxx', () => {
    expect(plzPruefen('7613').ok).toBe(false);
    expect(plzPruefen('7613A').ok).toBe(false);
    expect(plzPruefen('00123').ok).toBe(false);
    expect(plzPruefen('').ok).toBe(false);
  });
  it('checks known foreign formats and otherwise roughly', () => {
    expect(plzPruefen('1012 ab', 'NL')).toMatchObject({ ok: true, normalisiert: '1012 AB' });
    expect(plzPruefen('1012', 'NL').ok).toBe(false);
    expect(plzPruefen('SW1A 1AA', 'GB').meldung).toMatch(/grob/);
    expect(plzPruefen('!', 'GB').ok).toBe(false);
  });
});

describe('emailPruefen', () => {
  it('accepts an address and lowers the domain', () => {
    expect(emailPruefen(' Anna@Beispiel.DE ')).toMatchObject({
      ok: true,
      normalisiert: 'Anna@beispiel.de',
    });
    expect(emailPruefen('a.b-c+d@mail.beispiel.de').meldung).toBeUndefined();
  });
  it('notes umlauts before the @', () => {
    const e = emailPruefen('marion.äpfelbaum@beispiel.de');
    expect(e.ok).toBe(true);
    expect(e.meldung).toMatch(/Umlaute/);
  });
  it('rejects missing @, missing dot, double dots, blanks inside and an empty value', () => {
    for (const s of ['anna.beispiel.de', 'anna@beispiel', 'a..b@x.de', '@x.de', 'a@x.d', ''])
      expect(emailPruefen(s).ok, s).toBe(false);
  });
  it('notes non-ASCII letters in the domain (Punycode needed for sending), still ok', () => {
    const e = emailPruefen('anna@bücher.de');
    expect(e.ok).toBe(true);
    expect(e.art).toBe('hinweis');
    expect(e.meldung).toBe(
      'Die Domain enthält Sonderzeichen – für den Versand ist die Punycode-Schreibweise (xn--…) nötig.',
    );
  });
  it('gives no domain note for ASCII domains, also not for a Punycode domain', () => {
    expect(emailPruefen('anna@buecher.de').meldung).toBeUndefined();
    expect(emailPruefen('anna@xn--bcher-kva.de').meldung).toBeUndefined();
  });
  it('keeps both notes when the local part and the domain carry special characters', () => {
    const e = emailPruefen('marion.äpfelbaum@bücher.de');
    expect(e.ok).toBe(true);
    expect(e.meldung).toMatch(/Umlaute/);
    expect(e.meldung).toMatch(/Punycode/);
  });
});

describe('telefonPruefen', () => {
  it('accepts German and international notations', () => {
    for (const s of ['0721 123456', '+49 721 123456', '(0721) 12 34-56', '0049/721/123456'])
      expect(telefonPruefen(s), s).toMatchObject({ ok: true });
  });
  it('accepts a number without area code with a note', () => {
    const e = telefonPruefen('123456');
    expect(e.ok).toBe(true);
    expect(e.meldung).toMatch(/Vorwahl/);
  });
  it('rejects letters, too few or too many digits and a misplaced plus', () => {
    for (const s of ['0721 abc', '0721', '+49 7211234567890123', '07+21 123456', ''])
      expect(telefonPruefen(s).ok, s).toBe(false);
  });
});

describe('datumPruefen / geburtsdatumPruefen', () => {
  const tag = '2026-11-19';
  it('reads ISO and German days', () => {
    expect(datumPruefen('2020-02-29', { tag })).toMatchObject({
      ok: true,
      normalisiert: '2020-02-29',
    });
    expect(datumPruefen('3.7.1999', { tag }).normalisiert).toBe('1999-07-03');
  });
  it('rejects days that do not exist and days before 1900', () => {
    expect(datumPruefen('2021-02-29', { tag }).ok).toBe(false);
    expect(datumPruefen('31.04.2020', { tag }).ok).toBe(false);
    expect(datumPruefen('1899-12-31', { tag }).meldung).toMatch(/vor dem 01.01.1900/);
    expect(datumPruefen('', { tag }).ok).toBe(false);
  });
  it('handles the future as configured', () => {
    expect(datumPruefen('2027-01-01', { tag })).toMatchObject({ ok: true });
    expect(datumPruefen('2027-01-01', { tag, zukunft: 'hinweis' }).meldung).toMatch(/Zukunft/);
    expect(datumPruefen('2027-01-01', { tag, zukunft: 'fehler' }).ok).toBe(false);
    expect(datumPruefen('2026-11-19', { tag, zukunft: 'fehler' }).ok).toBe(true);
  });
  it('checks a date of birth: not in the future, not over 110 years, noted', () => {
    expect(geburtsdatumPruefen('1980-04-04', tag).ok).toBe(true);
    expect(geburtsdatumPruefen('2026-11-20', tag).ok).toBe(false);
    const alt = geburtsdatumPruefen('1900-01-01', tag);
    expect(alt).toMatchObject({ ok: false, art: 'hinweis', normalisiert: '1900-01-01' });
    expect(geburtsdatumPruefen('1850-01-01', tag).art).toBe('fehler');
  });
  it('counts a 29 February birthday on 28 February in a non-leap year for the age note', () => {
    // born 1912-02-29: age 111 on 2023-02-28 (note), still 110 on 2023-02-27 (no note)
    expect(geburtsdatumPruefen('1912-02-29', '2023-02-28')).toMatchObject({
      ok: false,
      art: 'hinweis',
    });
    expect(geburtsdatumPruefen('1912-02-29', '2023-02-27')).toMatchObject({ ok: true });
  });
});

describe('steuerIdPruefen / svNummerPruefen', () => {
  it('accepts valid tax ids and rejects pattern, leading zero and check digit', () => {
    for (const id of ['86095742719', '65929970489', '11213456783'])
      expect(steuerIdPruefen(id).ok, id).toBe(true);
    expect(steuerIdPruefen('86095742718').meldung).toMatch(/Prüfziffer/);
    expect(steuerIdPruefen('12345678903').ok).toBe(false);
    expect(steuerIdPruefen('06095742719').ok).toBe(false);
    expect(steuerIdPruefen('8609574271').ok).toBe(false);
  });
  it('accepts valid insurance numbers and rejects a wrong check digit or letter', () => {
    expect(svNummerPruefen('65 170839 j 003').normalisiert).toBe('65170839J003');
    expect(svNummerPruefen('15070649C103').ok).toBe(true);
    expect(svNummerPruefen('65170839J004').ok).toBe(false);
    expect(svNummerPruefen('65170839K003').ok).toBe(false);
    expect(svNummerPruefen('6517083').ok).toBe(false);
  });
});

describe('zahlPruefen', () => {
  it('checks integer, range and a high-value note', () => {
    expect(zahlPruefen('1500', { ganz: true }).ok).toBe(true);
    expect(zahlPruefen('12,5', { ganz: true }).ok).toBe(false);
    expect(zahlPruefen('-1', { min: 0 }).ok).toBe(false);
    expect(zahlPruefen('x').ok).toBe(false);
    expect(zahlPruefen(5000, { min: 0, warnAb: 1000 }).meldung).toMatch(/hoch/);
  });
});
