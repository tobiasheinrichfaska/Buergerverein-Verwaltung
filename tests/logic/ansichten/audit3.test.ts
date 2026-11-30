// Fixes from the audit (2026-11-19): fee sum of active memberships only, umlaut search, age limit,
// punycode e-mail, duplicate search with a shared placeholder key.
import { describe, expect, it } from 'vitest';
import { beitragsarten } from '../../../src/logic/ansichten/beitragsarten';
import { dublettenFinden } from '../../../src/logic/ansichten/dubletten';
import { suchen, type Mitgliedszeile } from '../../../src/logic/ansichten/mitgliederliste';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';
import { LEERER_BESTAND, type Bestand, type Eintrag } from '../../../src/logic/modell/typen';
import { emailPruefen, geburtsdatumPruefen } from '../../../src/logic/pruefung/pruefungen';

const wer = { am: '2026-11-19T10:00:00', von: 'anna' };
const e = (wert: Eintrag['wert'], rest: Partial<Eintrag> = {}): Eintrag => ({
  wert,
  erfasstAm: '2026-11-19T10:00:00',
  quelle: 'app',
  ...rest,
});
let nr = 0;
const id = () => `t${++nr}`;
const setze = (b: Bestand, o: string, feld: string, wert: Eintrag['wert']) =>
  aendern(b, id(), o, feld, [e(wert)], wer);

describe('fee sum counts only memberships that are active on the day', () => {
  it('a member who has left, a deleted one and one not yet entered add nothing', () => {
    let b = objektAnlegen(LEERER_BESTAND, 'art', 'beitragsart', { code: 'E' });
    b = setze(b, 'art', 'bezeichnung', 'Einzel');
    b = setze(b, 'art', 'betragJahr', 30);
    const mitglied = (name: string, felder: Record<string, string>) => {
      b = objektAnlegen(b, `m:${name}`, 'mitgliedschaft');
      for (const [k, v] of Object.entries(felder)) b = setze(b, `m:${name}`, k, v);
      b = objektAnlegen(b, `z:${name}`, 'beitragszuordnung', {
        mitgliedschaftId: `m:${name}`,
        beitragsartId: 'art',
      });
      b = setze(b, `z:${name}`, 'seit', '2021-01-01');
    };
    mitglied('aktiv', { eintritt: '2020-01-01' });
    mitglied('weg', { eintritt: '2020-01-01', austritt: '2025-06-30' });
    mitglied('geloescht', { eintritt: '2020-01-01', geloescht: '2024-01-01' });
    mitglied('spaeter', { eintritt: '2027-01-01' });
    const r = beitragsarten(b, '2026-11-19');
    expect(r.gesamtAnzahl).toBe(1);
    expect(r.gesamtJahressummeCent).toBe(3000);
    // on a day before the exit the member counted
    expect(beitragsarten(b, '2025-01-01').gesamtAnzahl).toBe(2);
  });
});

describe('search ignores the spelling of umlauts', () => {
  const zeile = (nachname: string, ort: string): Mitgliedszeile => ({
    personId: nachname,
    mitgliedschaftId: 'm',
    nummer: '1',
    nachname,
    vorname: 'Anna',
    ort,
    art: 'einzel',
    rolle: 'haupt',
    eintritt: '',
    austritt: '',
    geloescht: '',
    aktiv: true,
  });
  const zeilen = [zeile('Müller', 'Straßberg'), zeile('Mueller', 'Köln'), zeile('Meier', 'Bonn')];
  it('both spellings find both forms', () => {
    expect(suchen(zeilen, 'Mueller').map((z) => z.nachname)).toEqual(['Müller', 'Mueller']);
    expect(suchen(zeilen, 'Müller').map((z) => z.nachname)).toEqual(['Müller', 'Mueller']);
    expect(suchen(zeilen, 'Muller').map((z) => z.nachname)).toContain('Müller');
    expect(suchen(zeilen, 'strassberg')).toHaveLength(1);
    expect(suchen(zeilen, 'Koeln')).toHaveLength(1);
    expect(suchen(zeilen, 'müller anna')).toHaveLength(2);
    expect(suchen(zeilen, 'xyz')).toHaveLength(0);
  });
});

describe('checks', () => {
  it('the age limit counts full years', () => {
    // 2026-11-19: born 1915-12-01 is 110 (turns 111 on 2026-12-01), born 1915-11-19 is 111
    expect(geburtsdatumPruefen('1915-12-01', '2026-11-19').ok).toBe(true);
    expect(geburtsdatumPruefen('1915-11-19', '2026-11-19').ok).toBe(false);
    expect(geburtsdatumPruefen('1916-01-01', '2026-11-19').ok).toBe(true);
  });
  it('an e-mail with a punycode top-level domain is fine', () => {
    expect(emailPruefen('a@b.xn--p1ai').ok).toBe(true);
    expect(emailPruefen('a@b.de').ok).toBe(true);
    expect(emailPruefen('a@b.x').ok).toBe(false);
  });
});

describe('duplicate search with a shared placeholder', () => {
  it('many persons with the same birthday do not make the search quadratic', () => {
    let b = LEERER_BESTAND;
    for (let i = 0; i < 400; i++) {
      const p = `person:${i}`;
      b = objektAnlegen(b, p, 'person');
      b = setze(b, p, 'nachname', `Name${i * 7919}x`);
      b = setze(b, p, 'vorname', `V${i * 104729}`);
      b = setze(b, p, 'geburtsdatum', '1901-01-01');
    }
    const start = Date.now();
    expect(dublettenFinden(b, '2026-11-19')).toHaveLength(0);
    expect(Date.now() - start).toBeLessThan(1500);
  });
  it('a real duplicate is still found among them', () => {
    let b = LEERER_BESTAND;
    for (let i = 0; i < 200; i++) {
      const p = `person:${i}`;
      b = objektAnlegen(b, p, 'person');
      b = setze(b, p, 'nachname', `Name${i * 7919}x`);
      b = setze(b, p, 'vorname', `V${i * 104729}`);
      b = setze(b, p, 'geburtsdatum', '1901-01-01');
    }
    b = objektAnlegen(b, 'person:dup', 'person');
    b = setze(b, 'person:dup', 'nachname', 'Name7919x');
    b = setze(b, 'person:dup', 'vorname', `V${104729}`);
    b = setze(b, 'person:dup', 'geburtsdatum', '1901-01-01');
    const funde = dublettenFinden(b, '2026-11-19');
    expect(funde).toHaveLength(1);
  });
});
