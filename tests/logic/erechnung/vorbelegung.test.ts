import { describe, expect, it } from 'vitest';
import { LEERER_BESTAND } from '../../../src/logic/modell/typen';
import {
  kaeufervorschlag,
  personenZurAuswahl,
  vereinsdaten,
} from '../../../src/logic/erechnung/vorbelegung';
import { beispielAbbildung } from '../speicher/beispielstand';

const { bestand } = beispielAbbildung();
const tag = '2026-11-19';

describe('pre-filling from the stock', () => {
  it('reads the club data of the example club', () => {
    const v = vereinsdaten(bestand, tag);
    expect(v).toBeDefined();
    expect(v?.name).not.toBe('');
    expect(typeof v?.iban).toBe('string');
    expect(typeof v?.glaeubigerId).toBe('string');
  });

  it('has no club data in an empty stock', () => {
    expect(vereinsdaten(LEERER_BESTAND, tag)).toBeUndefined();
    expect(personenZurAuswahl(LEERER_BESTAND, tag)).toEqual([]);
  });

  it('lists each person once, active ones first', () => {
    const liste = personenZurAuswahl(bestand, tag);
    expect(liste.length).toBeGreaterThan(0);
    expect(new Set(liste.map((p) => p.personId)).size).toBe(liste.length);
    const erstesInaktiv = liste.findIndex((p) => p.anzeige.endsWith('nicht aktiv'));
    if (erstesInaktiv >= 0)
      expect(liste.slice(erstesInaktiv).every((p) => p.anzeige.endsWith('nicht aktiv'))).toBe(true);
  });

  it('builds a buyer suggestion with name and address for a person that has them', () => {
    const personen = personenZurAuswahl(bestand, tag);
    const vorschlaege = personen.map((p) => kaeufervorschlag(bestand, p.personId, tag));
    const mitAnschrift = vorschlaege.find((k) => k && k.name !== '' && k.ort !== '');
    expect(mitAnschrift).toBeDefined();
    expect(mitAnschrift?.land).toMatch(/^[A-Z]{2}$/);
    // some person of the example club has a stored bank account, none has spaces in the IBAN
    const mitIban = vorschlaege.filter((k) => k && k.iban !== '');
    expect(mitIban.length).toBeGreaterThan(0);
    // a stored SEPA mandate gives the reference
    expect(vorschlaege.some((k) => k && k.mandatsreferenz !== '')).toBe(true);
    for (const k of mitIban) expect(k?.iban).not.toMatch(/\s/);
  });

  it('knows no suggestion for an unknown id or an object that is no person', () => {
    expect(kaeufervorschlag(bestand, 'gibt-es-nicht', tag)).toBeUndefined();
    const verein = [...bestand.objekte.values()].find((o) => o.art === 'verein');
    expect(kaeufervorschlag(bestand, verein?.id ?? '', tag)).toBeUndefined();
  });
});
