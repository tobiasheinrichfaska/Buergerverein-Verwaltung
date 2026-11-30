import { describe, expect, it } from 'vitest';
import {
  anlegen,
  anmelden,
  einrichten,
  passphraseAendern,
  type Benutzerliste,
} from '../../../src/logic/benutzer/benutzer';

const PASS = 'Sommerwiese 2026';

async function mitErstem(): Promise<Benutzerliste> {
  const r = await einrichten([], 'Anna', 'Anna Muster', PASS);
  if (!r.ok) throw new Error(r.fehler);
  return r.liste;
}

describe('users', () => {
  it('setup creates the first user, identifier normalised, no plain passphrase kept', async () => {
    const liste = await mitErstem();
    expect(liste).toHaveLength(1);
    expect(liste[0]?.kennung).toBe('anna');
    expect(JSON.stringify(liste)).not.toContain(PASS);
  });
  it('setup refused with weak passphrase and once a user exists', async () => {
    expect((await einrichten([], 'anna', 'Anna', 'kurz')).ok).toBe(false);
    expect((await einrichten(await mitErstem(), 'bert', 'Bert', PASS)).ok).toBe(false);
  });
  it('further users only by a logged-in user; no duplicates', async () => {
    const liste = await mitErstem();
    expect((await anlegen(liste, undefined, 'bert', 'Bert', PASS)).ok).toBe(false);
    expect((await anlegen(liste, 'fremd', 'bert', 'Bert', PASS)).ok).toBe(false);
    const r = await anlegen(liste, 'anna', 'bert', 'Bert B.', PASS);
    expect(r.ok && r.liste).toHaveLength(2);
    expect((await anlegen(liste, 'anna', 'ANNA', 'Doppelt', PASS)).ok).toBe(false);
  });
  it('login ok resets failures; wrong passphrase counts', async () => {
    let liste = await mitErstem();
    const f = await anmelden(liste, 'anna', 'falsche Passphrase', 1000);
    expect(f.art).toBe('falsch');
    if (f.art === 'falsch') liste = f.liste;
    expect(liste[0]?.fehlversuche).toBe(1);
    const ok = await anmelden(liste, 'ANNA', PASS, 2000);
    expect(ok.art).toBe('ok');
    if (ok.art === 'ok') expect(ok.liste[0]?.fehlversuche).toBe(0);
  });
  it('unknown identifier looks like a wrong passphrase', async () => {
    expect((await anmelden(await mitErstem(), 'niemand', PASS, 0)).art).toBe('falsch');
  });
  it('lock after 5 failures, even for the right passphrase, until the time has passed', async () => {
    let liste = await mitErstem();
    for (let i = 0; i < 5; i++) {
      const a = await anmelden(liste, 'anna', 'falsche Passphrase', 10_000);
      if (a.art !== 'falsch') throw new Error('expected falsch');
      liste = a.liste;
    }
    expect(await anmelden(liste, 'anna', PASS, 11_000)).toEqual({
      art: 'gesperrt',
      restMs: 29_000,
    });
    expect((await anmelden(liste, 'anna', PASS, 40_000)).art).toBe('ok');
    // one more failure in a row: the wait doubles
    const a = await anmelden(liste, 'anna', 'falsche Passphrase', 40_000);
    if (a.art !== 'falsch') throw new Error('expected falsch');
    expect(await anmelden(a.liste, 'anna', PASS, 41_000)).toEqual({
      art: 'gesperrt',
      restMs: 59_000,
    });
  });
  it('change passphrase: old one needed, new one checked', async () => {
    const liste = await mitErstem();
    expect(
      (await passphraseAendern(liste, 'anna', 'falsch falsch', 'Neue Passphrase 1', 1000)).ok,
    ).toBe(false);
    expect((await passphraseAendern(liste, 'anna', PASS, 'kurz', 1000)).ok).toBe(false);
    const r = await passphraseAendern(liste, 'anna', PASS, 'Neue Passphrase 1', 1000);
    if (!r.ok) throw new Error(r.fehler);
    expect((await anmelden(r.liste, 'anna', PASS, 0)).art).toBe('falsch');
    expect((await anmelden(r.liste, 'anna', 'Neue Passphrase 1', 0)).art).toBe('ok');
  });
});

describe('changing the passphrase is guessed against the same lockout', () => {
  it('counts wrong old passphrases and locks after the free attempts', async () => {
    let liste = (await einrichten([], 'anna', 'Anna', PASS)).liste ?? [];
    for (let i = 0; i < 5; i++) {
      const r = await passphraseAendern(liste, 'anna', 'falsch falsch', 'Neue Passphrase 1', 1000);
      expect(r.ok).toBe(false);
      if (!r.ok && r.liste) liste = r.liste;
    }
    expect(liste[0]?.fehlversuche).toBe(5);
    const gesperrt = await passphraseAendern(liste, 'anna', PASS, 'Neue Passphrase 1', 1001);
    expect(gesperrt.ok).toBe(false);
    // the right old passphrase works again after the waiting time
    const spaeter = await passphraseAendern(
      liste,
      'anna',
      PASS,
      'Neue Passphrase 1',
      1000 + 31_000,
    );
    expect(spaeter.ok).toBe(true);
  });
});
