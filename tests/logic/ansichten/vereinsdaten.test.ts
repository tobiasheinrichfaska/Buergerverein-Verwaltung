import { describe, expect, it } from 'vitest';
import {
  VEREINSFELDER,
  vereinSicherstellen,
  vereinsfelderZeigen,
} from '../../../src/logic/ansichten/vereinsdaten';
import { vereinObjekt } from '../../../src/logic/modell/verein';
import { aendern } from '../../../src/logic/modell/bestand';
import { neuerWertAb } from '../../../src/logic/modell/bearbeiten';
import { wertAm } from '../../../src/logic/modell/eintraege';
import { LEERER_BESTAND } from '../../../src/logic/modell/typen';
import { beispielAbbildung } from '../speicher/beispielstand';

const { bestand } = beispielAbbildung();
const wer = { am: '2026-11-20T10:00:00', von: 'anna', geraet: 'pc' };

describe('club data', () => {
  it('the imported club object is found; missing fields are listed empty', () => {
    const v = vereinObjekt(bestand);
    expect(v?.art).toBe('verein');
    const felder = vereinsfelderZeigen(v).map((f) => f.feld);
    for (const f of VEREINSFELDER) expect(felder).toContain(f.feld);
    expect(v?.felder.ustId).toBeUndefined();
  });

  it('a new field (VAT number) is entered from a day on and recorded before/after', () => {
    const { bestand: b, id } = vereinSicherstellen(bestand);
    const nachher = neuerWertAb([], 'DE123456789', '2026-11-20', wer);
    const neu = aendern(b, 'v1', id, 'ustId', nachher, wer);
    expect(wertAm(vereinObjekt(neu)?.felder.ustId, '2026-11-20')).toBe('DE123456789');
    expect(wertAm(vereinObjekt(neu)?.felder.ustId, '2026-11-19')).toBeNull();
    expect(neu.protokoll.at(-1)?.vorher).toEqual([]);
  });

  it('an existing field gets a new value; the old one ends the day before', () => {
    const v = vereinObjekt(bestand);
    expect(v?.felder.name?.length).toBeGreaterThan(0);
    const nachher = neuerWertAb(v?.felder.name ?? [], 'Neuer Name e. V.', '2026-12-01', wer);
    const neu = aendern(bestand, 'v2', v?.id ?? '', 'name', nachher, wer);
    expect(wertAm(vereinObjekt(neu)?.felder.name, '2026-12-01')).toBe('Neuer Name e. V.');
    expect(wertAm(vereinObjekt(neu)?.felder.name, '2026-11-30')).toBe(
      wertAm(v?.felder.name, '2026-11-30'),
    );
  });

  it('internal fields of the club object are not offered for editing', () => {
    const { bestand: b, id } = vereinSicherstellen(bestand);
    const wert = [{ wert: 'x', erfasstAm: wer.am, quelle: 'app' as const }];
    const mit = aendern(
      aendern(b, 'i1', id, 'vereinskennung', wert, wer),
      'i2',
      id,
      'dokumentarten',
      wert,
      wer,
    );
    const felder = vereinsfelderZeigen(vereinObjekt(mit)).map((f) => f.feld);
    expect(felder).not.toContain('vereinskennung');
    expect(felder).not.toContain('dokumentarten');
    expect(felder).toContain('name');
  });

  it('a stock without a club object gets one, once', () => {
    expect(vereinObjekt(LEERER_BESTAND)).toBeUndefined();
    const a = vereinSicherstellen(LEERER_BESTAND);
    expect(vereinObjekt(a.bestand)?.id).toBe(a.id);
    expect(vereinSicherstellen(a.bestand).bestand).toBe(a.bestand);
  });

  it('a field the object has but the table does not know still shows', () => {
    const { bestand: b, id } = vereinSicherstellen(LEERER_BESTAND);
    const neu = aendern(
      b,
      'v3',
      id,
      'sonstiges',
      [{ wert: 'x', erfasstAm: wer.am, quelle: 'app' }],
      wer,
    );
    expect(vereinsfelderZeigen(vereinObjekt(neu)).map((f) => f.feld)).toContain('sonstiges');
  });
});
