// A membership with a future entry day is not active before that day. The app stores `eintritt` as valid
// from the entry day, so on an earlier day no entry applies; that must not read as „entry unknown“.
import { describe, expect, it } from 'vitest';
import { mitgliedschaftAktivAm } from '../../../src/logic/ansichten/beitragsarten';
import { ohneZahlartListe } from '../../../src/logic/ansichten/ohneZahlart';
import { laufVorschau } from '../../../src/logic/beitraege/lauf';
import { einziehbarAm, einzugAusBestand } from '../../../src/logic/lastschrift/einzug';
import { beitragsartAnlegen, beitragszuordnungAnlegen } from '../../../src/logic/modell/beitraege';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';
import { abtrennen, angehoerigenAufnehmen } from '../../../src/logic/modell/familie';
import { mitgliedAnlegen } from '../../../src/logic/modell/mitglied';
import { LEERER_BESTAND, type Bestand } from '../../../src/logic/modell/typen';

const wer = { am: '2026-12-23T10:00:00', von: 'anna', geraet: 'pc' };
let n = 0;
const neu = () => `t${++n}`;

function mitBeitrag(eintritt: string) {
  const m = mitgliedAnlegen(LEERER_BESTAND, neu, { nachname: 'Neu', eintritt }, wer);
  const art = beitragsartAnlegen(
    m.bestand,
    neu,
    { code: 'E', bezeichnung: 'Einzel', familie: false, betrag: 30, ab: '2020-01-01' },
    wer,
  );
  const z = beitragszuordnungAnlegen(
    art.bestand,
    neu,
    {
      mitgliedschaftId: m.mitgliedschaftId,
      beitragsartId: art.id,
      zahlweise: 'j',
      status: 'a',
      seit: wer.am.slice(0, 10),
    },
    wer,
  );
  return { b: z.bestand, mid: m.mitgliedschaftId };
}

describe('a future entry day', () => {
  const { b, mid } = mitBeitrag('2027-03-01');

  it('makes the membership active from that day only', () => {
    expect(mitgliedschaftAktivAm(b, mid, '2026-12-23')).toBe(false);
    expect(mitgliedschaftAktivAm(b, mid, '2027-01-01')).toBe(false);
    expect(mitgliedschaftAktivAm(b, mid, '2027-03-01')).toBe(true);
  });

  it('charges nothing due before the entry and does not concern the collection yet', () => {
    const v = laufVorschau(b, { jahr: 2027, zeitraum: 'jahr', stichtag: '2027-01-01' });
    expect(v.zeilen).toHaveLength(0);
    const einzug = einzugAusBestand(b, '2026-12-23', {
      glaeubiger: { name: 'V', iban: 'DE89370400440532013000', glaeubigerId: 'DE98ZZZ09999999999' },
    });
    expect(einzug.ausgeschlossen.filter((a) => a.mitgliedschaftId === mid)).toEqual([]);
    expect(ohneZahlartListe(b, '2026-12-23')).toEqual([]);
    expect(ohneZahlartListe(b, '2027-03-01')).toHaveLength(1);
    const mitZahlart = aendern(
      b,
      neu(),
      mid,
      'zahlart',
      [{ wert: 's', erfasstAm: wer.am, quelle: 'app' }],
      wer,
    );
    expect(einziehbarAm(mitZahlart, mid, '2026-12-23')).toBe(false);
  });

  it('counts the same for a dependant who splits off later', () => {
    const f = mitBeitrag('2020-01-01');
    const kind = objektAnlegen(f.b, 'person:kind', 'person');
    const a = angehoerigenAufnehmen(
      kind,
      neu,
      { mitgliedschaftId: f.mid, personId: 'person:kind', rolle: 'kind', ab: '2020-01-01' },
      wer,
    );
    const teilnahme = [...a.objekte.values()].find((o) => o.bezug.personId === 'person:kind');
    const t = abtrennen(a, neu, teilnahme?.id ?? '', '2027-03-01', wer);
    const eigene = t.neu.mitgliedschaftId;
    expect(mitgliedschaftAktivAm(t.bestand, eigene, '2027-01-01')).toBe(false);
    expect(mitgliedschaftAktivAm(t.bestand, eigene, '2027-03-01')).toBe(true);
  });

  it('leaves a membership without an entry day active', () => {
    const ohne: Bestand = objektAnlegen(LEERER_BESTAND, 'm', 'mitgliedschaft');
    expect(mitgliedschaftAktivAm(ohne, 'm', '2000-01-01')).toBe(true);
  });
});
