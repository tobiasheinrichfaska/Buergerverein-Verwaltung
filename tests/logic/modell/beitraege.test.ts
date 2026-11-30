import { describe, expect, it } from 'vitest';
import { beitragsarten } from '../../../src/logic/ansichten/beitragsarten';
import { BestandFehler } from '../../../src/logic/modell/bestand';
import {
  beitragsartAnlegen,
  beitragsartBeenden,
  beitragszuordnungAnlegen,
  beitragszuordnungBeenden,
  betragGueltig,
  inKraftAm,
  satzAendern,
} from '../../../src/logic/modell/beitraege';
import { wertAm } from '../../../src/logic/modell/eintraege';
import { LEERER_BESTAND } from '../../../src/logic/modell/typen';
import { beispielAbbildung } from '../speicher/beispielstand';

const wer = { am: '2026-11-19T10:00:00', von: 'anna', geraet: 'pc' };
const zaehler = () => {
  let n = 0;
  return () => `t${++n}`;
};
const { bestand: import_ } = beispielAbbildung();

function mitArtUndMitgliedschaft() {
  const neu = zaehler();
  let b = LEERER_BESTAND;
  const a = beitragsartAnlegen(
    b,
    neu,
    { code: 'E', bezeichnung: 'Einzel', familie: false, betrag: 30, ab: '2020-01-01' },
    wer,
  );
  b = a.bestand;
  const f = beitragsartAnlegen(
    b,
    neu,
    { code: 'F', bezeichnung: 'Familie', familie: true, betrag: 45.5, ab: '2020-01-01' },
    wer,
  );
  b = f.bestand;
  b = {
    ...b,
    objekte: new Map(b.objekte)
      .set('m1', { id: 'm1', art: 'mitgliedschaft', bezug: {}, felder: {} })
      .set('m2', { id: 'm2', art: 'mitgliedschaft', bezug: {}, felder: {} }),
  };
  return { b, neu, e: a.id, f: f.id };
}
const zu = (m: string, art: string) => ({
  mitgliedschaftId: m,
  beitragsartId: art,
  zahlweise: 'j',
  status: 'aktiv',
  seit: '2021-01-01',
});

describe('payment mode of a new assignment', () => {
  it.each(['q', 's', '-', 'Lastschrift'])('refuses „%s“', (z) => {
    const { b, neu, e } = mitArtUndMitgliedschaft();
    expect(() => beitragszuordnungAnlegen(b, neu, { ...zu('m1', e), zahlweise: z }, wer)).toThrow(
      /nicht mehr wählbar/,
    );
  });
});

describe('fee amounts', () => {
  it('accepts finite non-negative amounts with at most 2 decimals', () => {
    for (const x of [0, 30, 12.5, 12.55, 0.1 + 0.2 - 0.2]) expect(betragGueltig(x)).toBe(true);
    for (const x of [-1, -0.01, 12.345, NaN, Infinity]) expect(betragGueltig(x)).toBe(false);
  });
  it('imported rates are euro decimals (unit of the SPG import)', () => {
    const arten = [...import_.objekte.values()].filter((o) => o.art === 'beitragsart');
    expect(arten.length).toBeGreaterThan(0);
    const mit = arten.find((o) => typeof wertAm(o.felder.betragJahr, '2026-11-19') === 'number');
    expect(mit).toBeDefined();
    expect(beitragsarten(import_, '2026-11-19').zeilen.length).toBe(arten.length);
  });
});

describe('rates with validity', () => {
  it('a new rate applies from its day; the old one ends the day before', () => {
    const { b, neu, e } = mitArtUndMitgliedschaft();
    const r = satzAendern(b, neu, e, 36, '2023-01-01', wer);
    const f = r.objekte.get(e)?.felder.betragJahr;
    expect(wertAm(f, '2022-12-31')).toBe(30);
    expect(wertAm(f, '2023-01-01')).toBe(36);
    expect(wertAm(f, '2030-01-01')).toBe(36);
    const log = r.protokoll.at(-1);
    expect(log?.feld).toBe('betragJahr');
    expect(log?.vorher.length).toBe(1);
    expect(log?.nachher.length).toBe(2);
  });
  it('before the first rate there is none', () => {
    const { b, e } = mitArtUndMitgliedschaft();
    expect(wertAm(b.objekte.get(e)?.felder.betragJahr, '2019-12-31')).toBeNull();
    expect(beitragsarten(b, '2019-12-31').zeilen[0]?.satz).toBeNull();
  });
  it('a rate scheduled before the start keeps the later rate from its own start', () => {
    const { b, neu, e } = mitArtUndMitgliedschaft();
    const r = satzAendern(b, neu, e, 25, '2019-01-01', wer);
    const f = r.objekte.get(e)?.felder.betragJahr;
    expect(wertAm(f, '2019-06-01')).toBe(25);
    expect(wertAm(f, '2020-01-01')).toBe(30);
  });
  it('rejects negative, 3-decimal, non-finite amounts and bad days', () => {
    const { b, neu, e } = mitArtUndMitgliedschaft();
    expect(() => satzAendern(b, neu, e, -1, '2023-01-01', wer)).toThrow(BestandFehler);
    expect(() => satzAendern(b, neu, e, 12.345, '2023-01-01', wer)).toThrow(BestandFehler);
    expect(() => satzAendern(b, neu, e, NaN, '2023-01-01', wer)).toThrow(BestandFehler);
    expect(() => satzAendern(b, neu, e, 10, '2023-02-30', wer)).toThrow(BestandFehler);
    expect(() => satzAendern(b, neu, 'gibtsnicht', 10, '2023-01-01', wer)).toThrow(BestandFehler);
  });
  it('changes an imported rate (no validity) from a day on', () => {
    const neu = zaehler();
    const art = [...import_.objekte.values()].find(
      (o) =>
        o.art === 'beitragsart' && typeof wertAm(o.felder.betragJahr, '2026-11-19') === 'number',
    );
    if (!art) throw new Error('no fee type');
    const alt = wertAm(art.felder.betragJahr, '2026-11-19');
    const r = satzAendern(import_, neu, art.id, 99, '2027-01-01', wer);
    expect(wertAm(r.objekte.get(art.id)?.felder.betragJahr, '2026-12-31')).toBe(alt);
    expect(wertAm(r.objekte.get(art.id)?.felder.betragJahr, '2027-01-01')).toBe(99);
  });
});

describe('fee types', () => {
  it('creates a fee type, rejects empty or duplicate codes', () => {
    const { b, neu } = mitArtUndMitgliedschaft();
    expect(() =>
      beitragsartAnlegen(
        b,
        neu,
        { code: ' ', bezeichnung: 'x', familie: false, betrag: 1, ab: '2020-01-01' },
        wer,
      ),
    ).toThrow(BestandFehler);
    expect(() =>
      beitragsartAnlegen(
        b,
        neu,
        { code: 'e', bezeichnung: 'x', familie: false, betrag: 1, ab: '2020-01-01' },
        wer,
      ),
    ).toThrow(/gibt es schon/);
    expect(() =>
      beitragsartAnlegen(
        b,
        neu,
        { code: 'K', bezeichnung: 'Kind', familie: false, betrag: -5, ab: '2020-01-01' },
        wer,
      ),
    ).toThrow(BestandFehler);
  });
  it('ending keeps the history; rates stay readable', () => {
    const { b, neu, e } = mitArtUndMitgliedschaft();
    const r = beitragsartBeenden(b, neu, e, '2024-12-31', wer);
    const o = r.objekte.get(e);
    if (!o) throw new Error('missing');
    expect(inKraftAm(o, '2024-12-31')).toBe(true);
    expect(inKraftAm(o, '2025-01-01')).toBe(false);
    expect(wertAm(o.felder.betragJahr, '2025-01-01')).toBe(30);
    expect(() => beitragsartBeenden(r, neu, e, '2025-06-01', wer)).toThrow(/schon beendet/);
    // an imported fee type (no `gueltig` field) can be ended too
    const imp = [...import_.objekte.values()].find((x) => x.art === 'beitragsart');
    if (!imp) throw new Error('none');
    const r2 = beitragsartBeenden(import_, neu, imp.id, '2026-12-31', wer);
    const o2 = r2.objekte.get(imp.id);
    expect(o2 && inKraftAm(o2, '2026-12-31')).toBe(true);
    expect(o2 && inKraftAm(o2, '2027-01-01')).toBe(false);
  });
});

describe('assignments and sums', () => {
  it('counts assignments and sums the yearly amount on a day', () => {
    const { b, neu, e, f } = mitArtUndMitgliedschaft();
    let r = beitragszuordnungAnlegen(b, neu, zu('m1', e), wer).bestand;
    r = beitragszuordnungAnlegen(r, neu, zu('m2', e), wer).bestand;
    r = beitragszuordnungAnlegen(r, neu, zu('m1', f), wer).bestand;
    const a = beitragsarten(r, '2026-11-19');
    const ze = a.zeilen.find((z) => z.code === 'E');
    const zf = a.zeilen.find((z) => z.code === 'F');
    expect(ze).toMatchObject({ anzahl: 2, jahressummeCent: 6000, satz: 30 });
    expect(zf).toMatchObject({ anzahl: 1, jahressummeCent: 4550, familie: true });
    expect(a.gesamtAnzahl).toBe(3);
    expect(a.gesamtJahressummeCent).toBe(10550);
    // before they started there is no assignment in force
    expect(beitragsarten(r, '2020-12-31').gesamtAnzahl).toBe(0);
  });
  it('the sum follows the rate valid on the day', () => {
    const { b, neu, e } = mitArtUndMitgliedschaft();
    let r = beitragszuordnungAnlegen(b, neu, zu('m1', e), wer).bestand;
    r = satzAendern(r, neu, e, 40, '2027-01-01', wer);
    expect(beitragsarten(r, '2026-12-31').gesamtJahressummeCent).toBe(3000);
    expect(beitragsarten(r, '2027-01-01').gesamtJahressummeCent).toBe(4000);
  });
  it('ending an assignment removes it from the count after the last day', () => {
    const { b, neu, e } = mitArtUndMitgliedschaft();
    const z = beitragszuordnungAnlegen(b, neu, zu('m1', e), wer);
    const r = beitragszuordnungBeenden(z.bestand, neu, z.id, '2025-06-30', wer);
    expect(beitragsarten(r, '2025-06-30').gesamtAnzahl).toBe(1);
    expect(beitragsarten(r, '2025-07-01').gesamtAnzahl).toBe(0);
    expect(r.protokoll.at(-1)?.vorher.length).toBe(1);
  });
  it('rejects duplicates, unknown objects, missing fields, ended fee types', () => {
    const { b, neu, e } = mitArtUndMitgliedschaft();
    const r = beitragszuordnungAnlegen(b, neu, zu('m1', e), wer).bestand;
    expect(() => beitragszuordnungAnlegen(r, neu, zu('m1', e), wer)).toThrow(/schon zugeordnet/);
    expect(() => beitragszuordnungAnlegen(b, neu, zu('nix', e), wer)).toThrow(BestandFehler);
    expect(() => beitragszuordnungAnlegen(b, neu, { ...zu('m1', e), zahlweise: '' }, wer)).toThrow(
      /Zahlweise/,
    );
    expect(() =>
      beitragszuordnungAnlegen(b, neu, { ...zu('m1', e), seit: '2021-13-01' }, wer),
    ).toThrow(BestandFehler);
    const beendet = beitragsartBeenden(b, neu, e, '2020-12-31', wer);
    expect(() => beitragszuordnungAnlegen(beendet, neu, zu('m1', e), wer)).toThrow(/beendet/);
  });
  it('the imported example has assignments in force today', () => {
    const a = beitragsarten(import_, '2026-11-19');
    expect(a.gesamtAnzahl).toBeGreaterThan(0);
    expect(a.gesamtJahressummeCent).toBeGreaterThan(0);
  });
});
