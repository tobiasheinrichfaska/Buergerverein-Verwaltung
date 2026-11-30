import { describe, expect, it } from 'vitest';
import { einzugAusBestand } from '../../../src/logic/lastschrift/einzug';
import type { Bestand, Feld, Objekt } from '../../../src/logic/modell/typen';
import { IBAN_A } from 'sepa-lastschrift/testhilfen';
import { beispielAbbildung } from '../speicher/beispielstand';

const { bestand } = beispielAbbildung();
const tag = '2026-11-19'; // collection on 2026-11-20 (Friday)
const glaeubiger = { name: 'Beispielverein', iban: IBAN_A, glaeubigerId: 'DE98ZZZ09999999999' };

const eintrag = (wert: string | null): Feld => [
  { wert, erfasstAm: '2026-11-01T09:30:00', quelle: 'app' },
];

/** A copy of the stock with changed fields of one object (tests only). */
function mit(b: Bestand, id: string, felder: Record<string, Feld>): Bestand {
  const o = b.objekte.get(id);
  if (!o) throw new Error(`kein Objekt ${id}`);
  return {
    ...b,
    objekte: new Map(b.objekte).set(id, { ...o, felder: { ...o.felder, ...felder } }),
  };
}

/** The stock with one more object added (tests only). */
const mitNeu = (b: Bestand, obj: Objekt): Bestand => ({
  ...b,
  objekte: new Map(b.objekte).set(obj.id, obj),
});

const lauf = (b: Bestand = bestand, opt: Parameters<typeof einzugAusBestand>[2] = {}) =>
  einzugAusBestand(b, tag, { glaeubiger, ...opt });

// the first collected membership of the example club and its mandate
const erste = lauf().zeilen[0];
if (!erste) throw new Error('keine Zeile');
const mid = erste.mitgliedschaftId;
const mandatId = erste.mandatId;
const mandat = bestand.objekte.get(mandatId);
if (!mandat) throw new Error('kein Mandat');
const nummer = erste.mitgliedsnummer;

/** A second mandate of the same membership on the same account, with the given fields. */
const weiteres = (id: string, felder: Record<string, Feld>): Objekt => ({
  ...mandat,
  id,
  felder: { ...mandat.felder, ...felder },
});

describe('mandate choice per membership', () => {
  it('the youngest valid mandate is taken and an older one is not used', () => {
    const b = mitNeu(
      mit(bestand, mandatId, { datum: eintrag('2026-06-01') }),
      weiteres('mandat:test:alt', { datum: eintrag('2026-03-01'), referenz: eintrag('MV-001099') }),
    );
    const r = lauf(b);
    const zeile = r.zeilen.find((z) => z.mitgliedschaftId === mid);
    expect(zeile?.mandatId).toBe(mandatId);
    expect(r.befunde.some((x) => x.code === 'MANDAT_AELTER_GENOMMEN')).toBe(false);
  });

  it('youngest invalid, older valid: the older mandate is taken, with a Hinweis', () => {
    const b = mitNeu(
      mit(bestand, mandatId, { datum: eintrag('2026-06-01'), referenz: eintrag(null) }),
      weiteres('mandat:test:alt', { datum: eintrag('2026-03-01'), referenz: eintrag('MV-001099') }),
    );
    const r = lauf(b);
    const zeile = r.zeilen.find((z) => z.mitgliedschaftId === mid);
    expect(zeile?.mandatId).toBe('mandat:test:alt');
    expect(zeile?.posten.mandatsreferenz).toBe('MV-001099');
    expect(zeile?.posten.mandatsdatum).toBe('2026-03-01');
    expect(r.ausgeschlossen.some((a) => a.mitgliedschaftId === mid)).toBe(false);
    const hinweis = r.befunde.find((x) => x.code === 'MANDAT_AELTER_GENOMMEN');
    expect(hinweis?.ebene).toBe('hinweis');
    expect(hinweis?.text).toContain('ungültig');
    expect(r.befunde.filter((x) => x.ebene === 'fehler' && x.code !== 'ZAHLART_FEHLT')).toEqual([]);
  });

  it('all mandates invalid: excluded with the reason of the youngest', () => {
    const b = mitNeu(
      mit(bestand, mandatId, { datum: eintrag('2026-06-01'), referenz: eintrag(null) }),
      weiteres('mandat:test:alt', { datum: eintrag('2026-03-01'), referenz: eintrag(null) }),
    );
    const r = lauf(b);
    expect(r.zeilen.some((z) => z.mitgliedschaftId === mid)).toBe(false);
    const aus = r.ausgeschlossen.find((a) => a.mitgliedschaftId === mid);
    expect(aus?.grund).toBe('MANDATSREFERENZ_FEHLT');
    expect(aus?.mandatId).toBe(mandatId);
  });
});

describe('sequence type: first direct debit of an old mandate', () => {
  const HINWEIS = 'FRST_MANDAT_ALT';
  const TEXT =
    'Erstlastschrift (FRST) für ein Mandat, das älter als 3 Monate ist – bitte prüfen, ob schon eingezogen wurde';
  const alt = (datum: string, folge: string | null = null) =>
    mit(bestand, mandatId, { datum: eintrag(datum), folge: eintrag(folge) });

  it('FRST for a mandate older than 3 months gets the Hinweis', () => {
    const r = lauf(alt('2026-03-01'));
    expect(r.zeilen.find((z) => z.mitgliedschaftId === mid)?.sequenztyp).toBe('FRST');
    const hinweis = r.befunde.find((x) => x.code === HINWEIS);
    expect(hinweis?.ebene).toBe('hinweis');
    expect(hinweis?.text).toBe(TEXT);
  });

  it('no Hinweis when the SPG marks it as a follow-up (RCUR)', () => {
    const r = lauf(alt('2026-03-01', 'folge'));
    expect(r.zeilen.find((z) => z.mitgliedschaftId === mid)?.sequenztyp).toBe('RCUR');
    expect(r.befunde.some((x) => x.code === HINWEIS)).toBe(false);
  });

  it('no Hinweis with a collection history (RCUR)', () => {
    const r = lauf(alt('2026-03-01'), { bisherEingezogen: new Map([[mandatId, '2026-10-01']]) });
    expect(r.zeilen.find((z) => z.mitgliedschaftId === mid)?.sequenztyp).toBe('RCUR');
    expect(r.befunde.some((x) => x.code === HINWEIS)).toBe(false);
  });

  it('exactly 3 months old is not older than 3 months; one day more is', () => {
    expect(lauf(alt('2026-08-19')).befunde.some((x) => x.code === HINWEIS)).toBe(false);
    expect(lauf(alt('2026-08-18')).befunde.some((x) => x.code === HINWEIS)).toBe(true);
  });

  it('no Hinweis when the sequence type is set by hand', () => {
    const r = lauf(alt('2026-03-01'), { sequenz: new Map([[mandatId, 'FRST' as const]]) });
    expect(r.befunde.some((x) => x.code === HINWEIS)).toBe(false);
  });
});

describe('end-to-end id', () => {
  it('a long member number is shortened, the date stays, at most 35 characters', () => {
    const lange = mit(bestand, mid, { mitgliedsnummer: eintrag('1'.repeat(30)) });
    const zeile = lauf(lange).zeilen.find((z) => z.mitgliedschaftId === mid);
    const id = zeile?.posten.endeZuEndeId ?? '';
    expect(id.length).toBeLessThanOrEqual(35);
    expect(id).toBe(`BV-${'1'.repeat(23)}-20261120`);
  });

  it('a normal member number is kept whole', () => {
    const zeile = lauf().zeilen.find((z) => z.mitgliedschaftId === mid);
    expect(zeile?.posten.endeZuEndeId).toBe(`BV-${nummer}-20261120`);
  });
});
