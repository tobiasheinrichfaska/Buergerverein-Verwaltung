// Own keys and the trusted devices in a store in memory instead of IndexedDB.
import { testTresor } from './tresorHilfe';
import { describe, expect, it } from 'vitest';
import type { Kasten } from '../../src/io/ablage';
import {
  PLATZ_ECHTHEIT_EIGEN,
  eigenerGeraetecode,
  eigenerSignierer,
} from '../../src/io/geraeteschluessel';
import {
  PLATZ_VERTRAUTE,
  vertrauenEntziehen,
  vertrauenHinzufuegen,
  vertrauteLaden,
  vertrautesUmbenennen,
} from '../../src/io/vertraute';
import { fingerabdruck } from '../../src/logic/echtheit';
import {
  aenderungenExportieren,
  austauschLesen,
  austauschText,
} from '../../src/logic/abgleich/austausch';
import { echtheitPruefen } from '../../src/logic/echtheit';
import { objektAnlegen, aendern } from '../../src/logic/modell/bestand';
import { LEERER_BESTAND } from '../../src/logic/modell/typen';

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

describe('own device keys', () => {
  it('made once, stable code, secret halves not extractable', async () => {
    const k = speicherKasten();
    const a = await eigenerGeraetecode(k, 'Büro');
    const b = await eigenerGeraetecode(k, 'Büro');
    expect(b).toEqual(a);
    expect((await eigenerGeraetecode(k, 'Anders')).signaturSchluessel).toBe(a.signaturSchluessel);
    expect(await fingerabdruck(await eigenerGeraetecode(k, 'Anders'))).toBe(await fingerabdruck(a));
    const gespeichert = k.daten.get(PLATZ_ECHTHEIT_EIGEN) as {
      signieren: CryptoKeyPair;
      tauschen: CryptoKeyPair;
    };
    expect(gespeichert.signieren.privateKey.extractable).toBe(false);
    expect(gespeichert.tauschen.privateKey.extractable).toBe(false);
    await expect(
      crypto.subtle.exportKey('pkcs8', gespeichert.signieren.privateKey),
    ).rejects.toThrow();
    // another device makes other keys
    expect((await eigenerGeraetecode(speicherKasten(), 'Büro')).kennung).not.toBe(a.kennung);
  });

  it('signs an export that the same keys, once trusted, confirm', async () => {
    const sender = speicherKasten();
    const empfaenger = speicherKasten();
    let b = LEERER_BESTAND;
    b = objektAnlegen(b, 'o1', 'person', {});
    b = aendern(
      b,
      'c1',
      'o1',
      'nachname',
      [{ wert: 'X', erfasstAm: '2026-11-20T10:00:00', quelle: 'app' }],
      {
        am: '2026-11-20T10:00:00',
      },
    );
    const p = await aenderungenExportieren(
      b,
      undefined,
      'B',
      '2026-11-20T10:00:00Z',
      await eigenerSignierer(sender, 'B'),
    );
    const gelesen = await austauschLesen(austauschText(p));
    expect((await echtheitPruefen(gelesen, await vertrauteLaden(empfaenger))).art).toBe(
      'unbekannt',
    );
    const code = await eigenerGeraetecode(sender, 'B');
    await vertrauenHinzufuegen(empfaenger, code, await fingerabdruck(code), '2026-11-20');
    expect((await echtheitPruefen(gelesen, await vertrauteLaden(empfaenger))).art).toBe(
      'bestaetigt',
    );
  });
});

describe('trusted devices in the store', () => {
  it('add, list, rename, remove — kept outside the stock, survives reload', async () => {
    const k = speicherKasten();
    const fremd = await eigenerGeraetecode(speicherKasten(), 'Fremd');
    expect(await vertrauteLaden(k)).toEqual([]);
    await expect(vertrauenHinzufuegen(k, fremd, '1234 5678', '2026-11-20')).rejects.toThrow(
      /passt nicht/,
    );
    expect(k.daten.has(PLATZ_VERTRAUTE)).toBe(false);
    await vertrauenHinzufuegen(k, fremd, await fingerabdruck(fremd), '2026-11-20');
    expect((await vertrauteLaden(k)).map((g) => g.name)).toEqual(['Fremd']);
    await vertrautesUmbenennen(k, fremd.kennung, 'Vorstand');
    expect((await vertrauteLaden(k))[0]?.name).toBe('Vorstand');
    // own code cannot be added
    const eigen = await eigenerGeraetecode(k, 'Ich');
    await expect(
      vertrauenHinzufuegen(k, eigen, await fingerabdruck(eigen), '2026-11-20'),
    ).rejects.toThrow(/selbst/);
    await vertrauenEntziehen(k, fremd.kennung);
    expect(await vertrauteLaden(k)).toEqual([]);
  });

  it('a stored list that cannot be read throws instead of being emptied', async () => {
    const k = speicherKasten();
    k.daten.set(PLATZ_VERTRAUTE, 'kaputt');
    await expect(vertrauteLaden(k)).rejects.toThrow();
  });
});
