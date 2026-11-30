import { describe, expect, it } from 'vitest';
import { mitgliedDetail } from '../../../src/logic/ansichten/mitgliedDetail';
import { mitgliederliste } from '../../../src/logic/ansichten/mitgliederliste';
import { BestandFehler } from '../../../src/logic/modell/bestand';
import { wertAm } from '../../../src/logic/modell/eintraege';
import {
  abtrennen,
  angehoerigenAufnehmen,
  angehoerigenEntfernen,
  teilnahmenAm,
} from '../../../src/logic/modell/familie';
import { beispielAbbildung } from '../speicher/beispielstand';

const { bestand } = beispielAbbildung();
const wer = { am: '2026-11-19T10:00:00', von: 'anna', geraet: 'pc' };
const zaehler = () => {
  let n = 0;
  return () => `t${++n}`;
};
const tag = '2026-11-19';
const liste = mitgliederliste(bestand, tag);
// a dependant that is active and has an own mandate
const mitMandat = [...bestand.objekte.values()].find(
  (o) =>
    o.art === 'mandat' &&
    o.bezug.personId !== undefined &&
    mitgliederliste(bestand, tag).some(
      (z) => z.personId === o.bezug.personId && z.rolle === 'partner' && z.aktiv,
    ),
);
const partnerZeile = liste.find((z) => z.rolle === 'partner' && z.aktiv);
const teilnahmeVon = (b: typeof bestand, personId: string) =>
  [...b.objekte.values()].find((o) => o.art === 'teilnahme' && o.bezug.personId === personId);

describe('family management', () => {
  it('a dependant splits off: participation ends the day before, own membership begins', () => {
    const z = partnerZeile;
    if (!z) throw new Error('no active partner');
    const t = teilnahmeVon(bestand, z.personId);
    if (!t) throw new Error('no participation');
    const { bestand: neu, neu: n } = abtrennen(bestand, zaehler(), t.id, '2027-01-01', wer);
    expect(wertAm(neu.objekte.get(t.id)?.felder.rolle, '2026-12-31')).toBe('partner');
    expect(wertAm(neu.objekte.get(t.id)?.felder.rolle, '2027-01-01')).toBeNull();
    const m = neu.objekte.get(n.mitgliedschaftId);
    expect(wertAm(m?.felder.art, '2027-01-01')).toBe('einzel');
    expect(wertAm(m?.felder.eintritt, '2027-01-01')).toBe('2027-01-01');
    expect(wertAm(m?.felder.zahlerPersonId, '2027-01-01')).toBe(z.personId);
    const d = mitgliedDetail(neu, z.personId, '2027-02-01');
    expect(d?.mitgliedschaften.find((x) => x.objekt.id === n.mitgliedschaftId)?.gilt).toBe(true);
    expect(d?.mitgliedschaften.find((x) => x.objekt.id === t.bezug.mitgliedschaftId)?.gilt).toBe(
      false,
    );
    // everything is in the log with before and after
    expect(neu.protokoll.length).toBeGreaterThan(bestand.protokoll.length + 4);
  });

  it('the own mandate of a dependant becomes the new membership’s mandate', () => {
    const m = mitMandat;
    if (!m) throw new Error('no dependant with mandate');
    const pid = m.bezug.personId ?? '';
    const t = teilnahmeVon(bestand, pid);
    if (!t) throw new Error('no participation');
    const vorher = mitgliedDetail(bestand, pid, tag);
    expect(vorher?.ruhendeMandate.length).toBeGreaterThan(0);
    const { bestand: neu, neu: n } = abtrennen(bestand, zaehler(), t.id, '2027-01-01', wer);
    const d = mitgliedDetail(neu, pid, '2027-02-01');
    const eigene = d?.mitgliedschaften.find((x) => x.objekt.id === n.mitgliedschaftId);
    expect(eigene?.mandate).toHaveLength(1);
    expect(eigene?.mandate[0]?.felder.find((f) => f.feld === 'referenz')?.wert).toBe(
      m.felder.referenz?.[0]?.wert,
    );
  });

  it('refuses to split off the head or someone not in the family', () => {
    const haupt = liste.find((z) => z.rolle === 'haupt' && z.art === 'familie');
    const t = teilnahmeVon(bestand, haupt?.personId ?? '');
    if (!t) throw new Error('no head');
    expect(() => abtrennen(bestand, zaehler(), t.id, '2027-01-01', wer)).toThrow(BestandFehler);
    const z = partnerZeile;
    const tp = teilnahmeVon(bestand, z?.personId ?? '');
    if (!tp) throw new Error('no partner');
    const raus = angehoerigenEntfernen(bestand, zaehler(), tp.id, '2026-12-31', wer);
    expect(() => abtrennen(raus, zaehler(), tp.id, '2028-01-01', wer)).toThrow(BestandFehler);
  });

  it('removes a dependant from the family (last day), never the head', () => {
    const z = partnerZeile;
    const t = teilnahmeVon(bestand, z?.personId ?? '');
    if (!t || !z) throw new Error('no partner');
    const neu = angehoerigenEntfernen(bestand, zaehler(), t.id, '2026-12-31', wer);
    expect(wertAm(neu.objekte.get(t.id)?.felder.rolle, '2026-12-31')).toBe('partner');
    expect(wertAm(neu.objekte.get(t.id)?.felder.rolle, '2027-01-01')).toBeNull();
    const haupt = [...bestand.objekte.values()].find(
      (o) => o.art === 'teilnahme' && wertAm(o.felder.rolle, tag) === 'haupt',
    );
    expect(() =>
      angehoerigenEntfernen(bestand, zaehler(), haupt?.id ?? '', '2026-12-31', wer),
    ).toThrow(BestandFehler);
  });

  it('takes a person into a membership; an individual membership becomes a family', () => {
    const einzel = liste.find((z) => z.art === 'einzel' && z.rolle === 'haupt' && z.aktiv);
    const andere = liste.find(
      (z) =>
        z.art === 'einzel' && z.rolle === 'haupt' && z.aktiv && z.personId !== einzel?.personId,
    );
    if (!einzel || !andere) throw new Error('no members');
    const neu = angehoerigenAufnehmen(
      bestand,
      zaehler(),
      {
        mitgliedschaftId: einzel.mitgliedschaftId,
        personId: andere.personId,
        rolle: 'kind',
        ab: '2027-01-01',
      },
      wer,
    );
    const m = neu.objekte.get(einzel.mitgliedschaftId);
    expect(wertAm(m?.felder.art, '2026-12-31')).toBe('einzel');
    expect(wertAm(m?.felder.art, '2027-01-01')).toBe('familie');
    expect(teilnahmenAm(neu, einzel.mitgliedschaftId, '2027-01-01')).toHaveLength(2);
    expect(() =>
      angehoerigenAufnehmen(
        neu,
        zaehler(),
        {
          mitgliedschaftId: einzel.mitgliedschaftId,
          personId: andere.personId,
          rolle: 'kind',
          ab: '2027-02-01',
        },
        wer,
      ),
    ).toThrow(BestandFehler);
  });
});
