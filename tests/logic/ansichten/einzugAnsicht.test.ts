import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ausschlussGruppen,
  befundeAufbereiten,
  einzugDateiname,
  euroText,
  fehlendeVereinsdaten,
  hatFehler,
  ibanMaskieren,
  NACH_DEM_LADEN,
  vorlaufLesen,
  zeilenAufbereiten,
} from '../../../src/logic/ansichten/einzugAnsicht';
import type { Ausschluss, EinzugZeile } from '../../../src/logic/lastschrift/einzug';
import type { Bestand, Feld } from '../../../src/logic/modell/typen';

const feld = (wert: string): Feld => [{ wert, erfasstAm: '2026-11-01T09:00:00', quelle: 'app' }];
const zeile = (nr: string, cent: number, iban = 'DE02120300000000202051'): EinzugZeile => ({
  mitgliedschaftId: `m${nr}`,
  mandatId: `x${nr}`,
  mitgliedsnummer: nr,
  sequenztyp: 'RCUR',
  posten: {
    betragCent: cent,
    mandatsreferenz: `REF${nr}`,
    mandatsdatum: '2024-01-01',
    schuldnerName: `Name ${nr}`,
    schuldnerIban: iban,
    verwendungszweck: 'x',
  },
});
const aus = (grund: Ausschluss['grund'], nr: string): Ausschluss => ({
  grund,
  text: 't',
  mitgliedsnummer: nr,
});

describe('einzugAnsicht', () => {
  it('masks an IBAN to first and last four characters', () => {
    expect(ibanMaskieren('DE02 1203 0000 0000 2020 51')).toBe('DE02 **** **** 2051');
    expect(ibanMaskieren('')).toBe('');
    expect(ibanMaskieren('DE12')).toBe('****');
  });

  it('formats cent as euro with a comma', () => {
    expect(euroText(5)).toBe('0,05 €');
    expect(euroText(123450)).toBe('1234,50 €');
    expect(euroText(-250)).toBe('-2,50 €');
  });

  it('builds rows sorted by number with count and sum, IBAN masked', () => {
    const a = zeilenAufbereiten([zeile('10', 1500), zeile('2', 2550)]);
    expect(a.zeilen.map((z) => z.mitgliedsnummer)).toEqual(['2', '10']);
    expect(a.anzahl).toBe(2);
    expect(a.summeCent).toBe(4050);
    expect(a.summe).toBe('40,50 €');
    expect(a.zeilen[0]?.iban).toBe('DE02 **** **** 2051');
    expect(a.zeilen[0]?.iban).not.toContain('1203');
  });

  it('groups excluded items by reason, warnings first, nothing lost', () => {
    const g = ausschlussGruppen([
      aus('NICHT_AKTIV', '3'),
      aus('ZAHLART_FEHLT', '8'),
      aus('ZAHLART_KEINE_LASTSCHRIFT', '9'),
      aus('MANDAT_VERFALLEN', '1'),
      aus('RUHEND_ANGEHOERIGER', '5'),
      aus('KEIN_OFFENER_BETRAG', '4'),
      aus('KEIN_OFFENER_BETRAG', '2'),
    ]);
    expect(g.map((x) => x.grund)).toEqual([
      'ZAHLART_FEHLT',
      'ZAHLART_KEINE_LASTSCHRIFT',
      'MANDAT_VERFALLEN',
      'KEIN_OFFENER_BETRAG',
      'NICHT_AKTIV',
      'RUHEND_ANGEHOERIGER',
    ]);
    expect(g[0]?.stufe).toBe('fehler');
    expect(g[1]?.stufe).toBe('warnung');
    expect(g[3]?.stufe).toBe('hinweis');
    expect(g[3]?.eintraege.map((e) => e.mitgliedsnummer)).toEqual(['2', '4']);
    expect(g.reduce((s, x) => s + x.eintraege.length, 0)).toBe(7);
  });

  it('puts errors before hints and explains known codes', () => {
    const b = befundeAufbereiten([
      { ebene: 'hinweis', code: 'FRST_MANDAT_ALT', text: 'a', ort: 'o' },
      { ebene: 'fehler', code: 'GLAEUBIGER_ID', text: 'b', ort: 'glaeubiger' },
    ]);
    expect(b[0]?.ebene).toBe('fehler');
    expect(b[0]?.erklaerung).toContain('Vereinsdaten');
    expect(hatFehler([{ ebene: 'fehler', code: 'X', text: '', ort: '' }])).toBe(true);
    expect(hatFehler([{ ebene: 'hinweis', code: 'X', text: '', ort: '' }])).toBe(false);
  });

  it('names missing club data', () => {
    const leer: Bestand = { objekte: new Map(), protokoll: [] };
    expect(fehlendeVereinsdaten(leer, '2026-11-19')).toEqual([
      'Name des Vereins',
      'Gläubiger-ID',
      'IBAN',
    ]);
    const verein = {
      id: 'verein',
      art: 'verein',
      bezug: {},
      felder: { name: feld('V'), glaeubigerId: feld('DE98ZZZ09999999999'), iban: feld('  ') },
    };
    const b = { objekte: new Map([['verein', verein]]), protokoll: [] } as unknown as Bestand;
    expect(fehlendeVereinsdaten(b, '2026-11-19')).toEqual(['IBAN']);
  });

  it('file name and lead time input', () => {
    expect(einzugDateiname('2026-11-20')).toBe('einzug-2026-11-20.xml');
    expect(vorlaufLesen(' 1 ')).toBe(1);
    expect(vorlaufLesen('0')).toBe(0);
    expect(vorlaufLesen('11')).toBeUndefined();
    expect(vorlaufLesen('-1')).toBeUndefined();
    expect(vorlaufLesen('')).toBeUndefined();
  });

  it('after loading the file sends to the bank statement, never to booking by hand (R3-4)', () => {
    expect(NACH_DEM_LADEN).toContain('Als eingezogen vermerken');
    expect(NACH_DEM_LADEN).toContain('aus dem Kontoauszug');
    expect(NACH_DEM_LADEN).toContain('nicht vorab von Hand buchen');
    // the page shows this text and no own wording that invites booking by hand
    const seite = readFileSync('src/ui/seiten/Einzug.tsx', 'utf-8').replace(/\s+/g, ' ');
    expect(seite).toContain('NACH_DEM_LADEN');
    expect(seite).not.toMatch(/Zahlungen unter „Rückstände“ erfassen/);
  });
});
