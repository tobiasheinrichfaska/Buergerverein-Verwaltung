import { testTresor } from '../../io/tresorHilfe';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { benutzerLaden, benutzerSpeichern } from '../../../src/io/benutzerspeicher';
import type { Kasten } from '../../../src/io/ablage';
import {
  anlegen,
  anmelden,
  einrichten,
  passphraseAendern,
  type Benutzerliste,
} from '../../../src/logic/benutzer/benutzer';

const PASS = 'Sommerwiese 2026';
const START = 'Starthilfe 2026!';

function kasten(): Kasten {
  const daten = new Map<string, unknown>();
  return {
    tresor: testTresor(),
    get: async (k) => daten.get(k),
    put: async (k, v) => void daten.set(k, v),
    del: async (k) => void daten.delete(k),
    holenOderAnlegen: async (k, neu) => {
      if (!daten.has(k)) daten.set(k, neu);
      return daten.get(k);
    },
  };
}

async function mitBert(): Promise<Benutzerliste> {
  const e = await einrichten([], 'anna', 'Anna', PASS);
  if (!e.ok) throw new Error(e.fehler);
  const r = await anlegen(e.liste, 'anna', 'bert', 'Bert', START);
  if (!r.ok) throw new Error(r.fehler);
  return r.liste;
}

describe('start passphrase', () => {
  it('the first user set up needs no change, a created one must change it', async () => {
    const liste = await mitBert();
    expect(liste[0]?.passphraseAendernNoetig).toBeUndefined();
    expect(liste[1]?.passphraseAendernNoetig).toBe(true);
  });

  it('the marker survives the login (it is not cleared by logging in)', async () => {
    const a = await anmelden(await mitBert(), 'bert', START, 1000);
    expect(a.art).toBe('ok');
    if (a.art === 'ok')
      expect(a.liste.find((u) => u.kennung === 'bert')?.passphraseAendernNoetig).toBe(true);
  });

  it('changing the passphrase clears the marker; the new one works, the start one not', async () => {
    const r = await passphraseAendern(await mitBert(), 'bert', START, 'Ganz neue Phrase 1', 1000);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.liste.find((u) => u.kennung === 'bert')?.passphraseAendernNoetig).toBeUndefined();
    expect((await anmelden(r.liste, 'bert', 'Ganz neue Phrase 1', 2000)).art).toBe('ok');
    expect((await anmelden(r.liste, 'bert', START, 3000)).art).toBe('falsch');
  });

  it('the new passphrase must differ from the start one', async () => {
    const r = await passphraseAendern(await mitBert(), 'bert', START, START, 1000);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fehler).toMatch(/unterscheiden/);
  });

  it('a wrong start passphrase leaves the marker and counts a failure', async () => {
    const r = await passphraseAendern(
      await mitBert(),
      'bert',
      'falsch falsch 1',
      'Neue Phrase 12345',
      1000,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const b = r.liste?.find((u) => u.kennung === 'bert');
      expect(b?.passphraseAendernNoetig).toBe(true);
      expect(b?.fehlversuche).toBe(1);
    }
  });

  it('the marker is stored and read back; a bad value is refused', async () => {
    const k = kasten();
    await benutzerSpeichern(k, await mitBert());
    const gelesen = await benutzerLaden(k);
    expect(gelesen.find((u) => u.kennung === 'bert')?.passphraseAendernNoetig).toBe(true);
    expect(gelesen.find((u) => u.kennung === 'anna')?.passphraseAendernNoetig).toBeUndefined();
    const roh = (await k.get('benutzer')) as Record<string, unknown>[];
    await k.put('benutzer', [{ ...roh[0], passphraseAendernNoetig: 'ja' }]);
    await expect(benutzerLaden(k)).rejects.toThrow();
  });
});

describe('wiring in the sources', () => {
  const anmeldung = readFileSync('src/ui/seiten/Anmeldung.tsx', 'utf8');
  const app = readFileSync('src/ui/App.tsx', 'utf8');
  const schutz = readFileSync('src/ui/Schreibschutz.tsx', 'utf8');
  const benutzer = readFileSync('src/ui/seiten/Benutzer.tsx', 'utf8');
  it('the login shows the forced change instead of the app', () => {
    // only the help button may stand before it (it opens the help over the page, changes nothing)
    expect(anmeldung).toMatch(
      /passphraseAendernNoetig\)\s*return \(?\s*(<>\s*<HilfeLeiste ort="anmeldung" \/>\s*)?<StartPassphraseAendern/,
    );
  });
  it('the app filters the wheels and installs the rule behind darf', () => {
    expect(app).toContain('baumFiltern(BAUM');
    expect(app).toContain('darfPrueferSetzen');
    expect(app).toContain('SeiteKontext.Provider');
  });
  it('Schreibschutz also locks for missing page rights', () => {
    expect(schutz).toContain('!recht.schreiben');
  });
  it('the user page has the rights section and gates creating users', () => {
    expect(benutzer).toContain('<Rechte />');
    expect(benutzer).toContain("'benutzer-anlegen'");
  });
});
