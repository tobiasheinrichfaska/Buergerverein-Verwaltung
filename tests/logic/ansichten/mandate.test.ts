import { describe, expect, it } from 'vitest';
import {
  mandateFiltern,
  mandateListe,
  mandateWarnungen,
  mandateZaehler,
} from '../../../src/logic/ansichten/mandate';
import { einzugAusBestand } from '../../../src/logic/lastschrift/einzug';
import type { Bestand, Feld, Objekt } from '../../../src/logic/modell/typen';
import { mitEinzug } from '../lastschrift/vermerkHilfe';
import { beispielAbbildung } from '../speicher/beispielstand';

const { bestand } = beispielAbbildung();
const tag = '2026-11-19';
const eintrag = (wert: string | null): Feld => [
  { wert, erfasstAm: '2026-11-01T09:30:00', quelle: 'app' },
];
const mit = (b: Bestand, id: string, felder: Record<string, Feld>): Bestand => {
  const o = b.objekte.get(id) as Objekt;
  return {
    ...b,
    objekte: new Map(b.objekte).set(id, { ...o, felder: { ...o.felder, ...felder } }),
  };
};

const liste = mandateListe(bestand, tag);
// a mandate of a membership with a bank account (the first one)
const erstes = liste.find((z) => z.status !== 'ruht' && z.status !== 'ohneMitgliedschaft');
if (!erstes) throw new Error('kein Mandat');
const id = erstes.mandatId;

describe('example A', () => {
  it('lists every mandate and the counters add up', () => {
    const alle = [...bestand.objekte.values()].filter((o) => o.art === 'mandat').length;
    expect(alle).toBeGreaterThan(0);
    expect(liste).toHaveLength(alle);
    const z = mandateZaehler(liste);
    expect(Object.values(z).reduce((a, n) => a + n, 0)).toBe(alle);
  });
});

describe('status', () => {
  it('a mandate without a mandate day cannot expire and is active', () => {
    const b = mit(bestand, id, { datum: eintrag(null) });
    expect(mandateListe(b, tag).find((z) => z.mandatId === id)?.status).not.toBe('verfallen');
  });

  it('the 36-month limit: 36 months ago is still active, one day older expired', () => {
    // without the last direct debit the import delivers, only the mandate day counts
    const ohneLastschrift = { letzteLastschrift: eintrag(null) };
    const grenzeAktiv = mit(bestand, id, { datum: eintrag('2023-11-19'), ...ohneLastschrift });
    const alt = mit(bestand, id, { datum: eintrag('2023-11-18'), ...ohneLastschrift });
    const von = (b: Bestand) => mandateListe(b, tag).find((z) => z.mandatId === id);
    // no payment bookings of the membership may rescue the test mandate
    const o = (b: Bestand) => ({
      ...b,
      objekte: new Map([...b.objekte].filter(([, x]) => x.art !== 'kontobuchung')),
    });
    expect(von(o(grenzeAktiv))?.status).toBe('aktiv');
    expect(von(o(alt))?.status).toBe('verfallen');
  });

  it('a known collection renews the use', () => {
    const alt = mit(bestand, id, {
      datum: eintrag('2020-01-01'),
      letzteLastschrift: eintrag(null),
    });
    expect(mandateListe(alt, tag).find((z) => z.mandatId === id)?.status).toBe('verfallen');
    const ohne = {
      ...alt,
      objekte: new Map([...alt.objekte].filter(([, x]) => x.art !== 'kontobuchung')),
    };
    const lauf = einzugAusBestand(bestand, tag);
    const r = mandateListe(mitEinzug(ohne, lauf, id, '2026-10-01'), tag);
    expect(r.find((z) => z.mandatId === id)?.status).toBe('aktiv');
    expect(r.find((z) => z.mandatId === id)?.letzteNutzung).toBe('2026-10-01');
  });

  it('without a bank account number: ohneIban', () => {
    const o = bestand.objekte.get(id) as Objekt;
    const bankId = o.bezug.bankverbindungId as string;
    const b = mit(bestand, bankId, { iban: eintrag(null) });
    expect(mandateListe(b, tag).find((z) => z.mandatId === id)?.status).toBe('ohneIban');
  });

  it('a mandate pointing to a missing membership: ohneMitgliedschaft; none at all: ruht', () => {
    const o = bestand.objekte.get(id) as Objekt;
    const kaputt: Objekt = {
      ...o,
      id: 'mandat:test:x',
      bezug: { ...o.bezug, mitgliedschaftId: 'gibtsnicht' },
    };
    const ruhend: Objekt = {
      ...o,
      id: 'mandat:test:y',
      bezug: { bankverbindungId: o.bezug.bankverbindungId as string },
    };
    const b: Bestand = {
      ...bestand,
      objekte: new Map(bestand.objekte).set(kaputt.id, kaputt).set(ruhend.id, ruhend),
    };
    const r = mandateListe(b, tag);
    expect(r.find((z) => z.mandatId === kaputt.id)?.status).toBe('ohneMitgliedschaft');
    expect(r.find((z) => z.mandatId === ruhend.id)?.status).toBe('ruht');
  });

  it('masks the IBAN on request', () => {
    const r = mandateListe(bestand, tag, { ibanMaskiert: true }).find((z) => z.mandatId === id);
    expect(r?.iban).toMatch(/^.{4}\*+.{4}$/);
  });
});

describe('search and filter', () => {
  it('ignores case and umlauts and filters by state', () => {
    const b = mit(bestand, id, { referenz: eintrag('MV-ÄÖ-77') });
    const l = mandateListe(b, tag);
    expect(mandateFiltern(l, 'mv-aeoe-77').map((z) => z.mandatId)).toEqual([id]);
    expect(mandateFiltern(l, '', 'verfallen').every((z) => z.status === 'verfallen')).toBe(true);
    expect(mandateFiltern(l, 'mv-aeoe-77', 'ruht')).toEqual([]);
  });
});

describe('warnings', () => {
  it('zahlart s without a mandate and a mandate with another zahlart', () => {
    const o = bestand.objekte.get(id) as Objekt;
    const mid = o.bezug.mitgliedschaftId as string;
    const andere = mit(bestand, mid, { zahlart: eintrag('b') });
    expect(
      mandateWarnungen(andere, tag).mandatNichtGenutzt.map((w) => w.mitgliedschaftId),
    ).toContain(mid);
    const ohne: Bestand = {
      ...bestand,
      objekte: new Map([...bestand.objekte].filter(([k]) => k !== id)),
    };
    const w = mandateWarnungen(ohne, tag);
    expect(w.ohneMandat.map((x) => x.mitgliedschaftId)).toContain(mid);
    expect(mandateWarnungen(bestand, tag).ohneMandat.map((x) => x.mitgliedschaftId)).not.toContain(
      mid,
    );
  });
});
