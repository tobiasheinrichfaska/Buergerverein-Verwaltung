// What the app does when another window changes the device: close this window's vault, say so, never go on
// silently, and never answer its own wipe (no double reload).
import { describe, expect, it } from 'vitest';
import { fremdeAenderungAbonnieren, type FremdHinweis } from '../../src/io/fremdaenderung';
import { GesperrtFehler } from '../../src/io/ablage';
import { beiSitzungsende } from '../../src/io/tresor';
import {
  TEST_KENNUNG,
  TEST_PASSPHRASE,
  TEST_RUNDEN,
  testTresor,
  testTresorAn,
} from './tresorHilfe';

const tick = () => new Promise((r) => setTimeout(r, 0));
const warte = async (bedingung: () => boolean) => {
  for (let i = 0; i < 50 && !bedingung(); i++) await tick();
};

const zweiTabs = async () => {
  const a = testTresor();
  await a.zustand();
  const b = testTresorAn(a.env);
  await b.zustand();
  return { a, b };
};

describe('another window changes the device', () => {
  it('a wipe elsewhere: this window closes, the session ends, a notice asks for a reload', async () => {
    const { a, b } = await zweiTabs();
    await b.schreiben('x', 'y');
    const hinweise: FremdHinweis[] = [];
    let ende = 0;
    beiSitzungsende(() => ende++);
    const vorher = ende;
    fremdeAenderungAbonnieren(b, (h) => hinweise.push(h));
    await a.vernichten();
    await warte(() => hinweise.length > 0);
    expect(hinweise).toHaveLength(1);
    expect(hinweise[0]).toMatchObject({
      art: 'startAnew',
      neuLaden: true,
      text: 'Die Daten dieses Geräts wurden in einem anderen Fenster gelöscht – bitte neu laden.',
    });
    expect(ende).toBeGreaterThan(vorher);
    expect(b.offen()).toBe(false);
    await expect(b.schreiben('x', 'z')).rejects.toBeInstanceOf(GesperrtFehler); // no silent work
  });

  it('a change of the users elsewhere: closed, ring read anew, a notice asks to log in again', async () => {
    const { a, b } = await zweiTabs();
    const hinweise: FremdHinweis[] = [];
    fremdeAenderungAbonnieren(b, (h) => hinweise.push(h));
    await a.benutzerHinzufuegen(
      'cem',
      'passphrase-drei',
      { kennung: TEST_KENNUNG, passphrase: TEST_PASSPHRASE },
      TEST_RUNDEN,
    );
    await warte(() => hinweise.length > 0);
    expect(hinweise).toEqual([
      {
        art: 'keys',
        neuLaden: false,
        text: 'Benutzer wurden in einem anderen Fenster geändert – bitte neu anmelden.',
      },
    ]);
    expect(b.offen()).toBe(false);
    expect(await b.benutzer()).toEqual([TEST_KENNUNG, 'cem']); // the new ring is known
    expect(await b.anmelden('cem', 'passphrase-drei')).toBe('ok');
  });

  it('a wipe by this window itself (deadline, block) does not answer itself: no second notice', async () => {
    const { a, b } = await zweiTabs();
    const eigene: FremdHinweis[] = [];
    const fremde: FremdHinweis[] = [];
    fremdeAenderungAbonnieren(a, (h) => eigene.push(h));
    fremdeAenderungAbonnieren(b, (h) => fremde.push(h));
    await a.vernichten();
    await tick();
    await tick();
    expect(eigene).toEqual([]);
    expect(fremde).toHaveLength(1);
  });

  it('after a wipe elsewhere later events (keys) add nothing: one notice, one reload', async () => {
    const { a, b } = await zweiTabs();
    const hinweise: FremdHinweis[] = [];
    fremdeAenderungAbonnieren(b, (h) => hinweise.push(h));
    await a.vernichten();
    await a.einrichten('neu', 'passphrase-neu-1', TEST_RUNDEN);
    await tick();
    await tick();
    expect(hinweise.map((h) => h.art)).toEqual(['startAnew']);
  });
});
