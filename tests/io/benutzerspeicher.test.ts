// The user list in the same store as the stock, with a map instead of IndexedDB.
import { testTresor } from './tresorHilfe';
import { describe, expect, it } from 'vitest';
import { PLATZ_BESTAND, type Kasten } from '../../src/io/ablage';
import {
  BenutzerSpeicherFehler,
  PLATZ_BENUTZER,
  benutzerLaden,
  benutzerSpeichern,
} from '../../src/io/benutzerspeicher';
import { einrichten } from '../../src/logic/benutzer/benutzer';

function speicherKasten(): Kasten & { daten: Map<string, unknown> } {
  const daten = new Map<string, unknown>();
  return {
    daten,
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

describe('user store', () => {
  it('nothing stored → empty list', async () => {
    expect(await benutzerLaden(speicherKasten())).toEqual([]);
  });
  it('stored and read back, own key only, only the hash stored', async () => {
    const k = speicherKasten();
    k.daten.set(PLATZ_BESTAND, 'bestand');
    const r = await einrichten([], 'anna', 'Anna', 'Sommerwiese 2026');
    if (!r.ok) throw new Error(r.fehler);
    await benutzerSpeichern(k, r.liste);
    expect(k.daten.get(PLATZ_BESTAND)).toBe('bestand');
    expect([...k.daten.keys()].sort()).toEqual([PLATZ_BENUTZER, PLATZ_BESTAND].sort());
    expect(JSON.stringify(k.daten.get(PLATZ_BENUTZER))).not.toContain('Sommerwiese');
    expect(await benutzerLaden(k)).toEqual(r.liste);
  });
  it('unreadable content is reported, not replaced', async () => {
    const k = speicherKasten();
    k.daten.set(PLATZ_BENUTZER, [{ kennung: 'x' }]);
    await expect(benutzerLaden(k)).rejects.toBeInstanceOf(BenutzerSpeicherFehler);
    k.daten.set(PLATZ_BENUTZER, 'text');
    await expect(benutzerLaden(k)).rejects.toBeInstanceOf(BenutzerSpeicherFehler);
  });
});
