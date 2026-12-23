import { describe, expect, it } from 'vitest';
import { mitgliederliste } from '../../../src/logic/ansichten/mitgliederliste';
import { aendern, BestandFehler } from '../../../src/logic/modell/bestand';
import { wertAm } from '../../../src/logic/modell/eintraege';
import {
  abtrennen,
  angehoerigenAufnehmen,
  hauptmitgliedAustreten,
  hauptmitgliedWechseln,
  teilnahmenAm,
  umhaengen,
} from '../../../src/logic/modell/familie';
import { beispielAbbildung } from '../speicher/beispielstand';

const { bestand } = beispielAbbildung();
const wer = { am: '2026-11-19T10:00:00', von: 'anna', geraet: 'pc' };
const zaehler = () => {
  let n = 0;
  return () => `u${++n}`;
};
const liste = mitgliederliste(bestand, '2026-11-19');
const partner = liste.find((z) => z.rolle === 'partner' && z.aktiv);
const haupt = liste.find(
  (z) => z.rolle === 'haupt' && z.aktiv && z.mitgliedschaftId === partner?.mitgliedschaftId,
);
const teilnahmeVon = (b: typeof bestand, personId: string, mid: string) =>
  [...b.objekte.values()].find(
    (o) =>
      o.art === 'teilnahme' && o.bezug.personId === personId && o.bezug.mitgliedschaftId === mid,
  );
const person = (b: typeof bestand, id: string) => b.objekte.get(id);

/** A family with head, partner and two children (children are added if the sample lacks them). */
function familie() {
  if (!haupt || !partner) throw new Error('no family with partner');
  let b = bestand;
  const n = zaehler();
  const andere = liste
    .filter((z) => z.rolle === 'haupt' && z.art === 'einzel' && z.aktiv)
    .slice(0, 2);
  if (andere.length < 2) throw new Error('no persons for children');
  for (const k of andere)
    b = angehoerigenAufnehmen(
      b,
      n,
      {
        mitgliedschaftId: haupt.mitgliedschaftId,
        personId: k.personId,
        rolle: 'kind',
        ab: '2026-12-01',
      },
      wer,
    );
  return { b, n, kinder: andere.map((k) => k.personId), mid: haupt.mitgliedschaftId };
}

describe('re-hanging and head change', () => {
  it('re-hangs a dependant to another membership (role kept)', () => {
    const { b, n, kinder, mid } = familie();
    const t = teilnahmeVon(b, kinder[0] ?? '', mid);
    const ziel = liste.filter((z) => z.rolle === 'haupt' && z.art === 'einzel' && z.aktiv)[2];
    if (!t || !ziel) throw new Error('setup');
    const r = umhaengen(b, n, t.id, ziel.mitgliedschaftId, '2027-01-01', undefined, wer);
    expect(wertAm(r.bestand.objekte.get(t.id)?.felder.rolle, '2026-12-31')).toBe('kind');
    expect(wertAm(r.bestand.objekte.get(t.id)?.felder.rolle, '2027-01-01')).toBeNull();
    expect(wertAm(r.bestand.objekte.get(r.teilnahmeId)?.felder.rolle, '2027-01-01')).toBe('kind');
    const zm = r.bestand.objekte.get(ziel.mitgliedschaftId);
    expect(wertAm(zm?.felder.art, '2027-01-01')).toBe('familie');
    expect(teilnahmenAm(r.bestand, ziel.mitgliedschaftId, '2027-01-01')).toHaveLength(2);
  });

  it('refuses the head, the same membership and a target without head', () => {
    const { b, n, kinder, mid } = familie();
    if (!haupt) throw new Error('setup');
    const th = teilnahmeVon(b, haupt.personId, mid);
    const tk = teilnahmeVon(b, kinder[0] ?? '', mid);
    const ziel = liste.filter((z) => z.rolle === 'haupt' && z.art === 'einzel' && z.aktiv)[2];
    if (!th || !tk || !ziel) throw new Error('setup');
    expect(() =>
      umhaengen(b, n, th.id, ziel.mitgliedschaftId, '2027-01-01', undefined, wer),
    ).toThrow(BestandFehler);
    expect(() => umhaengen(b, n, tk.id, mid, '2027-01-01', undefined, wer)).toThrow(BestandFehler);
    expect(() => umhaengen(b, n, tk.id, ziel.mitgliedschaftId, '2027-01-01', 'haupt', wer)).toThrow(
      BestandFehler,
    );
    // target before it has a head
    expect(() =>
      umhaengen(b, n, tk.id, ziel.mitgliedschaftId, '1900-01-01', undefined, wer),
    ).toThrow(BestandFehler);
  });

  it('changes the head: roles and payer switch, hint about the mandate', () => {
    if (!haupt || !partner) throw new Error('setup');
    const n = zaehler();
    const r = hauptmitgliedWechseln(
      bestand,
      n,
      haupt.mitgliedschaftId,
      partner.personId,
      '2027-01-01',
      wer,
    );
    const th = teilnahmeVon(r.bestand, haupt.personId, haupt.mitgliedschaftId);
    const tp = teilnahmeVon(r.bestand, partner.personId, haupt.mitgliedschaftId);
    expect(wertAm(tp?.felder.rolle, '2026-12-31')).toBe('partner');
    expect(wertAm(tp?.felder.rolle, '2027-01-01')).toBe('haupt');
    expect(wertAm(th?.felder.rolle, '2026-12-31')).toBe('haupt');
    expect(wertAm(th?.felder.rolle, '2027-01-01')).toBe('partner');
    const m = r.bestand.objekte.get(haupt.mitgliedschaftId);
    expect(wertAm(m?.felder.zahlerPersonId, '2027-01-01')).toBe(partner.personId);
    expect(r.hinweise.length).toBeGreaterThan(0);
    expect(r.bestand.protokoll.length).toBeGreaterThan(bestand.protokoll.length);
    expect(() =>
      hauptmitgliedWechseln(
        r.bestand,
        n,
        haupt.mitgliedschaftId,
        partner.personId,
        '2027-02-01',
        wer,
      ),
    ).toThrow(BestandFehler);
    const fremd = liste.find((z) => z.mitgliedschaftId !== haupt.mitgliedschaftId);
    expect(() =>
      hauptmitgliedWechseln(
        bestand,
        n,
        haupt.mitgliedschaftId,
        fremd?.personId ?? '',
        '2027-01-01',
        wer,
      ),
    ).toThrow(BestandFehler);
  });

  it('head leaves: new head from that day, old participation ends', () => {
    if (!haupt || !partner) throw new Error('setup');
    const r = hauptmitgliedAustreten(
      bestand,
      zaehler(),
      haupt.mitgliedschaftId,
      partner.personId,
      '2027-01-01',
      wer,
    );
    const th = teilnahmeVon(r.bestand, haupt.personId, haupt.mitgliedschaftId);
    expect(wertAm(th?.felder.rolle, '2027-01-01')).toBe('partner');
    expect(wertAm(th?.felder.rolle, '2027-01-02')).toBeNull();
    const ids = teilnahmenAm(r.bestand, haupt.mitgliedschaftId, '2027-02-01').map(
      (x) => x.bezug.personId,
    );
    expect(ids).toContain(partner.personId);
    expect(ids).not.toContain(haupt.personId);
  });

  it('scenario: separate the wife and re-hang the children to her', () => {
    const { b, n, kinder, mid } = familie();
    if (!partner) throw new Error('setup');
    const tp = teilnahmeVon(b, partner.personId, mid);
    if (!tp) throw new Error('setup');
    const ab = '2027-03-01';
    const a = abtrennen(b, n, tp.id, ab, wer);
    let r = a.bestand;
    for (const k of kinder) {
      const tk = teilnahmeVon(r, k, mid);
      if (!tk) throw new Error('setup');
      r = umhaengen(r, n, tk.id, a.neu.mitgliedschaftId, ab, undefined, wer).bestand;
    }
    const ihre = teilnahmenAm(r, a.neu.mitgliedschaftId, ab).map((x) => x.bezug.personId);
    expect(ihre).toEqual(expect.arrayContaining([partner.personId, ...kinder]));
    expect(wertAm(r.objekte.get(a.neu.mitgliedschaftId)?.felder.art, ab)).toBe('familie');
    const alt = teilnahmenAm(r, mid, ab).map((x) => x.bezug.personId);
    expect(alt).not.toContain(kinder[0]);
    expect(person(r, partner.personId)).toBeDefined();
  });
});

describe('re-hanging only into a membership that runs on the day', () => {
  it.each([
    ['left before the day', 'austritt', '2026-12-31'],
    ['deleted', 'geloescht', '2026-05-01'],
  ])('refuses a target that is %s', (_, feld, wert) => {
    const { b, n, kinder, mid } = familie();
    const t = teilnahmeVon(b, kinder[0] ?? '', mid);
    const ziel = liste.filter((z) => z.rolle === 'haupt' && z.art === 'einzel' && z.aktiv)[2];
    if (!t || !ziel) throw new Error('setup');
    const zu = aendern(
      b,
      `z-${feld}`,
      ziel.mitgliedschaftId,
      feld,
      [{ wert, erfasstAm: wer.am, quelle: 'app' }],
      wer,
    );
    expect(() =>
      umhaengen(zu, n, t.id, ziel.mitgliedschaftId, '2027-01-01', undefined, wer),
    ).toThrow(/an diesem Tag beendet/);
    // on a day the membership still runs
    if (feld === 'austritt')
      expect(() =>
        umhaengen(zu, n, t.id, ziel.mitgliedschaftId, '2026-12-31', undefined, wer),
      ).not.toThrow();
  });
});
