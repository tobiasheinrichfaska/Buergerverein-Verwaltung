// The stored stock: written and read back strictly; the encryption bound to key and slot.
import { describe, expect, it } from 'vitest';
import { oeffnenBytes, verschliessenBytes } from '../../../src/logic/speicher/siegel';
import { StandFehler, standLesen, standText } from '../../../src/logic/speicher/vereinsstand';
import { beispielstand } from './beispielstand';

const stand = beispielstand();

type Roh = Record<string, unknown>;
const kaputt = (aendern: (o: Roh) => void) => () => {
  const o = JSON.parse(standText(stand)) as Roh;
  aendern(o);
  return standLesen(JSON.stringify(o));
};
const erstes = (o: Roh) => (o.objekte as Roh[])[0] as Roh;
const ersterEintrag = (o: Roh) =>
  Object.values(erstes(o).felder as Record<string, Roh[]>)[0]?.[0] as Roh;

describe('stock as text', () => {
  it('round trip keeps every object, the history, the report and the counts', () => {
    const zurueck = standLesen(standText(stand));
    expect(zurueck.datei).toBe(stand.datei);
    expect(zurueck.uebernommenAm).toBe(stand.uebernommenAm);
    expect(zurueck.abbildung.bestand.objekte.size).toBe(stand.abbildung.bestand.objekte.size);
    expect(zurueck.abbildung.bestand.objekte.get('verein')).toEqual(
      stand.abbildung.bestand.objekte.get('verein'),
    );
    expect(zurueck.abbildung.bestand.protokoll).toEqual(stand.abbildung.bestand.protokoll);
    expect(zurueck.abbildung.pruefprotokoll).toEqual(stand.abbildung.pruefprotokoll);
    expect(zurueck.abbildung.vergleich).toEqual(stand.abbildung.vergleich);
    expect(standText(zurueck)).toBe(standText(stand));
  });

  it.each<[string, () => unknown]>([
    ['not JSON', () => standLesen('{')],
    ['another format', kaputt((o) => (o.format = 'bv-stand:2'))],
    ['an unknown head field', kaputt((o) => (o.extra = 1))],
    ['an unknown object kind', kaputt((o) => (erstes(o).art = 'konto'))],
    ['a doubled id', kaputt((o) => (o.objekte as unknown[]).push(erstes(o)))],
    ['an entry with an unknown source', kaputt((o) => (ersterEintrag(o).quelle = 'fremd'))],
    ['a value that is an object', kaputt((o) => (ersterEintrag(o).wert = { a: 1 }))],
    ['a day that is no day', kaputt((o) => (ersterEintrag(o).gueltigAb = '1.1.2020'))],
    [
      'a change with an unknown status',
      kaputt((o) => (((o.protokoll as Roh[])[0] as Roh).status = 'egal')),
    ],
    ['a count that is text', kaputt((o) => ((o.vergleich as Roh).x = '1'))],
  ])('refuses %s', (_name, mach) => {
    expect(mach).toThrow(StandFehler);
  });
});

const schluesselErzeugen = () =>
  crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

describe('encryption', () => {
  it('opens only with the same key and slot, not when changed', async () => {
    const k = await schluesselErzeugen();
    const inhalt = new TextEncoder().encode('Inhalt');
    const s = await verschliessenBytes(k, 'bestand', inhalt);
    expect(await oeffnenBytes(k, 'bestand', s)).toEqual(inhalt);
    expect(await oeffnenBytes(k, 'anderer', s)).toBeUndefined();
    expect(await oeffnenBytes(await schluesselErzeugen(), 'bestand', s)).toBeUndefined();
    const ct = s.ct.slice();
    ct[0] = (ct[0] ?? 0) ^ 1;
    expect(await oeffnenBytes(k, 'bestand', { ...s, ct })).toBeUndefined();
    expect(await oeffnenBytes(k, 'bestand', 'Inhalt')).toBeUndefined();
  });
});
