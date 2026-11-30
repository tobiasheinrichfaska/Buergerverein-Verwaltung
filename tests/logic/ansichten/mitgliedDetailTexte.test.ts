import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mitgliedDetail, wertText } from '../../../src/logic/ansichten/mitgliedDetail';
import { ZAHLARTEN } from '../../../src/logic/ansichten/ohneZahlart';
import { beispielAbbildung } from '../speicher/beispielstand';

const b = beispielAbbildung().bestand;
const tag = '2026-11-20';

// browser finding 8: the member detail showed „natuerlich“, „j“, `1981-05-01` and „15.00 €/Jahr“
describe('values in the member detail as people read them', () => {
  it('codes by their German names', () => {
    expect(wertText('person', 'art', 'natuerlich')).toBe('Person');
    expect(wertText('person', 'art', 'organisation')).toBe('Firma / Verein');
    expect(wertText('person', 'geschlecht', 'w')).toBe('weiblich');
    expect(wertText('mitgliedschaft', 'art', 'familie')).toBe('Familienmitgliedschaft');
    expect(wertText('beitragszuordnung', 'zahlweise', 'j')).toBe('jährlich');
    expect(wertText('mitgliedschaft', 'zahlart', 's')).toBe('SEPA-Lastschrift');
  });

  it('the payment types match the list of the page „Zahlart nachtragen“', () => {
    for (const z of ZAHLARTEN) {
      expect(wertText('mitgliedschaft', 'zahlart', z.kennung)).toBe(z.bezeichnung);
      expect(wertText('teilnahme', 'zahlart', z.kennung)).toBe(z.bezeichnung);
    }
  });

  it('days as TT.MM.JJJJ, yes/no, none, unknown codes unchanged', () => {
    expect(wertText('person', 'geburtsdatum', '1981-05-01')).toBe('01.05.1981');
    expect(wertText('beitragszuordnung', 'gueltig', true)).toBe('ja');
    expect(wertText('beitragszuordnung', 'gueltig', false)).toBe('nein');
    expect(wertText('person', 'titel', null)).toBe('–');
    expect(wertText('beitragszuordnung', 'status', 'a')).toBe('aktiv');
    expect(wertText('beitragszuordnung', 'status', 'p')).toBe('passiv');
    expect(wertText('beitragszuordnung', 'status', 'x')).toBe('x');
    expect(wertText('person', 'art', '__proto__')).toBe('__proto__');
  });

  it('the detail carries the texts and the fee with a decimal comma', () => {
    const p = [...b.objekte.values()].find(
      (o) => o.art === 'person' && typeof o.felder.geburtsdatum?.[0]?.wert === 'string',
    );
    if (!p) throw new Error('keine Person mit Geburtsdatum');
    const d = mitgliedDetail(b, p.id, tag);
    const geb = d?.person.felder.find((f) => f.feld === 'geburtsdatum');
    expect(geb?.text).toMatch(/^\d{2}\.\d{2}\.\d{4}$/);
    expect(d?.person.felder.find((f) => f.feld === 'art')?.text).toBe('Person');
    const beitrag = d?.mitgliedschaften.flatMap((m) => m.zuordnungen).map((z) => z.beitrag);
    for (const t of beitrag ?? []) expect(t).not.toMatch(/\d\.\d{2} €/);
  });

  it('the page shows the texts, not the stored values', () => {
    const s = readFileSync('src/ui/seiten/MitgliedDetail.tsx', 'utf8');
    expect(s).toContain('{f.text}');
    expect(s).toContain('wertText(f.objektart, f.feld, e.wert)');
  });
});
