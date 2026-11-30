import { describe, expect, it } from 'vitest';
import {
  mandatsreferenzVorschlag,
  vereinsKennzeichen,
} from '../../../src/logic/modell/mandatsreferenz';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';
import { LEERER_BESTAND, type Bestand } from '../../../src/logic/modell/typen';
import { mandatsreferenzPruefen } from '../../../src/logic/pruefung/pruefungen';

const wer = { am: '2026-11-19T10:00:00', von: 'anna', geraet: 'pc' };

/** A stock with one `mandat` object per given reference (ids and changes numbered by position). */
function mitReferenzen(...referenzen: string[]): Bestand {
  let b: Bestand = LEERER_BESTAND;
  referenzen.forEach((ref, i) => {
    b = objektAnlegen(b, `mandat:${i}`, 'mandat');
    b = aendern(
      b,
      `m${i}`,
      `mandat:${i}`,
      'referenz',
      [{ wert: ref, erfasstAm: wer.am, quelle: 'app' }],
      wer,
    );
  });
  return b;
}

/** A stock whose `verein` object holds the given Kennung of the mandate references. */
function mitKennung(kennung: string): Bestand {
  let b = objektAnlegen(LEERER_BESTAND, 'verein', 'verein');
  b = aendern(
    b,
    'v1',
    'verein',
    'mandatsreferenzKennung',
    [{ wert: kennung, erfasstAm: wer.am, quelle: 'app' }],
    wer,
  );
  return b;
}

describe('mandatsreferenzVorschlag: Grundfall', () => {
  it('suggests <Kennung>-<Mitgliedsnummer>-1 for a stock without mandates', () => {
    const ref = mandatsreferenzVorschlag(LEERER_BESTAND, '0123', 'BV');
    expect(ref).toBe('BV-0123-1');
    expect(mandatsreferenzPruefen(ref).ok).toBe(true);
  });
});

describe('mandatsreferenzVorschlag: laufende Nummer', () => {
  it('counts up when the first reference of the member is taken', () => {
    const b = mitReferenzen('BV-0123-1');
    expect(mandatsreferenzVorschlag(b, '0123', 'BV')).toBe('BV-0123-2');
  });

  it('takes the smallest free number, not the next after the largest', () => {
    const b = mitReferenzen('BV-0123-2');
    expect(mandatsreferenzVorschlag(b, '0123', 'BV')).toBe('BV-0123-1');
  });

  it('ignores references of other members', () => {
    const b = mitReferenzen('BV-0124-1', 'BV-0123-9');
    expect(mandatsreferenzVorschlag(b, '0123', 'BV')).toBe('BV-0123-1');
  });
});

describe('mandatsreferenzVorschlag: Groß- und Kleinschreibung', () => {
  it('treats a reference differing only in case as taken', () => {
    const b = mitReferenzen('bv-0123-1');
    expect(mandatsreferenzVorschlag(b, '0123', 'BV')).toBe('BV-0123-2');
  });
});

describe('mandatsreferenzVorschlag: Sonderzeichen', () => {
  it('replaces characters that are not allowed by "-" and collapses the runs', () => {
    // space -> "-", "ö" -> "-", runs of "-" become one, ends are trimmed; "." and "/" stay
    const ref = mandatsreferenzVorschlag(LEERER_BESTAND, ' Nr. 12 ö/7 ', 'BV');
    expect(ref).toBe('BV-Nr.-12-/7-1');
    expect(mandatsreferenzPruefen(ref).ok).toBe(true);
  });

  it('leaves out the member part when nothing of it is allowed', () => {
    const ref = mandatsreferenzVorschlag(LEERER_BESTAND, 'äöü', 'BV');
    expect(ref).toBe('BV-1');
    expect(mandatsreferenzPruefen(ref).ok).toBe(true);
  });
});

describe('mandatsreferenzVorschlag: 35-Zeichen-Grenze', () => {
  it('shortens a long member number and keeps the running number whole', () => {
    const ref = mandatsreferenzVorschlag(LEERER_BESTAND, 'X'.repeat(50), 'BV');
    // 35 = "BV-" (3) + 30 member characters + "-1" (2)
    expect(ref).toBe(`BV-${'X'.repeat(30)}-1`);
    expect(ref.length).toBe(35);
    expect(mandatsreferenzPruefen(ref).ok).toBe(true);
  });

  it('keeps a running number of two digits even when the member part is long', () => {
    const lang = 'X'.repeat(30);
    const b = mitReferenzen(`BV-${lang}-1`);
    const ref = mandatsreferenzVorschlag(b, 'X'.repeat(50), 'BV');
    expect(ref).toBe(`BV-${'X'.repeat(30)}-2`);
    expect(ref.length).toBe(35);
    expect(mandatsreferenzPruefen(ref).ok).toBe(true);
  });
});

describe('vereinsKennzeichen', () => {
  it('reads the Kennung of the club object', () => {
    expect(vereinsKennzeichen(mitKennung('VB'))).toBe('VB');
  });

  it('defaults to "BV" without a club object or with an empty Kennung', () => {
    expect(vereinsKennzeichen(LEERER_BESTAND)).toBe('BV');
    expect(vereinsKennzeichen(mitKennung(''))).toBe('BV');
  });
});
