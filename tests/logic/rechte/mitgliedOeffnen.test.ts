import { describe, expect, it } from 'vitest';
import { mitgliederliste } from '../../../src/logic/ansichten/mitgliederliste';
import { LEERER_BESTAND, type Bestand } from '../../../src/logic/modell/typen';
import {
  MITGLIED_SEITE,
  darfMitgliedOeffnen,
  mitgliedOeffnen,
  offenesMitglied,
} from '../../../src/logic/rechte/mitgliedOeffnen';
import { rechteSetzen, type Rechte } from '../../../src/logic/rechte/rechte';
import { vorlageAnwenden } from '../../../src/logic/rechte/vorlagen';
import { beispielAbbildung } from '../speicher/beispielstand';

// UI-2 (owner decision 2026-11-28): whoever has „Rückstände“ or „Ohne Zahlart“ but may not read
// „Mitglieder“ must not open the member detail (with bank data) from anywhere. One check for every path.
const wer = { am: '2026-11-28T10:00:00', von: 'anna', geraet: 'pc' };
const TAG = '2026-11-28';

/** Carl may write „Rückstände“, „Ohne Zahlart“ and „Mandate“, but has no right on „Mitglieder“. */
const OHNE_MITGLIEDER: Rechte = {
  seiten: {
    rueckstaende: { lesen: true, schreiben: true },
    'ohne-zahlart': { lesen: true, schreiben: true },
    mandate: { lesen: true, schreiben: true },
    einzug: { lesen: true, schreiben: true },
  },
  rechteVerwalten: false,
};

const { bestand: beispiel } = beispielAbbildung();
const person = mitgliederliste(beispiel, TAG)[0]?.personId ?? '';

function mitRechten(b: Bestand): Bestand {
  const c = rechteSetzen(b, 'r1', 'anna', 'carl', OHNE_MITGLIEDER, TAG, wer);
  return vorlageAnwenden(c, 'r2', 'anna', 'bert', 'kassenwart', TAG, wer);
}

describe('opening a member needs the read right of „Mitglieder“ (UI-2)', () => {
  it('the detail belongs to the page „Mitglieder“', () => {
    expect(MITGLIED_SEITE).toBe('mitglieder');
  });

  it('without any rights object everybody may open a member (first start)', () => {
    expect(darfMitgliedOeffnen(LEERER_BESTAND, 'carl', TAG)).toBe(true);
    expect(mitgliedOeffnen(beispiel, 'carl', person, TAG).art).toBe('ok');
  });

  it('„Rückstände“ and „Ohne Zahlart“ without „Mitglieder“ are refused, no detail is built', () => {
    const b = mitRechten(beispiel);
    expect(darfMitgliedOeffnen(b, 'carl', TAG)).toBe(false);
    const r = mitgliedOeffnen(b, 'carl', person, TAG);
    expect(r).toEqual({ art: 'kein-recht' });
    expect('detail' in r).toBe(false);
  });

  it('the refusal comes before „not found“ (no hint whether an id exists)', () => {
    const b = mitRechten(beispiel);
    expect(mitgliedOeffnen(b, 'carl', 'gibt-es-nicht', TAG).art).toBe('kein-recht');
    expect(mitgliedOeffnen(b, 'anna', 'gibt-es-nicht', TAG).art).toBe('nicht-gefunden');
  });

  it('reading „Mitglieder“ is enough (template „Kassenwart“: Mitglieder read only)', () => {
    const b = mitRechten(beispiel);
    expect(darfMitgliedOeffnen(b, 'bert', TAG)).toBe(true);
    const r = mitgliedOeffnen(b, 'bert', person, TAG);
    expect(r.art).toBe('ok');
    if (r.art === 'ok') expect(r.detail.personId).toBe(person);
  });

  it('a user without any rights object of his own is refused once rights exist', () => {
    expect(darfMitgliedOeffnen(mitRechten(beispiel), 'dora', TAG)).toBe(false);
  });

  it('rights valid only from a later day do not open a member today', () => {
    const b = rechteSetzen(
      beispiel,
      'r1',
      'anna',
      'carl',
      { seiten: { mitglieder: { lesen: true, schreiben: false } }, rechteVerwalten: false },
      '2026-12-01',
      wer,
    );
    expect(darfMitgliedOeffnen(b, 'carl', TAG)).toBe(false);
    expect(darfMitgliedOeffnen(b, 'carl', '2026-12-01')).toBe(true);
  });

  it('a remembered open member is dropped when the right is missing (state kept by a page)', () => {
    const b = mitRechten(beispiel);
    expect(offenesMitglied(b, 'carl', TAG, person)).toBeUndefined();
    expect(offenesMitglied(b, 'bert', TAG, person)).toBe(person);
    expect(offenesMitglied(b, 'bert', TAG, undefined)).toBeUndefined();
  });
});
