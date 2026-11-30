import { describe, expect, it } from 'vitest';
import {
  BestandFehler,
  aendern,
  darf,
  objektAnlegen,
  offeneVorschlaege,
  standAm,
  vorschlagBestaetigen,
  vorschlagEinreichen,
  vorschlagPruefen,
  vorschlagVerwerfen,
} from '../../../src/logic/modell/bestand';
import { EintragFehler, eintragAm, wertAm } from '../../../src/logic/modell/eintraege';
import { LEERER_BESTAND, type Eintrag } from '../../../src/logic/modell/typen';

const e = (wert: string, extra: Partial<Eintrag> = {}): Eintrag => ({
  wert,
  erfasstAm: '2026-01-01T10:00:00',
  quelle: 'app',
  ...extra,
});

describe('entries with validity', () => {
  const ort = [
    e('Altstadt', { quelle: 'spg-stand' }),
    e('Neustadt', { gueltigAb: '2026-03-01' }),
    e('Ferienort', { gueltigAb: '2026-07-01', gueltigBis: '2026-07-31' }),
  ];

  it('the value on a day: the latest known start that covers it', () => {
    expect(wertAm(ort, '2026-02-28')).toBe('Altstadt');
    expect(wertAm(ort, '2026-03-01')).toBe('Neustadt');
    expect(wertAm(ort, '2026-07-15')).toBe('Ferienort');
    expect(wertAm(ort, '2026-08-01')).toBe('Neustadt');
  });

  it('nothing applies → null; a tie goes to the entry made last', () => {
    expect(wertAm([e('x', { gueltigAb: '2027-01-01' })], '2026-01-01')).toBeNull();
    expect(wertAm(undefined, '2026-01-01')).toBeNull();
    const zwei = [
      e('erst', { erfasstAm: '2026-01-02T00:00:00' }),
      e('dann', { erfasstAm: '2026-01-03T00:00:00' }),
    ];
    expect(eintragAm(zwei, '2026-05-05')?.wert).toBe('dann');
  });
});

describe('changes and proposals', () => {
  const wer = { am: '2026-02-01T09:00:00', von: 'kassierer', geraet: 'pc-1' };
  let b = objektAnlegen(LEERER_BESTAND, 'p1', 'person');
  b = aendern(b, 'a1', 'p1', 'nachname', [e('Muster')], wer);

  it('a change keeps the whole field before and after', () => {
    const neu = aendern(
      b,
      'a2',
      'p1',
      'nachname',
      [e('Muster'), e('Beispiel', { gueltigAb: '2026-06-01' })],
      wer,
    );
    const a = neu.protokoll.at(-1);
    expect(a?.vorher).toEqual([e('Muster')]);
    expect(a?.nachher).toHaveLength(2);
    expect(a?.status).toBe('angewendet');
    expect(standAm(neu, '2026-07-01').get('p1')?.werte.nachname).toBe('Beispiel');
    expect(standAm(neu, '2026-05-01').get('p1')?.werte.nachname).toBe('Muster');
    // the old stock is untouched
    expect(standAm(b, '2026-07-01').get('p1')?.werte.nachname).toBe('Muster');
  });

  it('refuses unknown objects, doubled ids and impossible validities', () => {
    expect(() => aendern(b, 'x', 'p9', 'nachname', [], wer)).toThrow(BestandFehler);
    expect(() => objektAnlegen(b, 'p1', 'person')).toThrow(BestandFehler);
    expect(() =>
      aendern(
        b,
        'x',
        'p1',
        'nachname',
        [e('X', { gueltigAb: '2026-05-01', gueltigBis: '2026-04-01' })],
        wer,
      ),
    ).toThrow(EintragFehler);
    expect(() =>
      aendern(b, 'x', 'p1', 'nachname', [e('X', { gueltigAb: '1.5.2026' })], wer),
    ).toThrow(EintragFehler);
  });

  it('a proposal changes nothing until confirmed', () => {
    const v = vorschlagEinreichen(b, 'v1', 'p1', 'nachname', [e('Muster')], [e('Mustermann')], {
      am: '2026-02-02T08:00:00',
      von: 'schriftfuehrer',
      geraet: 'tablet',
    });
    expect(standAm(v, '2026-03-01').get('p1')?.werte.nachname).toBe('Muster');
    expect(offeneVorschlaege(v).map((a) => a.id)).toEqual(['v1']);
    expect(vorschlagPruefen(v, 'v1').inzwischenGeaendert).toBe(false);
  });

  it('confirming as proposed or edited: a new change, the author kept, the proposal decided', () => {
    const v = vorschlagEinreichen(b, 'v1', 'p1', 'nachname', [e('Muster')], [e('Mustermann')], {
      am: '2026-02-02T08:00:00',
      von: 'schriftfuehrer',
      geraet: 'tablet',
    });
    const ok = vorschlagBestaetigen(
      v,
      'v1',
      'a9',
      { am: '2026-02-03T08:00:00', von: 'kassierer' },
      [e('Mustermann-Beispiel')],
    );
    expect(standAm(ok, '2026-03-01').get('p1')?.werte.nachname).toBe('Mustermann-Beispiel');
    const neu = ok.protokoll.at(-1);
    expect(neu).toMatchObject({
      id: 'a9',
      vorschlagId: 'v1',
      erfasstVon: 'schriftfuehrer',
      entschiedenVon: 'kassierer',
      geraet: 'tablet',
      status: 'angewendet',
    });
    expect(neu?.vorher).toEqual([e('Muster')]);
    expect(ok.protokoll.find((a) => a.id === 'v1')?.status).toBe('uebernommen');
    expect(offeneVorschlaege(ok)).toEqual([]);
    expect(() => vorschlagBestaetigen(ok, 'v1', 'a10', wer)).toThrow(/schon entschieden/);
  });

  it('a proposal whose field changed meanwhile is shown as such; refusing keeps it in the log', () => {
    let v = vorschlagEinreichen(b, 'v1', 'p1', 'nachname', [e('Muster')], [e('Mustermann')], wer);
    v = aendern(v, 'a2', 'p1', 'nachname', [e('Muster-Neu')], wer);
    const p = vorschlagPruefen(v, 'v1');
    expect(p.inzwischenGeaendert).toBe(true);
    expect(p.jetzt).toEqual([e('Muster-Neu')]);
    const weg = vorschlagVerwerfen(v, 'v1', { am: '2026-02-05T00:00:00', von: 'kassierer' });
    expect(weg.protokoll.find((a) => a.id === 'v1')).toMatchObject({
      status: 'verworfen',
      entschiedenVon: 'kassierer',
    });
    expect(standAm(weg, '2026-03-01').get('p1')?.werte.nachname).toBe('Muster-Neu');
  });

  it('permissions: everyone may do everything for now', () => {
    expect(darf('jeder', 'lastschrift.erzeugen')).toBe(true);
  });
});
