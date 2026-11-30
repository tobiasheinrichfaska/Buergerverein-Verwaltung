/* eslint-disable @typescript-eslint/no-non-null-assertion */
// „Meine Änderungen“ on the device: encrypted in the store, outcomes taken from the applying step.
import { rohBytes, testTresor, type TestTresor } from './tresorHilfe';
import { describe, expect, it } from 'vitest';
import {
  ausgangAnzeigen,
  ausgangEingang,
  ausgangErgebnisse,
  ausgangKuerzen,
  ausgangLaden,
  ausgangVormerken,
  MAX_AUSGANG,
  PLATZ_AUSGANG,
} from '../../src/io/ausgang';
import type { Kasten } from '../../src/io/ablage';
import { datenBeiSperreLoeschen } from '../../src/io/geraet';
import { anwendStandNeu, vorgangAnwenden } from '../../src/logic/abgleich/anwenden';
import { mitgliedAnlegenVorgang } from '../../src/logic/abgleich/fachvorgang';
import type { AusgangEintrag } from '../../src/logic/abgleich/ausgangsliste';
import { LEERER_BESTAND } from '../../src/logic/modell/typen';

function speicherKasten(): Kasten & { daten: Map<string, unknown>; tresor: TestTresor } {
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

const kontext = {
  verein: 'v-1',
  geraet: 'A',
  nr: 1,
  basis: 0,
  basisKette: '',
  benutzer: 'anna',
  geraetezeit: '2026-11-20T10:00:00',
  zufall: (n: number) => new Uint8Array(n).fill(3),
};
const neuer = () => {
  let n = 0;
  return () => `i${++n}`;
};

describe('io/ausgang', () => {
  it('stored encrypted without member data; the outcome follows; the list is readable again', async () => {
    const k = speicherKasten();
    const r = await mitgliedAnlegenVorgang(kontext, LEERER_BESTAND, neuer(), {
      nachname: 'Geheimname',
      eintritt: '2026-11-20',
    });
    await ausgangVormerken(k, r.vorgang, 'Neues Mitglied');
    await ausgangVormerken(k, r.vorgang, 'Neues Mitglied'); // twice: one entry
    expect(await ausgangLaden(k)).toHaveLength(1);
    for (const t of rohBytes(k.tresor.env)) {
      expect(t).not.toContain('Neues Mitglied');
      expect(t).not.toContain('Geheimname');
    }

    await ausgangEingang(k, 'A:1', 12);
    expect((await ausgangAnzeigen(k))[0]?.text).toBe('gesendet (Eingang 12)');

    const angewendet = vorgangAnwenden(anwendStandNeu(LEERER_BESTAND), r.vorgang, 1, {
      tag: '2026-11-20',
    });
    await ausgangErgebnisse(k, angewendet.ergebnisse);
    const zeilen = await ausgangAnzeigen(k);
    expect(zeilen[0]).toMatchObject({
      kennung: 'A:1',
      beschreibung: 'Neues Mitglied',
      art: 'uebernommen',
      text: 'übernommen',
    });
  });

  it('an unreadable or foreign list is empty; damaged entries are left out', async () => {
    const k = speicherKasten();
    await k.tresor.schreiben(PLATZ_AUSGANG, '[]');
    const ketten = [...k.tresor.env.blobs.keys()].filter((n) => n.startsWith(`~${PLATZ_AUSGANG}#`));
    const echt = k.tresor.env.blobs.get(ketten[0] ?? '')!;
    k.tresor.env.blobs.set(ketten[0] ?? '', { ...echt, ct: new Uint8Array(echt.ct).fill(7) });
    expect(await ausgangLaden(k)).toEqual([]);
    await k.tresor.schliessen(); // nobody logged in: empty as well
    expect(await ausgangLaden(k)).toEqual([]);
  });

  it('too many entries: the oldest finished ones go, open ones stay', () => {
    const liste: AusgangEintrag[] = Array.from({ length: MAX_AUSGANG + 5 }, (_, i) => ({
      kennung: `A:${i + 1}`,
      nr: i + 1,
      seite: 'mitglieder',
      beschreibung: 'x',
      am: `2026-11-20T10:${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}`,
      ausgang: i === 0 ? { art: 'vorschlag' } : { art: 'uebernommen' },
    }));
    const kurz = ausgangKuerzen(liste);
    expect(kurz).toHaveLength(MAX_AUSGANG);
    expect(kurz.some((e) => e.kennung === 'A:1')).toBe(true); // the open proposal stays
    expect(kurz.some((e) => e.kennung === 'A:2')).toBe(false);
  });

  it('the wipe at the lock removes the list', async () => {
    const k = speicherKasten();
    const r = await mitgliedAnlegenVorgang(kontext, LEERER_BESTAND, neuer(), {
      nachname: 'X',
      eintritt: '2026-11-20',
    });
    await ausgangVormerken(k, r.vorgang, 'Neues Mitglied');
    expect(k.tresor.env.blobs.has(PLATZ_AUSGANG)).toBe(true);
    await datenBeiSperreLoeschen(k, undefined, undefined);
    expect(k.tresor.env.blobs.has(PLATZ_AUSGANG)).toBe(false);
  });
});
