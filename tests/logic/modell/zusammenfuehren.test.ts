import { describe, expect, it } from 'vitest';
import { dublettenFinden } from '../../../src/logic/ansichten/dubletten';
import { mitgliederliste } from '../../../src/logic/ansichten/mitgliederliste';
import { aendern, BestandFehler, objektAnlegen, type Wer } from '../../../src/logic/modell/bestand';
import { wertAm } from '../../../src/logic/modell/eintraege';
import {
  FELD_ZUSAMMENGEFUEHRT,
  personenZusammenfuehren,
} from '../../../src/logic/modell/zusammenfuehren';
import type { Bestand, Objektart, Wert } from '../../../src/logic/modell/typen';
import { beispielAbbildung } from '../speicher/beispielstand';

const wer: Wer = { am: '2026-11-19T10:00:00', von: 'anna', geraet: 'pc' };
const TAG = '2026-11-19';
let t = 0;
const zaehler = () => {
  let n = 0;
  return () => `z${++n}`;
};
function mit(
  b: Bestand,
  id: string,
  art: Objektart,
  bezug: Record<string, string>,
  felder: Record<string, Wert>,
): Bestand {
  let r = objektAnlegen(b, id, art, bezug);
  for (const [f, w] of Object.entries(felder)) {
    r = aendern(
      r,
      `t${++t}`,
      id,
      f,
      [{ wert: w, gueltigAb: '2000-01-01', erfasstAm: '2020-01-01T00:00:00', quelle: 'spg-stand' }],
      wer,
    );
  }
  return r;
}

function aufbau(): Bestand {
  t = 0;
  let b: Bestand = { objekte: new Map(), protokoll: [] };
  b = mit(
    b,
    'links',
    'person',
    {},
    { nachname: 'Huber', vorname: 'Franz', geburtsdatum: '1960-01-01', titel: 'Dr.' },
  );
  b = mit(
    b,
    'rechts',
    'person',
    {},
    { nachname: 'Huber', vorname: 'Franz', geburtsdatum: '1960-01-02', notiz: 'ruft ungern an' },
  );
  b = mit(b, 'a1', 'anschrift', { personId: 'rechts', art: 'haupt' }, { ort: 'Dorf' });
  b = mit(b, 'k1', 'kontakt', { personId: 'rechts', art: 'email' }, { wert: 'f@x.de' });
  b = mit(b, 'b1', 'bankverbindung', { personId: 'rechts' }, { iban: 'DE02120300000000202051' });
  b = mit(b, 'e1', 'ehrung', { personId: 'rechts' }, { ehrungsart: 'Nadel' });
  b = mit(b, 'd1', 'dokument', { personId: 'rechts', datei: 'x.pdf' }, { typ: 'sonstiges' });
  b = mit(
    b,
    'mand',
    'mandat',
    { bankverbindungId: 'b1', mitgliedschaftId: 'm1' },
    { referenz: 'R1' },
  );
  b = mit(b, 'm1', 'mitgliedschaft', {}, { art: 'einzel', zahlerPersonId: 'rechts' });
  b = mit(b, 't1', 'teilnahme', { mitgliedschaftId: 'm1', personId: 'rechts' }, { rolle: 'haupt' });
  return b;
}

describe('personenZusammenfuehren (built stock)', () => {
  const r = personenZusammenfuehren(aufbau(), zaehler(), 'links', 'rechts', wer);
  const b = r.bestand;

  it('copies address, contact, bank account, honour, document and participation to the kept person', () => {
    const neu = (art: Objektart) =>
      [...b.objekte.values()].filter((o) => o.art === art && o.bezug.personId === 'links');
    for (const art of [
      'anschrift',
      'kontakt',
      'bankverbindung',
      'ehrung',
      'dokument',
      'teilnahme',
    ] as const) {
      expect(neu(art), art).toHaveLength(1);
    }
    const bank = neu('bankverbindung')[0];
    expect(bank?.felder.iban).toEqual(b.objekte.get('b1')?.felder.iban); // entries unchanged
    expect(bank?.bezug.kopiertVon).toBe('b1');
    expect(r.kopien).toHaveLength(6);
    // the sources stay
    expect(b.objekte.get('b1')?.bezug.personId).toBe('rechts');
    expect(b.objekte.get('a1')?.felder.ort).toEqual(aufbau().objekte.get('a1')?.felder.ort);
  });

  it('marks the dropped person and ends its participation, the copy stays open', () => {
    const p = b.objekte.get('rechts');
    expect(wertAm(p?.felder[FELD_ZUSAMMENGEFUEHRT], TAG)).toBe('links');
    expect(wertAm(p?.felder[FELD_ZUSAMMENGEFUEHRT], '2026-11-18')).toBeNull();
    expect(wertAm(b.objekte.get('t1')?.felder.rolle, TAG)).toBeNull();
    expect(wertAm(b.objekte.get('t1')?.felder.rolle, '2026-11-18')).toBe('haupt');
    const kopie = [...b.objekte.values()].find(
      (o) => o.art === 'teilnahme' && o.bezug.personId === 'links',
    );
    expect(wertAm(kopie?.felder.rolle, TAG)).toBe('haupt');
  });

  it('keeps the values of the kept person and reports the differing ones', () => {
    expect(wertAm(b.objekte.get('links')?.felder.geburtsdatum, TAG)).toBe('1960-01-01');
    expect(r.konflikte).toEqual([
      { feld: 'geburtsdatum', behalten: '1960-01-01', entfallend: '1960-01-02' },
      { feld: 'notiz', behalten: null, entfallend: 'ruft ungern an' },
    ]);
  });

  it('reports what it did not touch (mandate, payer)', () => {
    expect(r.hinweise.some((h) => h.includes('Mandat'))).toBe(true);
    expect(r.hinweise.some((h) => h.includes('Zahler'))).toBe(true);
    expect([...b.objekte.values()].filter((o) => o.art === 'mandat')).toHaveLength(1);
  });

  it('logs everything with before and after and deletes nothing', () => {
    const neuImLog = b.protokoll.slice(aufbau().protokoll.length);
    expect(neuImLog.every((a) => a.status === 'angewendet' && a.erfasstVon === 'anna')).toBe(true);
    // one change per copied field (a1 1, k1 1, b1 1, e1 1, d1 1, teilnahme 1) + end of participation + marker
    expect(neuImLog).toHaveLength(8);
    const ende = neuImLog.find((a) => a.objektId === 't1');
    expect(ende?.vorher[0]?.gueltigBis).toBeUndefined();
    expect(ende?.nachher[0]?.gueltigBis).toBe('2026-11-18');
    const marke = neuImLog.find((a) => a.feld === FELD_ZUSAMMENGEFUEHRT);
    expect(marke?.vorher).toEqual([]);
    expect(marke?.nachher[0]?.wert).toBe('links');
    // every old object and every old log line is still there
    for (const id of aufbau().objekte.keys()) expect(b.objekte.has(id)).toBe(true);
    expect(b.protokoll.slice(0, aufbau().protokoll.length)).toEqual(aufbau().protokoll);
    // the input stock is not modified
    expect(aufbau().objekte.get('rechts')?.felder[FELD_ZUSAMMENGEFUEHRT]).toBeUndefined();
  });

  it('is no longer a duplicate afterwards and cannot be merged twice', () => {
    expect(dublettenFinden(b, TAG)).toEqual([]);
    expect(() => personenZusammenfuehren(b, zaehler(), 'links', 'rechts', wer)).toThrow(
      BestandFehler,
    );
    expect(() => personenZusammenfuehren(b, zaehler(), 'rechts', 'links', wer)).toThrow(
      BestandFehler,
    );
  });

  it('refuses itself, unknown ids and non-persons', () => {
    const a = aufbau();
    expect(() => personenZusammenfuehren(a, zaehler(), 'links', 'links', wer)).toThrow(
      BestandFehler,
    );
    expect(() => personenZusammenfuehren(a, zaehler(), 'links', 'nix', wer)).toThrow(BestandFehler);
    expect(() => personenZusammenfuehren(a, zaehler(), 'links', 'm1', wer)).toThrow(BestandFehler);
  });

  it('does not copy a participation twice when the kept person is already in that membership', () => {
    let a = aufbau();
    a = mit(
      a,
      't2',
      'teilnahme',
      { mitgliedschaftId: 'm1', personId: 'links' },
      { rolle: 'partner' },
    );
    const x = personenZusammenfuehren(a, zaehler(), 'links', 'rechts', wer);
    expect(
      [...x.bestand.objekte.values()].filter(
        (o) => o.art === 'teilnahme' && o.bezug.personId === 'links',
      ),
    ).toHaveLength(1);
  });
});

describe('merged persons in the member list (example backup A)', () => {
  const { bestand } = beispielAbbildung();

  it('the dropped person disappears from the list, the kept one takes its participation', () => {
    const f = dublettenFinden(bestand, TAG)[0];
    if (!f) throw new Error('no duplicate in example A');
    const vorher = mitgliederliste(bestand, TAG);
    const zeile = (l: typeof vorher, id: string) => l.filter((z) => z.personId === id);
    expect(zeile(vorher, f.b).length).toBeGreaterThan(0);
    const r = personenZusammenfuehren(bestand, zaehler(), f.a, f.b, wer);
    const nachher = mitgliederliste(r.bestand, TAG);
    expect(zeile(nachher, f.b)).toEqual([]);
    expect(zeile(nachher, f.a).length).toBe(zeile(vorher, f.a).length + zeile(vorher, f.b).length);
    // the day before the merge the old state still shows
    expect(zeile(mitgliederliste(r.bestand, '2026-11-18'), f.b).length).toBeGreaterThan(0);
    expect(r.bestand.protokoll.length).toBeGreaterThan(bestand.protokoll.length);
  }, 60000);
});
