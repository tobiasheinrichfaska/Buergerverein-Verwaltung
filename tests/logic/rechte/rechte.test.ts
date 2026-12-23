import { describe, expect, it } from 'vitest';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';
import { wertAm } from '../../../src/logic/modell/eintraege';
import { LEERER_BESTAND, type Bestand } from '../../../src/logic/modell/typen';
import {
  RechteFehler,
  alleRechte,
  darfRechteVerwalten,
  darfSeiteLesen,
  darfSeiteSchreiben,
  nurWeniger,
  rechteAktiv,
  rechteAlsText,
  rechteAusText,
  rechteSetzen,
  rechteVon,
  type Rechte,
} from '../../../src/logic/rechte/rechte';
import { IMMER_OFFEN, RECHTE_SEITEN, istRechteSeite } from '../../../src/logic/rechte/seiten';

const wer = { am: '2026-11-20T10:00:00', von: 'anna', geraet: 'pc' };
const TAG = '2026-11-20';
let n = 0;
const id = () => `c${++n}`;

const nurLesen = (...seiten: (typeof RECHTE_SEITEN)[number][]): Rechte => ({
  seiten: Object.fromEntries(seiten.map((s) => [s, { lesen: true, schreiben: false }])),
  rechteVerwalten: false,
});

/** Anna creates the rights and gives bert read access to the member list. */
function mitBert(): Bestand {
  return rechteSetzen(LEERER_BESTAND, id(), 'anna', 'bert', nurLesen('mitglieder'), TAG, wer);
}

describe('rights per page', () => {
  it('without a rights object everybody may do everything (today)', () => {
    expect(rechteAktiv(LEERER_BESTAND)).toBe(false);
    expect(darfSeiteLesen(LEERER_BESTAND, 'x', 'einzug', TAG)).toBe(true);
    expect(darfSeiteSchreiben(LEERER_BESTAND, 'x', 'einzug', TAG)).toBe(true);
    expect(darfRechteVerwalten(LEERER_BESTAND, 'x', TAG)).toBe(true);
  });

  it('the first user who creates rights gets all of them; the target only what is given', () => {
    const b = mitBert();
    expect(rechteAktiv(b)).toBe(true);
    expect(rechteVon(b, 'anna', TAG)).toEqual(alleRechte());
    expect(darfSeiteLesen(b, 'bert', 'mitglieder', TAG)).toBe(true);
    expect(darfSeiteSchreiben(b, 'bert', 'mitglieder', TAG)).toBe(false);
    expect(darfSeiteLesen(b, 'bert', 'einzug', TAG)).toBe(false);
    expect(darfRechteVerwalten(b, 'bert', TAG)).toBe(false);
  });

  it('a user without a rights object has no rights once rights exist', () => {
    const b = mitBert();
    expect(darfSeiteLesen(b, 'carla', 'mitglieder', TAG)).toBe(false);
    expect(darfRechteVerwalten(b, 'carla', TAG)).toBe(false);
  });

  it('identifier case does not matter', () => {
    const b = mitBert();
    expect(darfSeiteLesen(b, ' BERT ', 'mitglieder', TAG)).toBe(true);
  });

  it('own data, help and the user page are always open', () => {
    const b = mitBert();
    for (const s of IMMER_OFFEN) {
      expect(darfSeiteLesen(b, 'carla', s, TAG)).toBe(true);
      expect(darfSeiteSchreiben(b, 'carla', s, TAG)).toBe(true);
      expect(RECHTE_SEITEN).not.toContain(s);
    }
  });

  it('writing implies reading', () => {
    const b = rechteSetzen(
      mitBert(),
      id(),
      'anna',
      'bert',
      { seiten: { einzug: { lesen: false, schreiben: true } }, rechteVerwalten: false },
      TAG,
      wer,
    );
    expect(darfSeiteLesen(b, 'bert', 'einzug', TAG)).toBe(true);
    expect(darfSeiteSchreiben(b, 'bert', 'einzug', TAG)).toBe(true);
  });

  it('refuses someone who may not manage rights', () => {
    const b = mitBert();
    expect(() => rechteSetzen(b, id(), 'bert', 'carla', nurLesen('mitglieder'), TAG, wer)).toThrow(
      RechteFehler,
    );
  });

  it('nobody gives themselves more, taking away from oneself is fine', () => {
    let b = mitBert();
    b = rechteSetzen(
      b,
      id(),
      'anna',
      'anna',
      {
        ...alleRechte(),
        seiten: { ...alleRechte().seiten, einzug: { lesen: true, schreiben: false } },
      },
      TAG,
      wer,
    );
    expect(darfSeiteSchreiben(b, 'anna', 'einzug', TAG)).toBe(false);
    expect(() => rechteSetzen(b, id(), 'anna', 'anna', alleRechte(), TAG, wer)).toThrow(
      /selbst keine Rechte geben/,
    );
    b = rechteSetzen(
      b,
      id(),
      'anna',
      'bert',
      { seiten: { einzug: { lesen: true, schreiben: true } }, rechteVerwalten: false },
      TAG,
      wer,
    );
    expect(darfSeiteSchreiben(b, 'bert', 'einzug', TAG)).toBe(true);
  });

  it('the self rule holds for a differently written identifier', () => {
    const b = rechteSetzen(
      mitBert(),
      id(),
      'anna',
      'anna',
      { seiten: {}, rechteVerwalten: true },
      TAG,
      wer,
    );
    expect(() => rechteSetzen(b, id(), 'ANNA', 'anna', alleRechte(), TAG, wer)).toThrow(
      /selbst keine Rechte geben/,
    );
  });

  it('the last manager cannot give up managing', () => {
    const b = mitBert();
    const ohne = { ...alleRechte(), rechteVerwalten: false };
    expect(() => rechteSetzen(b, id(), 'anna', 'anna', ohne, TAG, wer)).toThrow(/Mindestens ein/);
    const zwei = rechteSetzen(b, id(), 'anna', 'bert', alleRechte(), TAG, wer);
    const danach = rechteSetzen(zwei, id(), 'anna', 'anna', ohne, TAG, wer);
    expect(darfRechteVerwalten(danach, 'anna', TAG)).toBe(false);
    expect(darfRechteVerwalten(danach, 'bert', TAG)).toBe(true);
  });

  it('a failed change leaves the stock untouched', () => {
    const b = mitBert();
    const vorher = b.objekte.size;
    expect(() => rechteSetzen(b, id(), 'bert', 'bert', alleRechte(), TAG, wer)).toThrow();
    expect(b.objekte.size).toBe(vorher);
  });

  it('validity from a day: before it the old rights apply', () => {
    let b = mitBert();
    b = rechteSetzen(b, id(), 'anna', 'bert', nurLesen('mitglieder', 'einzug'), '2026-12-01', wer);
    expect(darfSeiteLesen(b, 'bert', 'einzug', '2026-11-30')).toBe(false);
    expect(darfSeiteLesen(b, 'bert', 'einzug', '2026-12-01')).toBe(true);
    expect(darfSeiteLesen(b, 'bert', 'mitglieder', '2026-11-30')).toBe(true);
  });

  it('the history keeps the whole field before and after', () => {
    const b = rechteSetzen(mitBert(), id(), 'anna', 'bert', nurLesen('einzug'), TAG, wer);
    const letzte = b.protokoll.at(-1);
    expect(letzte?.objektId).toBe('rechte:bert');
    expect(letzte?.feld).toBe('seiten');
    expect(letzte?.vorher.length).toBeGreaterThan(0);
  });

  it('an unusable stored value fails closed', () => {
    let b = objektAnlegen(LEERER_BESTAND, 'rechte:anna', 'rechte');
    b = aendern(
      b,
      id(),
      'rechte:anna',
      'seiten',
      [{ wert: 'kaputt', erfasstAm: wer.am, quelle: 'app' }],
      wer,
    );
    expect(rechteAktiv(b)).toBe(true);
    expect(darfSeiteLesen(b, 'anna', 'mitglieder', TAG)).toBe(false);
    expect(darfRechteVerwalten(b, 'anna', TAG)).toBe(false);
  });

  it('unknown pages are never allowed once rights exist', () => {
    expect(darfSeiteLesen(mitBert(), 'anna', 'gibt-es-nicht', TAG)).toBe(false);
  });

  it('text form: round trip and strict reading', () => {
    const r = rechteVon(mitBert(), 'bert', TAG);
    expect(rechteAusText(rechteAlsText(r))).toEqual(r);
    expect(rechteAusText('nope')).toBeUndefined();
    expect(rechteAusText(5)).toBeUndefined();
    expect(rechteAusText('{"v":2,"seiten":{},"rechteVerwalten":false}')).toBeUndefined();
    expect(rechteAusText('{"v":1,"seiten":{"x":"l"},"rechteVerwalten":false}')).toBeUndefined();
    expect(
      rechteAusText('{"v":1,"seiten":{"einzug":"x"},"rechteVerwalten":false}'),
    ).toBeUndefined();
    expect(rechteAusText('{"v":1,"seiten":{"hilfe":"l"},"rechteVerwalten":false}')).toBeUndefined();
    expect(rechteAusText('{"v":1,"seiten":[],"rechteVerwalten":false}')).toBeUndefined();
  });

  it('nurWeniger compares page by page and the special right', () => {
    expect(nurWeniger(alleRechte(), nurLesen('einzug'))).toBe(true);
    expect(nurWeniger(nurLesen('einzug'), alleRechte())).toBe(false);
    expect(nurWeniger(nurLesen('einzug'), nurLesen('mandate'))).toBe(false);
    expect(nurWeniger(nurLesen('einzug'), { seiten: {}, rechteVerwalten: true })).toBe(false);
  });

  it('the page list has the extra tabs and only known pages', () => {
    expect(RECHTE_SEITEN).toEqual(
      expect.arrayContaining(['familien', 'datenschutz', 'ohne-zahlart']),
    );
    expect(RECHTE_SEITEN.every(istRechteSeite)).toBe(true);
    expect(new Set(RECHTE_SEITEN).size).toBe(RECHTE_SEITEN.length);
  });
});

describe('owner decision 4 (MIT-3)', () => {
  it('refuses a first grant that begins in the future', () => {
    expect(() =>
      rechteSetzen(
        LEERER_BESTAND,
        id(),
        'anna',
        'bert',
        nurLesen('mitglieder'),
        '2026-12-01',
        wer,
        TAG,
      ),
    ).toThrow(/ab heute oder früher/);
    // today is fine, and without `heute` nothing is checked
    const b = rechteSetzen(
      LEERER_BESTAND,
      id(),
      'anna',
      'bert',
      nurLesen('mitglieder'),
      TAG,
      wer,
      TAG,
    );
    expect(darfSeiteLesen(b, 'anna', 'einzug', TAG)).toBe(true);
  });

  it('a withdrawal also cancels rights scheduled for later', () => {
    let b = mitBert();
    // scheduled: bert may also read „einzug“ from 2027-01-01
    b = rechteSetzen(
      b,
      id(),
      'anna',
      'bert',
      nurLesen('mitglieder', 'einzug'),
      '2027-01-01',
      wer,
      TAG,
    );
    expect(darfSeiteLesen(b, 'bert', 'einzug', '2027-02-01')).toBe(true);
    // withdrawal today: bert keeps nothing, and the scheduled right does not come back
    b = rechteSetzen(b, id(), 'anna', 'bert', nurLesen(), TAG, wer, TAG);
    expect(darfSeiteLesen(b, 'bert', 'mitglieder', TAG)).toBe(false);
    expect(darfSeiteLesen(b, 'bert', 'einzug', '2027-02-01')).toBe(false);
  });

  it('a change that adds something keeps rights scheduled for later', () => {
    let b = mitBert();
    b = rechteSetzen(
      b,
      id(),
      'anna',
      'bert',
      nurLesen('mitglieder', 'einzug'),
      '2027-01-01',
      wer,
      TAG,
    );
    // adding a right today is no withdrawal
    b = rechteSetzen(b, id(), 'anna', 'bert', nurLesen('mitglieder', 'mandate'), TAG, wer, TAG);
    expect(darfSeiteLesen(b, 'bert', 'mandate', TAG)).toBe(true);
    expect(darfSeiteLesen(b, 'bert', 'einzug', '2027-02-01')).toBe(true);
  });
});

describe('a change dated back keeps what was taken away in between', () => {
  const ohne = (...weg: (typeof RECHTE_SEITEN)[number][]): Rechte => ({
    seiten: Object.fromEntries(
      Object.entries(alleRechte().seiten).filter(([s]) => !weg.includes(s as never)),
    ),
    rechteVerwalten: true,
  });
  /** Anna manages alone since January and gave up „einzug“ on 1 June. */
  const eingeschraenkt = (): Bestand => {
    let b = rechteSetzen(LEERER_BESTAND, id(), 'anna', 'anna', alleRechte(), '2026-01-01', wer);
    b = rechteSetzen(b, id(), 'anna', 'anna', ohne('einzug'), '2026-06-01', wer);
    expect(darfSeiteSchreiben(b, 'anna', 'einzug', TAG)).toBe(false);
    return b;
  };

  it('backdating a removal from oneself does not bring back the later restriction', () => {
    const b = rechteSetzen(
      eingeschraenkt(),
      id(),
      'anna',
      'anna',
      ohne('laeufe'),
      '2026-03-01',
      wer,
    );
    expect(darfSeiteSchreiben(b, 'anna', 'einzug', TAG)).toBe(false);
    expect(darfSeiteSchreiben(b, 'anna', 'laeufe', TAG)).toBe(false);
    expect(darfSeiteSchreiben(b, 'anna', 'einzug', '2026-04-01')).toBe(true);
    expect(darfSeiteSchreiben(b, 'anna', 'laeufe', '2026-04-01')).toBe(false);
  });

  it('a backdated removal from somebody else still takes later grants away', () => {
    let b = rechteSetzen(
      LEERER_BESTAND,
      id(),
      'anna',
      'bert',
      nurLesen('mitglieder'),
      '2026-01-01',
      wer,
    );
    b = rechteSetzen(b, id(), 'anna', 'bert', nurLesen('einzug', 'laeufe'), '2026-11-10', wer);
    b = rechteSetzen(b, id(), 'anna', 'bert', nurLesen(), '2026-11-01', wer);
    expect(darfSeiteLesen(b, 'bert', 'einzug', TAG)).toBe(false);
    expect(darfSeiteLesen(b, 'bert', 'laeufe', TAG)).toBe(false);
  });
});

describe('at least one manager on every later day, too', () => {
  it('refuses to give up managing while the only other one loses it later', () => {
    let b = rechteSetzen(mitBert(), id(), 'anna', 'bert', alleRechte(), TAG, wer);
    const ohne = { ...alleRechte(), rechteVerwalten: false };
    b = rechteSetzen(b, id(), 'anna', 'bert', ohne, '2026-12-01', wer);
    expect(() => rechteSetzen(b, id(), 'anna', 'anna', ohne, TAG, wer)).toThrow(
      /Mindestens ein.*01\.12\.2026/,
    );
    // planned from a day on which nobody else is left
    expect(() => rechteSetzen(b, id(), 'anna', 'anna', ohne, '2027-01-01', wer)).toThrow(
      /Mindestens ein/,
    );
  });
});

describe('a withdrawal keeps the restrictions planned for later', () => {
  const nurVerwalten: Rechte = {
    seiten: { mitglieder: { lesen: true, schreiben: true } },
    rechteVerwalten: true,
  };
  const ohneSicherung = (): Rechte => ({
    seiten: Object.fromEntries(
      Object.entries(alleRechte().seiten).filter(([s]) => s !== 'sicherung'),
    ),
    rechteVerwalten: true,
  });
  /** Anna and x manage; from 2027 x keeps the member page only. */
  const vorgemerkt = (): Bestand => {
    const b = rechteSetzen(LEERER_BESTAND, id(), 'anna', 'x', alleRechte(), TAG, wer, TAG);
    return rechteSetzen(b, id(), 'anna', 'x', nurVerwalten, '2027-01-01', wer, TAG);
  };

  it.each(['x', 'anna'])('when %s takes one more page away today', (akteur) => {
    const b = rechteSetzen(vorgemerkt(), id(), akteur, 'x', ohneSicherung(), TAG, wer, TAG);
    expect(darfSeiteSchreiben(b, 'x', 'sicherung', TAG)).toBe(false);
    expect(darfSeiteSchreiben(b, 'x', 'einzug', TAG)).toBe(true);
    expect(darfSeiteSchreiben(b, 'x', 'einzug', '2027-02-01')).toBe(false);
    expect(rechteVon(b, 'x', '2027-02-01')).toEqual(nurVerwalten);
  });
});

describe('rights given back after a withdrawal stay', () => {
  const JAHR = '2027-01-01';
  const JUNI = '2027-06-01';
  const darf = (b: Bestand, tag: string) => Object.keys(rechteVon(b, 'eva', tag).seiten);
  const setzen = (b: Bestand, r: Rechte, ab: string) =>
    rechteSetzen(b, id(), 'anna', 'eva', r, ab, wer, TAG);
  const start = () => setzen(LEERER_BESTAND, nurLesen('mitglieder'), TAG);

  it.each([TAG, '2026-11-22'])('also past a planned extension, given back on %s', (zurueck) => {
    let b = setzen(start(), nurLesen('mitglieder', 'einzug'), JAHR);
    b = setzen(b, nurLesen(), TAG);
    expect(darf(b, '2027-02-01')).toEqual([]);
    b = setzen(b, nurLesen('mitglieder'), zurueck);
    expect(darf(b, zurueck)).toEqual(['mitglieder']);
    expect(darf(b, '2027-02-01')).toEqual(['mitglieder']);
  });

  it('a planned restriction still applies from its day', () => {
    let b = setzen(start(), nurLesen('mitglieder', 'einzug'), TAG);
    b = setzen(b, nurLesen('mitglieder'), JAHR);
    b = setzen(b, nurLesen('einzug'), TAG);
    b = setzen(b, nurLesen('mitglieder', 'einzug'), '2026-11-22');
    expect(darf(b, '2026-12-31')).toEqual(['mitglieder', 'einzug']);
    expect(darf(b, '2027-02-01')).toEqual([]);
  });

  it('a planned extension after a planned restriction leaves no day without its rights', () => {
    let b = setzen(start(), nurLesen('einzug'), JAHR);
    b = setzen(b, nurLesen('mitglieder', 'einzug'), JUNI);
    b = setzen(b, nurLesen(), TAG);
    const feld = b.objekte.get('rechte:eva')?.felder.seiten;
    for (const tag of [TAG, JAHR, JUNI, '2030-01-01']) {
      expect(darf(b, tag)).toEqual([]);
      expect(wertAm(feld, tag)).not.toBeNull();
    }
  });
});
