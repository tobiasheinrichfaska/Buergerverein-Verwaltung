import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mitgliedAnlegen } from '../../src/logic/modell/mitglied';
import { LEERER_BESTAND, type Bestand } from '../../src/logic/modell/typen';
import type { Vereinsstand } from '../../src/logic/speicher/vereinsstand';
import {
  SPAETER_ERSETZT,
  SPAETER_GESPEICHERT,
  ablegenMitRuecknahme,
  aenderungStarten,
  bautAuf,
} from '../../src/ui/aenderung';

const wer = { am: '2026-11-20T10:00:00', von: 'anna', geraet: 'pc' };
let n = 0;
// „Neues Mitglied“ with invented data: every click creates the member on the stock it is shown
const anlegen = (alt: Bestand) =>
  mitgliedAnlegen(alt, () => `k${++n}`, { nachname: 'Muster', eintritt: '2026-01-01' }, wer)
    .bestand;
const personen = (s: Vereinsstand) =>
  [...s.abbildung.bestand.objekte.keys()].filter((k) => k.startsWith('person:')).length;

/** The provider without React: the stock in memory, a numbered operation per change. */
function anbieter(speichern: (s: Vereinsstand) => Promise<unknown>) {
  let stand = { abbildung: { bestand: LEERER_BESTAND } } as unknown as Vereinsstand;
  let nr = 0;
  let bruch = 0;
  const anzeige = {
    zeigen: (s: Vereinsstand, folgt = true) => {
      stand = s;
      if (!folgt) bruch = nr + 1;
      return ++nr;
    },
    neueste: (x: number) => x === nr,
    enthalten: (x: number) => bruch <= x,
  };
  return {
    aendern: (f: Bestand | ((alt: Bestand) => Bestand)) =>
      aenderungStarten(f, {
        aktuell: stand,
        zu: false,
        ohneSperre: false,
        maschine: undefined,
        melden: () => undefined,
        ablegen: (g, v, folgt) => ablegenMitRuecknahme(g, v, anzeige, speichern, folgt),
      }).fertig,
    stand: () => stand,
  };
}

// NEU-D: „Neues Mitglied“ said „nicht gespeichert“ and kept the inputs; the second click made a second member,
// because the first one was still in memory
describe('a failed write does not stay in memory (NEU-D)', () => {
  it('trying again after a failed write creates the member once', async () => {
    let versuche = 0;
    const a = anbieter(() =>
      ++versuche === 1 ? Promise.reject(new Error('Speicher voll')) : Promise.resolve(),
    );
    await expect(a.aendern(anlegen)).rejects.toThrow('Speicher voll');
    expect(personen(a.stand())).toBe(0);
    await a.aendern(anlegen);
    expect(personen(a.stand())).toBe(1);
  });

  it('keeps a failed change that a later change carries, and says not to repeat it', async () => {
    const offen: { ja: () => void; nein: (e: Error) => void }[] = [];
    const a = anbieter(() => new Promise<void>((ja, nein) => void offen.push({ ja, nein })));
    const erste = a.aendern(anlegen);
    const zweite = a.aendern(anlegen);
    offen[0]?.nein(new Error('Speicher voll'));
    await expect(erste).rejects.toThrow(SPAETER_GESPEICHERT);
    offen[1]?.ja();
    await zweite;
    // the second write is the whole stock: both members, stored once each
    expect(personen(a.stand())).toBe(2);
  });

  it('the provider stores through the rollback', () => {
    const s = readFileSync('src/ui/bestand.tsx', 'utf8');
    expect(s).toContain('ablegenMitRuecknahme(');
  });

  // R5B-4: a page that hands over a stock it built before the failed change was shown replaces it; the
  // error then must not say „wird mitgespeichert … nicht erneut eingeben“
  it('a later stock built without the failed change: the error says to reload and check', async () => {
    const offen: { ja: () => void; nein: (e: Error) => void }[] = [];
    const a = anbieter(() => new Promise<void>((ja, nein) => void offen.push({ ja, nein })));
    const basis = a.stand().abbildung.bestand;
    const erste = a.aendern(anlegen);
    // B was built on the stock without A (an `await` in the page, a second click before the render)
    const zweite = a.aendern(anlegen(basis));
    offen[0]?.nein(new Error('Speicher voll'));
    await expect(erste).rejects.toThrow(SPAETER_ERSETZT);
    await expect(erste).rejects.not.toThrow(SPAETER_GESPEICHERT);
    offen[1]?.ja();
    await zweite;
    expect(personen(a.stand())).toBe(1);
  });

  it('a stock is built on another when it holds its whole log', () => {
    const eins = anlegen(LEERER_BESTAND);
    expect(bautAuf(anlegen(eins), eins)).toBe(true);
    expect(bautAuf(eins, eins)).toBe(true);
    expect(bautAuf(anlegen(LEERER_BESTAND), eins)).toBe(false);
  });

  it('every load or takeover of the provider counts as a break', () => {
    const s = readFileSync('src/ui/bestand.tsx', 'utf8');
    expect(s).not.toContain('++ladung.current;\n    standRef');
    expect(s.match(/\+\+ladung\.current/g)).toHaveLength(1);
    expect(s).toContain('enthalten: (nr) => bruch.current <= nr');
  });
});
