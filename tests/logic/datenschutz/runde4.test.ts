// Audit round 4 „Rest“ (2026-11-28): payers in the access report, people without a participation and
// documents moved to another person (MIT-11, MIT-14, MIT-16); invented data.
import { describe, expect, it } from 'vitest';
import { auskunftErstellen } from '../../../src/logic/datenschutz/auskunft';
import {
  personAnonymisieren,
  personenOhneTeilnahme,
} from '../../../src/logic/datenschutz/loeschen';
import { dokumentZuordnen } from '../../../src/logic/dokumente/dokumente';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';
import { wertAm } from '../../../src/logic/modell/eintraege';
import { mitgliedAnlegen } from '../../../src/logic/modell/mitglied';
import { personenZusammenfuehren } from '../../../src/logic/modell/zusammenfuehren';
import { LEERER_BESTAND, type Bestand } from '../../../src/logic/modell/typen';

const wer = { am: '2026-11-28T10:00:00', von: 'anna', geraet: 'pc' };
const TAG = '2026-11-28';
const e = (wert: string) => [{ wert, erfasstAm: '2026-01-01T00:00:00', quelle: 'app' as const }];

/** Member Gerd Linde (membership paid by Hanna Ulme, who takes part in none), a person Ida Pappel. */
function stand() {
  let n = 0;
  const neu = () => `r${++n}`;
  const m = mitgliedAnlegen(
    LEERER_BESTAND,
    neu,
    { nachname: 'Linde', vorname: 'Gerd', eintritt: '2020-01-01' },
    wer,
  );
  let b: Bestand = m.bestand;
  for (const [id, vor, nach] of [
    ['person:hanna', 'Hanna', 'Ulme'],
    ['person:ida', 'Ida', 'Pappel'],
  ] as const) {
    b = objektAnlegen(b, id, 'person');
    b = aendern(b, `${id}-v`, id, 'vorname', e(vor), wer);
    b = aendern(b, `${id}-n`, id, 'nachname', e(nach), wer);
  }
  b = aendern(
    b,
    'zahler',
    m.mitgliedschaftId,
    'zahlerPersonId',
    [{ wert: 'person:hanna', gueltigAb: '2021-01-01', erfasstAm: wer.am, quelle: 'app' }],
    wer,
  );
  b = objektAnlegen(b, 'mahnung:1', 'mahnung', { mitgliedschaftId: m.mitgliedschaftId });
  b = aendern(b, 'mahnung-d', 'mahnung:1', 'datum', e('2026-03-01'), wer);
  return { b, neu, m };
}

describe('MIT-11: the access report of a payer', () => {
  it('names the membership the person only pays, and the dunning record with its history', () => {
    const { b, m } = stand();
    const a = auskunftErstellen(b, 'person:hanna', TAG).daten;
    expect(a.mitgliedschaften.map((x) => x.id)).toEqual([m.mitgliedschaftId]);
    expect(a.mahnungen.map((x) => x.id)).toEqual(['mahnung:1']);
    expect(a.verlauf.some((v) => v.feld === 'datum' && v.objekt.startsWith('Mahnung'))).toBe(true);
  });

  it('R5A-4: a former payer gets nothing of the payer after them (interim until the owner decides)', () => {
    const s = stand();
    let b = aendern(
      s.b,
      'zahler-2',
      s.m.mitgliedschaftId,
      'zahlerPersonId',
      [
        {
          wert: 'person:hanna',
          gueltigAb: '2021-01-01',
          gueltigBis: '2024-12-31',
          erfasstAm: wer.am,
          quelle: 'app',
        },
        { wert: 'person:ida', gueltigAb: '2025-01-01', erfasstAm: wer.am, quelle: 'app' },
      ],
      wer,
    );
    b = objektAnlegen(b, 'bank:ida', 'bankverbindung', { personId: 'person:ida' });
    b = objektAnlegen(b, 'mandat:ida', 'mandat', {
      mitgliedschaftId: s.m.mitgliedschaftId,
      bankverbindungId: 'bank:ida',
    });
    b = aendern(b, 'mandat-r', 'mandat:ida', 'referenz', e('IDA-0001'), wer);
    b = objektAnlegen(b, 'buchung:ida', 'kontobuchung', { mitgliedschaftId: s.m.mitgliedschaftId });
    b = aendern(b, 'buchung-t', 'buchung:ida', 'text', e('Zahlung 2026'), wer);
    const a = auskunftErstellen(b, 'person:hanna', TAG).daten;
    expect(a.mitgliedschaften).toEqual([]);
    expect(a.mandate).toEqual([]);
    expect(a.mahnungen).toEqual([]);
    expect(a.kontobuchungen).toEqual([]);
    expect(JSON.stringify(a)).not.toContain('person:ida');
    // her own mandate on her own account is still hers
    const eigene = objektAnlegen(b, 'bank:hanna', 'bankverbindung', { personId: 'person:hanna' });
    const mitMandat = objektAnlegen(eigene, 'mandat:hanna', 'mandat', {
      mitgliedschaftId: s.m.mitgliedschaftId,
      bankverbindungId: 'bank:hanna',
    });
    expect(
      auskunftErstellen(mitMandat, 'person:hanna', TAG).daten.mandate.map((x) => x.id),
    ).toEqual(['mandat:hanna']);
  });

  it('a participant who also pays is listed with the membership once', () => {
    const { b, m } = stand();
    const a = auskunftErstellen(b, m.personId, TAG).daten;
    expect(a.mitgliedschaften.map((x) => x.id)).toEqual([m.mitgliedschaftId]);
  });
});

describe('MIT-14: people without a participation are listed apart', () => {
  it('a payer and a person without any reference, each with a reason; members are not listed', () => {
    const { b } = stand();
    expect(personenOhneTeilnahme(b, TAG)).toEqual([
      { personId: 'person:hanna', name: 'Hanna Ulme', gruende: ['Zahler einer Mitgliedschaft'] },
      {
        personId: 'person:ida',
        name: 'Ida Pappel',
        gruende: ['ohne Bezug zu einer Mitgliedschaft'],
      },
    ]);
  });
});

describe('MIT-16: a document moved to another person belongs to that person', () => {
  function mitDokument() {
    const s = stand();
    let b = objektAnlegen(s.b, 'dokument:1', 'dokument', { personId: s.m.personId });
    b = aendern(b, 'dok-n', 'dokument:1', 'name', e('Beitrittserklärung Ida'), wer);
    b = dokumentZuordnen(b, s.neu, 'dokument:1', { personId: 'person:ida' }, wer);
    return { ...s, b };
  }

  it('the access report lists it for the new person, not for the first one', () => {
    const { b, m } = mitDokument();
    expect(auskunftErstellen(b, 'person:ida', TAG).daten.dokumente.map((x) => x.id)).toEqual([
      'dokument:1',
    ]);
    expect(auskunftErstellen(b, m.personId, TAG).daten.dokumente).toEqual([]);
  });

  it('anonymising the new person clears its name', () => {
    const { b, neu } = mitDokument();
    const r = personAnonymisieren(b, neu, 'person:ida', wer);
    expect(wertAm(r.bestand.objekte.get('dokument:1')?.felder.name, TAG)).toBeNull();
  });

  it('merging the new person copies it to the kept person', () => {
    const { b, neu } = mitDokument();
    const r = personenZusammenfuehren(b, neu, 'person:hanna', 'person:ida', wer);
    expect(r.kopien.filter((k) => k.quelle === 'dokument:1')).toHaveLength(1);
    const kopie = r.kopien.find((k) => k.quelle === 'dokument:1')?.neu ?? '';
    expect(
      auskunftErstellen(r.bestand, 'person:hanna', TAG).daten.dokumente.map((x) => x.id),
    ).toContain(kopie);
  });
});
