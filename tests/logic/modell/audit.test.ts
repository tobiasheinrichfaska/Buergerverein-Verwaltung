// Fixes from the audit (2026-11-19): calendar days, finite numbers, unique change ids, scheduled entries,
// strict read of ids and ordering, balance up to the day, participation validity in the list.
import { describe, expect, it } from 'vitest';
import { mitgliedDetail } from '../../../src/logic/ansichten/mitgliedDetail';
import { mitgliederliste } from '../../../src/logic/ansichten/mitgliederliste';
import { neuerWertAb, tagDavor } from '../../../src/logic/modell/bearbeiten';
import { aendern, BestandFehler } from '../../../src/logic/modell/bestand';
import { eintraegePruefen, istTag, wertAm } from '../../../src/logic/modell/eintraege';
import type { Eintrag, Feld } from '../../../src/logic/modell/typen';
import { standLesen, standText } from '../../../src/logic/speicher/vereinsstand';
import { beispielAbbildung } from '../speicher/beispielstand';

const abbildung = beispielAbbildung();
const bestand = abbildung.bestand;
const e = (wert: Eintrag['wert'], rest: Partial<Eintrag> = {}): Eintrag => ({
  wert,
  erfasstAm: 'x',
  quelle: 'app',
  ...rest,
});
const wer = { am: '2026-11-19T10:00:00', von: 'anna' };

describe('days and numbers', () => {
  it('only real calendar days', () => {
    expect(istTag('2024-02-29')).toBe(true);
    expect(istTag('2026-02-29')).toBe(false);
    expect(istTag('2026-02-31')).toBe(false);
    expect(istTag('2026-13-01')).toBe(false);
    expect(() => tagDavor('2026-02-31')).toThrow();
    expect(() => eintraegePruefen([e('x', { gueltigAb: '2026-02-31' })])).toThrow();
  });
  it('refuses NaN and Infinity', () => {
    expect(() => eintraegePruefen([e(NaN)])).toThrow();
    expect(() => eintraegePruefen([e(Infinity)])).toThrow();
    expect(() => eintraegePruefen([e(0)])).not.toThrow();
  });
});

describe('scheduled later entry', () => {
  it('a new value ends before an entry that starts later; values stay the same', () => {
    const f: Feld = [e('Alt', { gueltigAb: '2027-01-01' })];
    const neu = neuerWertAb(f, 'Neu', '2026-06-01', wer);
    expect(neu[1]?.gueltigBis).toBe('2026-12-31');
    expect(wertAm(neu, '2026-07-01')).toBe('Neu');
    expect(wertAm(neu, '2027-03-01')).toBe('Alt');
  });
});

describe('change ids', () => {
  it('are unique in the log', () => {
    const id = [...bestand.objekte.keys()].find((k) => k.startsWith('person:')) ?? '';
    const einmal = aendern(bestand, 'c1', id, 'notiz', [e('a')], wer);
    expect(() => aendern(einmal, 'c1', id, 'notiz', [e('b')], wer)).toThrow(BestandFehler);
  });
  it('a stored log with a doubled id or an inverted validity is refused', () => {
    const id = [...bestand.objekte.keys()].find((k) => k.startsWith('person:')) ?? '';
    const stand = {
      datei: 'x',
      sicherungAm: 'a',
      uebernommenAm: 'b',
      abbildung: { ...abbildung, bestand: aendern(bestand, 'c1', id, 'notiz', [e('a')], wer) },
    };
    const roh = JSON.parse(standText(stand)) as { protokoll: { id: string }[] };
    expect(() => standLesen(JSON.stringify(roh))).not.toThrow();
    roh.protokoll.push({ ...(roh.protokoll.at(-1) as { id: string }) });
    expect(() => standLesen(JSON.stringify(roh))).toThrow();
    const roh2 = JSON.parse(standText(stand)) as {
      objekte: { felder: Record<string, Record<string, unknown>[]> }[];
    };
    const feld = Object.values(roh2.objekte[0]?.felder ?? {})[0];
    if (!feld?.[0]) throw new Error('no entry');
    feld[0].gueltigAb = '2026-05-01';
    feld[0].gueltigBis = '2026-04-01';
    expect(() => standLesen(JSON.stringify(roh2))).toThrow();
  });
});

describe('views on a day', () => {
  const tag = '2026-11-19';
  it('a booking dated after the day is not in the balance', () => {
    const ziel = [...bestand.objekte.values()].find((o) => o.art === 'kontobuchung');
    if (!ziel) throw new Error('no booking');
    const objekte = new Map(bestand.objekte);
    objekte.set('buchung:test:spaeter', {
      ...ziel,
      id: 'buchung:test:spaeter',
      felder: {
        ...ziel.felder,
        art: [e('soll')],
        betragCent: [e(9900)],
        datum: [e('2027-02-01')],
      },
    });
    const finde = (b: typeof bestand) =>
      mitgliedDetail(b, ziel.bezug.personId ?? '', tag)?.mitgliedschaften.find(
        (m) => m.objekt.id === ziel.bezug.mitgliedschaftId,
      )?.saldoCent;
    expect(finde({ ...bestand, objekte })).toBe(finde(bestand));
  });
  it('the list marks a participation whose role ended as not active', () => {
    const partner = mitgliederliste(bestand, tag).find((z) => z.rolle === 'partner');
    const t = [...bestand.objekte.values()].find(
      (o) => o.art === 'teilnahme' && o.bezug.personId === partner?.personId,
    );
    if (!t || !partner) throw new Error('no partner');
    const objekte = new Map(bestand.objekte);
    objekte.set(t.id, {
      ...t,
      felder: { rolle: (t.felder.rolle ?? []).map((x) => ({ ...x, gueltigBis: '2020-01-01' })) },
    });
    const zeile = mitgliederliste({ ...bestand, objekte }, tag).find(
      (z) => z.personId === partner.personId,
    );
    expect(zeile?.aktiv).toBe(false);
  });
});

describe('dependants of a family (import)', () => {
  const teilnahmen = [...bestand.objekte.values()].filter(
    (o) => o.art === 'teilnahme' && o.felder.rolle?.[0]?.wert === 'partner',
  );
  it('their own entry and exit are the validity of the participation', () => {
    const mitAustritt = teilnahmen.filter((t) => t.felder.austritt);
    expect(mitAustritt.length).toBeGreaterThan(0);
    for (const t of mitAustritt) {
      expect(t.felder.rolle?.[0]?.gueltigBis).toBe(t.felder.austritt?.[0]?.wert);
    }
    const mitEintritt = teilnahmen.filter((t) => t.felder.eintritt);
    for (const t of mitEintritt) {
      expect(t.felder.rolle?.[0]?.gueltigAb).toBe(t.felder.eintritt?.[0]?.wert);
    }
  });
  it('their own SEPA mandate rests on the person, not on the family', () => {
    const mandate = [...bestand.objekte.values()].filter(
      (o) => o.art === 'mandat' && o.bezug.personId !== undefined,
    );
    expect(mandate.length).toBeGreaterThan(0);
    for (const m of mandate) {
      expect(m.bezug.mitgliedschaftId).toBeUndefined();
      expect(bestand.objekte.get(m.bezug.bankverbindungId ?? '')?.art).toBe('bankverbindung');
    }
    expect(
      abbildung.pruefprotokoll.some((p) => p.text.includes('gilt erst, wenn die Person')),
    ).toBe(true);
  });
  it('the change log of a dependant does not write into the head’s membership', () => {
    const hinweise = abbildung.pruefprotokoll.filter(
      (p) => p.art === 'hinweis' && p.text.startsWith('Protokoll und Stand weichen ab: austritt'),
    );
    expect(hinweise).toHaveLength(0);
  });
});
