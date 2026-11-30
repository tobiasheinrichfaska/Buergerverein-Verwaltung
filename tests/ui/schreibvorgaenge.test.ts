import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ABMELDEN_RUECKFRAGE,
  EINSPIELEN_LAEUFT,
  abmeldenNachRueckfrage,
  einspielenStatus,
  schreibvorgaengeOffen,
  schreibvorgang,
  verlassenWarnen,
} from '../../src/ui/schreibvorgaenge';

const WIRD = 'wird gespeichert …';

// SPE-5: logging out or closing the tab right after restoring a backup silently kept the old stock
describe('open writes', () => {
  it('count until they settle, also when they fail', async () => {
    let fertig: () => void = () => undefined;
    const p = schreibvorgang(new Promise<void>((r) => (fertig = r)));
    const q = schreibvorgang(Promise.reject(new Error('voll')));
    expect(schreibvorgaengeOffen()).toBe(true);
    await q.catch(() => undefined);
    expect(schreibvorgaengeOffen()).toBe(true);
    fertig();
    await p;
    expect(schreibvorgaengeOffen()).toBe(false);
  });

  it('logging out asks while a write is open and stays logged in on „Abbrechen“', async () => {
    let fertig: () => void = () => undefined;
    const p = schreibvorgang(new Promise<void>((r) => (fertig = r)));
    const gefragt: string[] = [];
    let ab = 0;
    abmeldenNachRueckfrage(
      () => ab++,
      (t) => (gefragt.push(t), false),
    );
    expect(gefragt).toEqual([ABMELDEN_RUECKFRAGE]);
    expect(ab).toBe(0);
    abmeldenNachRueckfrage(
      () => ab++,
      () => true,
    );
    expect(ab).toBe(1);
    fertig();
    await p;
    abmeldenNachRueckfrage(
      () => ab++,
      () => {
        throw new Error('no question without an open write');
      },
    );
    expect(ab).toBe(2);
  });

  it('closing the tab warns only while a write is open', async () => {
    const e = { preventDefault: () => (e.verhindert = true), verhindert: false, returnValue: 1 };
    verlassenWarnen(e);
    expect(e.verhindert).toBe(false);
    let fertig: () => void = () => undefined;
    const p = schreibvorgang(new Promise<void>((r) => (fertig = r)));
    verlassenWarnen(e);
    expect(e.verhindert).toBe(true);
    fertig();
    await p;
  });
});

describe('the line after restoring a backup', () => {
  it('shows the tick only when the stock is stored and the files are through', () => {
    const laeuft = { art: 'laeuft', text: EINSPIELEN_LAEUFT };
    expect(einspielenStatus(undefined, { art: 'nicht-gespeichert', grund: WIRD }, WIRD)).toEqual(
      laeuft,
    );
    expect(einspielenStatus('', { art: 'nicht-gespeichert', grund: WIRD }, WIRD)).toEqual(laeuft);
    expect(einspielenStatus(undefined, { art: 'gespeichert' }, WIRD)).toEqual(laeuft);
    expect(einspielenStatus('', { art: 'gespeichert' }, WIRD)).toEqual({
      art: 'fertig',
      text: 'Sicherung eingespielt ✓',
    });
    expect(
      einspielenStatus('2 Dokumentdateien eingespielt', { art: 'gespeichert' }, WIRD).text,
    ).toBe('Sicherung eingespielt ✓ (2 Dokumentdateien eingespielt)');
  });

  it('a failed write is an error, never a tick', () => {
    const s = einspielenStatus('', { art: 'nicht-gespeichert', grund: 'Speicher voll' }, WIRD);
    expect(s.art).toBe('fehler');
    expect(s.text).toContain('Speicher voll');
    expect(s.text).not.toContain('✓');
  });

  it('is wired: the stock writes and the document files count, the logout buttons ask', () => {
    expect(readFileSync('src/ui/bestand.tsx', 'utf8')).toContain(
      'schreibvorgang(schreiben.current.then(f, f))',
    );
    expect(readFileSync('src/ui/bestand.tsx', 'utf8')).toContain(
      "addEventListener('beforeunload', verlassenWarnen)",
    );
    const sicherung = readFileSync('src/ui/seiten/Sicherung.tsx', 'utf8');
    expect(sicherung).toMatch(/schreibvorgang\(\s*dateienEinspielen\(/);
    expect(sicherung).toContain('einspielenStatus(dateien, b.speicher, GESPEICHERT_WIRD)');
    for (const f of [
      'src/ui/seiten/Anmeldung.tsx',
      'src/ui/seiten/Benutzer.tsx',
      'src/ui/abgleichKontext.tsx',
    ]) {
      const s = readFileSync(f, 'utf8');
      expect(s, f).not.toContain('{b.abmelden}');
      expect(s, f).toContain('abmeldenNachRueckfrage(b.abmelden)');
    }
  });
});
