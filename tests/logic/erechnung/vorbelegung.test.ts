import { describe, expect, it } from 'vitest';
import { LEERER_BESTAND, type Bestand, type Objekt } from '../../../src/logic/modell/typen';
import { mandatBeenden } from '../../../src/logic/modell/mandat';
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

describe('the mandate reference of the buyer', () => {
  const personId = personenZurAuswahl(bestand, tag).find(
    (p) => (kaeufervorschlag(bestand, p.personId, tag)?.mandatsreferenz ?? '') !== '',
  )?.personId;
  if (!personId) throw new Error('no person with a mandate');
  const referenz = kaeufervorschlag(bestand, personId, tag)?.mandatsreferenz ?? '';
  const mandat = [...bestand.objekte.values()].find(
    (o) => o.art === 'mandat' && o.felder.referenz?.at(-1)?.wert === referenz,
  ) as Objekt;
  const eintrag = (wert: string) => [
    { wert, erfasstAm: '2026-11-01T00:00:00', quelle: 'app' as const },
  ];
  const mit = (b: Bestand, id: string, felder: Record<string, string>): Bestand => {
    const o = b.objekte.get(id) ?? { ...mandat, id };
    const neu = Object.fromEntries(Object.entries(felder).map(([f, w]) => [f, eintrag(w)]));
    return {
      ...b,
      objekte: new Map(b.objekte).set(id, { ...o, felder: { ...o.felder, ...neu } }),
    };
  };
  const vorschlag = (b: Bestand) => kaeufervorschlag(b, personId, tag);

  it('leaves out a mandate that may not be used any more, the IBAN stays', () => {
    let n = 0;
    const wer = { am: '2026-11-19T10:00:00', von: 'anna' };
    const faelle = [
      mandatBeenden(bestand, () => `v${++n}`, mandat.id, '2026-11-01', wer).bestand,
      mit(bestand, mandat.id, { ruecklastschriftAm: '2026-11-10' }),
      mit(bestand, mandat.id, { datum: '2020-01-01', letzteLastschrift: '' }),
    ];
    for (const b of faelle) {
      expect(vorschlag(b)?.mandatsreferenz).toBe('');
      expect(vorschlag(b)?.iban).toBe(vorschlag(bestand)?.iban);
    }
  });

  it('takes the youngest usable mandate of the account', () => {
    const b = mit(bestand, 'mandat:juenger', { referenz: 'MV-NEU', datum: '2026-11-01' });
    expect(vorschlag(b)?.mandatsreferenz).toBe('MV-NEU');
    const beendet = mit(b, 'mandat:juenger', { beendetAm: '2026-11-02' });
    expect(vorschlag(beendet)?.mandatsreferenz).toBe(referenz);
  });
});
