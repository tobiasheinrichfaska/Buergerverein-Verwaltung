/* eslint-disable @typescript-eslint/no-non-null-assertion */
// The stock on the device, with a store in memory instead of IndexedDB.
import {
  TEST_KENNUNG,
  TEST_PASSPHRASE,
  rohBytes,
  testTresor,
  testTresorAn,
  type TestTresor,
} from './tresorHilfe';
import { describe, expect, it } from 'vitest';
import {
  PLATZ_BESTAND,
  bestandLaden,
  bestandSpeichern,
  bestandVerwerfen,
  GesperrtFehler,
  type Kasten,
} from '../../src/io/ablage';
import { beispielstand } from '../logic/speicher/beispielstand';

function speicherKasten(): Kasten & { tresor: TestTresor } {
  return {
    tresor: testTresor(),
    get: async () => undefined,
    put: async () => undefined,
    del: async () => undefined,
    holenOderAnlegen: async <T>(_k: string, neu: T) => neu,
  };
}

const stand = beispielstand();

describe('stock on the device', () => {
  it('nothing stored → leer', async () => {
    expect(await bestandLaden(speicherKasten())).toEqual({ art: 'leer' });
  });

  it('stored encrypted, read back the same', async () => {
    const k = speicherKasten();
    await bestandSpeichern(k, stand);
    // no plain text in the store: a field name in quotes never appears in the cipher text
    for (const t of rohBytes(k.tresor.env)) expect(t).not.toContain('"nachname"');
    const g = await bestandLaden(k);
    expect(g.art).toBe('da');
    if (g.art !== 'da') return;
    expect(g.stand.datei).toBe(stand.datei);
    expect([...g.stand.abbildung.bestand.objekte.values()]).toEqual([
      ...stand.abbildung.bestand.objekte.values(),
    ]);
  });

  it('a second start of the app (another vault object, same logged-in user) reads what the first wrote', async () => {
    const k = speicherKasten();
    await bestandSpeichern(k, stand);
    const g = await bestandLaden({ ...k, tresor: testTresorAn(k.tresor.env) });
    expect(g.art).toBe('da');
  });

  it('a changed piece or another key → unlesbar, nothing overwritten', async () => {
    const k = speicherKasten();
    await bestandSpeichern(k, stand);
    const kopfSchluessel = [...k.tresor.env.blobs.keys()].filter((n) =>
      n.startsWith(`~${PLATZ_BESTAND}#`),
    );
    expect(kopfSchluessel.length).toBe(1);
    const original = k.tresor.env.blobs.get(kopfSchluessel[0]!)!;
    const ct = new Uint8Array(original.ct).slice();
    ct[5] = (ct[5] ?? 0) ^ 1;
    const geaendert = { ...original, ct };
    k.tresor.env.blobs.set(kopfSchluessel[0]!, geaendert);
    expect((await bestandLaden(k)).art).toBe('unlesbar');
    expect(k.tresor.env.blobs.get(kopfSchluessel[0]!)).toBe(geaendert);

    // the same stored pieces under another data key (another device)
    k.tresor.env.blobs.set(kopfSchluessel[0]!, original);
    const fremd = speicherKasten();
    await bestandLaden(fremd); // starts the foreign vault and sets its user up
    for (const [n, r] of k.tresor.env.blobs) fremd.tresor.env.blobs.set(n, r);
    expect(await bestandLaden(fremd)).toEqual({
      art: 'unlesbar',
      grund: 'Mit dem Schlüssel dieses Geräts nicht zu öffnen.',
    });
  });

  it('closed vault (nobody logged in) → unlesbar; writing is refused, nothing overwritten', async () => {
    const k = speicherKasten();
    await bestandSpeichern(k, stand);
    await k.tresor.schliessen();
    expect(await bestandLaden(k)).toEqual({
      art: 'unlesbar',
      grund: 'Der Schlüssel dieses Geräts fehlt.',
    });
    await expect(bestandSpeichern(k, stand)).rejects.toBeInstanceOf(GesperrtFehler);
    expect(await k.tresor.anmelden(TEST_KENNUNG, TEST_PASSPHRASE)).toBe('ok');
    expect((await bestandLaden(k)).art).toBe('da');
  });

  it('verwerfen removes the stock, keeps the ring', async () => {
    const k = speicherKasten();
    await bestandSpeichern(k, stand);
    await bestandVerwerfen(k);
    expect(await bestandLaden(k)).toEqual({ art: 'leer' });
    expect(k.tresor.offen()).toBe(true);
    expect(await k.tresor.benutzer()).toEqual([TEST_KENNUNG]);
  });
});
