import { describe, expect, it } from 'vitest';
import { mitgliedDetail, saldoCent } from '../../../src/logic/ansichten/mitgliedDetail';
import { mitgliederliste } from '../../../src/logic/ansichten/mitgliederliste';
import { artenAm, dokumentAblegen, dokumentZuordnen } from '../../../src/logic/dokumente/dokumente';
import { aendern } from '../../../src/logic/modell/bestand';
import { neuerWertAb } from '../../../src/logic/modell/bearbeiten';
import type { Eintrag, Objekt, Wert } from '../../../src/logic/modell/typen';
import { beispielAbbildung } from '../speicher/beispielstand';

const { bestand } = beispielAbbildung();
const tag = '2026-11-19';
const liste = mitgliederliste(bestand, tag);
const wer = { am: '2026-11-19T12:00:00', von: 'anna' };

const feld = (wert: Wert, ab?: string): Eintrag[] => [
  { wert, erfasstAm: '2026-01-01T00:00:00', quelle: 'app', ...(ab ? { gueltigAb: ab } : {}) },
];

function buchung(id: string, art: string, cent: number, datum: string, stornoVon?: string): Objekt {
  return {
    id,
    art: 'kontobuchung',
    bezug: stornoVon !== undefined ? { stornoVon } : {},
    felder: { art: feld(art), betragCent: feld(cent), datum: feld(datum) },
  };
}

describe('member detail, second round', () => {
  it('a document moved to another person shows there and no longer at the old one', () => {
    const quelle = liste[0];
    const ziel = liste[1];
    if (!quelle || !ziel) throw new Error('the example has fewer than two members');
    let n = 0;
    const neu = () => `test-${++n}`;
    const angelegt = dokumentAblegen(
      bestand,
      neu,
      {
        name: 'Testdokument',
        art: artenAm(bestand, tag)[0] ?? 'Sonstiges',
        datum: tag,
        personId: quelle.personId,
        kennung: 'a'.repeat(64),
        groesse: 10,
        medientyp: 'application/pdf',
      },
      wer,
    );
    const dokId = angelegt.id;
    expect(
      mitgliedDetail(angelegt.bestand, quelle.personId, tag)?.dokumente.map((d) => d.id),
    ).toContain(dokId);
    const umgehaengt = dokumentZuordnen(
      angelegt.bestand,
      neu,
      dokId,
      { personId: ziel.personId },
      wer,
    );
    expect(
      mitgliedDetail(umgehaengt, quelle.personId, tag)?.dokumente.map((d) => d.id),
    ).not.toContain(dokId);
    expect(mitgliedDetail(umgehaengt, ziel.personId, tag)?.dokumente.map((d) => d.id)).toContain(
      dokId,
    );
  });

  it('two reversals of one payment count once, also when the first lies after the day', () => {
    // fee 1000, payment 1000 (reversed twice: once dated after the day, once before)
    const buchungen = [
      buchung('s1', 'soll', 1000, '2026-12-01', 'p'),
      buchung('s2', 'soll', 1000, '2026-11-10', 'p'),
      buchung('p', 'zahlung', 1000, '2026-11-02'),
      buchung('b1', 'soll', 1000, '2026-11-01'),
    ];
    // fee 1000 - payment 1000 + the one reversal that counts 1000
    expect(saldoCent(buchungen, tag)).toBe(1000);
  });

  it('two reversals both before the day still count once', () => {
    const buchungen = [
      buchung('s1', 'soll', 1000, '2026-11-10', 'p'),
      buchung('s2', 'soll', 1000, '2026-11-11', 'p'),
      buchung('p', 'zahlung', 1000, '2026-11-02'),
      buchung('b1', 'soll', 1000, '2026-11-01'),
    ];
    expect(saldoCent(buchungen, tag)).toBe(1000);
  });

  it('a change to a booking of the membership appears in the history', () => {
    const m = liste
      .map((z) => mitgliedDetail(bestand, z.personId, tag))
      .flatMap((d) => d?.mitgliedschaften ?? [])
      .find((x) => x.buchungen.length > 0);
    const buchungId = m?.buchungen[0]?.id ?? '';
    const personId = m?.teilnehmer.find((t) => t.ich)?.personId ?? '';
    expect(buchungId).not.toBe('');
    const obj = bestand.objekte.get(buchungId);
    const neu = aendern(
      bestand,
      'test-buchung',
      buchungId,
      'betragCent',
      neuerWertAb(obj?.felder.betragCent ?? [], 999, '2026-12-01', wer),
      wer,
    );
    const d = mitgliedDetail(neu, personId, '2026-12-05');
    expect(d?.verlauf.map((a) => a.objektId)).toContain(buchungId);
  });
});
