import { describe, expect, it } from 'vitest';
import { mitgliedDetail } from '../../../src/logic/ansichten/mitgliedDetail';
import { mitgliederliste } from '../../../src/logic/ansichten/mitgliederliste';
import { aendern } from '../../../src/logic/modell/bestand';
import { neuerWertAb } from '../../../src/logic/modell/bearbeiten';
import { beispielAbbildung } from '../speicher/beispielstand';

const { bestand } = beispielAbbildung();
const tag = '2026-11-19';
const liste = mitgliederliste(bestand, tag);

describe('member detail', () => {
  it('unknown or non-person ids give nothing', () => {
    expect(mitgliedDetail(bestand, 'nix', tag)).toBeUndefined();
    expect(mitgliedDetail(bestand, 'verein', tag)).toBeUndefined();
  });

  it('every listed person has a detail with name and membership', () => {
    for (const z of liste) {
      const d = mitgliedDetail(bestand, z.personId, tag);
      expect(d, z.personId).toBeDefined();
      expect(d?.mitgliedschaften.length).toBeGreaterThan(0);
    }
  });

  it('shows family members, the fee and fields with entries', () => {
    const partner = liste.find((z) => z.rolle === 'partner');
    const haupt = liste.find(
      (z) => z.rolle === 'haupt' && z.mitgliedschaftId === partner?.mitgliedschaftId,
    );
    const d = mitgliedDetail(bestand, haupt?.personId ?? '', tag);
    const m = d?.mitgliedschaften[0];
    expect(m?.teilnehmer.length).toBeGreaterThan(1);
    expect(m?.teilnehmer.filter((t) => t.ich)).toHaveLength(1);
    expect(d?.person.felder.find((f) => f.feld === 'nachname')?.eintraege.length).toBeGreaterThan(
      0,
    );
    expect(d?.person.felder.find((f) => f.feld === 'nachname')?.wert).toBe(haupt?.nachname);
    expect(d?.name).toContain(haupt?.nachname);
  });

  it('history is newest first and includes edits', () => {
    const z = liste[0];
    if (!z) throw new Error('empty');
    const feld = mitgliedDetail(bestand, z.personId, tag)?.person.felder.find(
      (f) => f.feld === 'nachname',
    );
    const neu = aendern(
      bestand,
      'test-1',
      z.personId,
      'nachname',
      neuerWertAb(feld?.eintraege ?? [], 'Neuname', '2026-12-01', {
        am: '2026-11-19T12:00:00',
        von: 'anna',
      }),
      { am: '2026-11-19T12:00:00', von: 'anna' },
    );
    const d = mitgliedDetail(neu, z.personId, '2026-12-05');
    expect(d?.verlauf[0]?.id).toBe('test-1');
    expect(d?.person.felder.find((f) => f.feld === 'nachname')?.wert).toBe('Neuname');
    expect(
      mitgliedDetail(neu, z.personId, '2026-11-30')?.person.felder.find(
        (f) => f.feld === 'nachname',
      )?.wert,
    ).toBe(z.nachname);
    const zeiten = d?.verlauf.map((a) => a.erfasstAm) ?? [];
    expect([...zeiten].sort().reverse()).toEqual(zeiten);
  });

  it('account balance counts debits and payments only, not donations', () => {
    const b = bestand;
    const ziel = [...b.objekte.values()].find((o) => o.art === 'kontobuchung');
    if (!ziel) throw new Error('no booking');
    const personId = ziel.bezug.personId ?? '';
    const vorher = mitgliedDetail(b, personId, tag)?.mitgliedschaften.find(
      (m) => m.objekt.id === ziel.bezug.mitgliedschaftId,
    );
    const spende = {
      ...ziel,
      id: 'buchung:test:spende',
      felder: {
        ...ziel.felder,
        art: [{ wert: 'spende', erfasstAm: 'x', quelle: 'app' as const }],
        betragCent: [{ wert: 5000, erfasstAm: 'x', quelle: 'app' as const }],
      },
    };
    const objekte = new Map(b.objekte);
    objekte.set(spende.id, spende);
    const nachher = mitgliedDetail({ ...b, objekte }, personId, tag)?.mitgliedschaften.find(
      (m) => m.objekt.id === ziel.bezug.mitgliedschaftId,
    );
    expect(nachher?.saldoCent).toBe(vorher?.saldoCent);
  });

  it('a participation whose role has ended is still shown, marked as ended', () => {
    const partner = liste.find((z) => z.rolle === 'partner');
    const t = [...bestand.objekte.values()].find(
      (o) => o.art === 'teilnahme' && o.bezug.personId === partner?.personId,
    );
    if (!t) throw new Error('no participation');
    const objekte = new Map(bestand.objekte);
    objekte.set(t.id, {
      ...t,
      felder: {
        rolle: (t.felder.rolle ?? []).map((e) => ({ ...e, gueltigBis: '2020-01-01' })),
      },
    });
    const d = mitgliedDetail({ ...bestand, objekte }, partner?.personId ?? '', tag);
    expect(d?.mitgliedschaften).toHaveLength(1);
    expect(d?.mitgliedschaften[0]?.gilt).toBe(false);
    expect(d?.mitgliedschaften[0]?.rolle).toBe('partner');
  });
});
