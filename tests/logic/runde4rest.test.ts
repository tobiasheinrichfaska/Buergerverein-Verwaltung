// Regressions for the audit round 4 „Rest“ findings (2026-11-28); all data invented.
import { describe, expect, it } from 'vitest';
import { saldoCent } from '../../src/logic/ansichten/mitgliedDetail';
import { mitgliederliste } from '../../src/logic/ansichten/mitgliederliste';
import { auswertungAusfuehren } from '../../src/logic/auswertung/ausfuehren';
import { endenAm } from '../../src/logic/modell/bearbeiten';
import { aendern, objektAnlegen } from '../../src/logic/modell/bestand';
import { anschriftAnlegen, mitgliedAnlegen } from '../../src/logic/modell/mitglied';
import { LEERER_BESTAND, type Bestand } from '../../src/logic/modell/typen';

const wer = { am: '2026-11-28T10:00:00', von: 'anna', geraet: 'pc' };
const zaehler = () => {
  let n = 0;
  return () => `k${++n}`;
};

/** Ends every field of an object on a day (the address „beendet“). */
function beenden(b: Bestand, neu: () => string, id: string, bis: string): Bestand {
  let r = b;
  for (const [feld, eintraege] of Object.entries(r.objekte.get(id)?.felder ?? {}))
    r = aendern(r, `e-${neu()}`, id, feld, endenAm(eintraege, bis, wer), wer);
  return r;
}

describe('MIT-5: only a main address valid on the day counts', () => {
  const neu = zaehler();
  const m = mitgliedAnlegen(
    LEERER_BESTAND,
    neu,
    {
      nachname: 'Ahorn',
      vorname: 'Berta',
      eintritt: '2020-01-01',
      anschrift: { strasse: 'Altweg', hausnummer: '1', plz: '99991', ort: 'Altstadt' },
    },
    wer,
  );
  const alt = [...m.bestand.objekte.values()].find((o) => o.art === 'anschrift')?.id ?? '';
  const zwei = anschriftAnlegen(
    m.bestand,
    neu,
    m.personId,
    'haupt',
    { strasse: 'Neuweg', hausnummer: '2', plz: '99993', ort: 'Neustadt' },
    wer,
  );
  const definition = {
    name: 'Versand',
    quelle: 'mitglieder' as const,
    spalten: [{ id: 'strasse' }, { id: 'ort' }],
  };

  it('the first address ended: evaluation and list both take the new one', () => {
    const b = beenden(zwei.bestand, neu, alt, '2026-06-30');
    const t = auswertungAusfuehren(b, definition, '2026-07-01');
    expect(t.zeilen).toEqual([['Neuweg 2', 'Neustadt']]);
    expect(mitgliederliste(b, '2026-07-01')[0]?.ort).toBe('Neustadt');
  });

  it('the second address ended: the list takes the first one again', () => {
    const b = beenden(zwei.bestand, neu, zwei.id, '2026-06-30');
    expect(mitgliederliste(b, '2026-07-01')[0]?.ort).toBe('Altstadt');
    expect(auswertungAusfuehren(b, definition, '2026-07-01').zeilen).toEqual([
      ['Altweg 1', 'Altstadt'],
    ]);
  });
});

/** A booking on a membership (as a run or a payment writes it: no `personId`). */
function buchung(
  b: Bestand,
  id: string,
  bezug: Record<string, string>,
  art: string,
  cent: number,
  datum: string,
): Bestand {
  const e = (wert: string | number) => [{ wert, erfasstAm: wer.am, quelle: 'app' as const }];
  let r = objektAnlegen(b, id, 'kontobuchung', bezug);
  r = aendern(r, `${id}-a`, id, 'art', e(art), wer);
  r = aendern(r, `${id}-b`, id, 'betragCent', e(cent), wer);
  return aendern(r, `${id}-d`, id, 'datum', e(datum), wer);
}

describe('MIT-6 and MIT-13: bookings in the evaluations', () => {
  const neu = zaehler();
  const m = mitgliedAnlegen(
    LEERER_BESTAND,
    neu,
    { nachname: 'Birke', vorname: 'Carl', eintritt: '2020-01-01', mitgliedsnummer: '0042' },
    wer,
  );
  const mid = m.mitgliedschaftId;

  it('a fee row of the membership names its number and head (MIT-6)', () => {
    const b = buchung(
      m.bestand,
      'kontobuchung:s1',
      { mitgliedschaftId: mid },
      'soll',
      3000,
      '2026-01-15',
    );
    const t = auswertungAusfuehren(
      b,
      { name: 'B', quelle: 'buchungen', spalten: [{ id: 'nummer' }, { id: 'name' }] },
      '2026-06-01',
    );
    expect(t.zeilen).toEqual([['0042', 'Birke, Carl']]);
  });

  it('two reversals of one payment, the first after the day: the balance equals the detail (MIT-13)', () => {
    let b = buchung(
      m.bestand,
      'kontobuchung:s',
      { mitgliedschaftId: mid },
      'soll',
      3000,
      '2026-01-15',
    );
    b = buchung(b, 'kontobuchung:z', { mitgliedschaftId: mid }, 'zahlung', 3000, '2026-02-01');
    b = buchung(
      b,
      'kontobuchung:x1',
      { mitgliedschaftId: mid, stornoVon: 'kontobuchung:z' },
      'soll',
      3000,
      '2026-08-01',
    );
    b = buchung(
      b,
      'kontobuchung:x2',
      { mitgliedschaftId: mid, stornoVon: 'kontobuchung:z' },
      'soll',
      3000,
      '2026-05-01',
    );
    const tag = '2026-06-01';
    const detail = saldoCent(
      [...b.objekte.values()].filter((o) => o.art === 'kontobuchung'),
      tag,
    );
    expect(detail).toBe(3000);
    const t = auswertungAusfuehren(
      b,
      { name: 'S', quelle: 'mitglieder', spalten: [{ id: 'saldo' }] },
      tag,
    );
    expect(t.zeilen).toEqual([[detail]]);
  });
});
