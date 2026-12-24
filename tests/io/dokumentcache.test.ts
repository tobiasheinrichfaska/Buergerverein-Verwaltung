/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { testTresor, type TestTresor } from './tresorHilfe';
import { describe, expect, it } from 'vitest';
import { mitSchreibsperre, schreibsperreSetzen, type Kasten } from '../../src/io/ablage';
import {
  cacheAnheften,
  cacheGrenzeSetzen,
  cacheLeeren,
  cacheLoeschen,
  cacheUebersicht,
  dokumentHolen,
} from '../../src/io/dokumentcache';
import { dateiLesen, dateiSpeichern } from '../../src/io/dokumentablage';
import {
  QuelleFehler,
  QuelleNichtErreichbar,
  type Dokumentquelle,
} from '../../src/io/dokumentquelle';
import { istKennung, kennungVon } from '../../src/logic/dokumente/datei';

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
const bytes = (s: string) => new TextEncoder().encode(s);

/** In-memory source for tests: counts calls, can delay, fail or hand out wrong bytes. */
class FakeQuelle implements Dokumentquelle {
  readonly inhalte = new Map<string, Uint8Array>();
  holeAufrufe: string[] = [];
  /** Waits this long before answering (lets tests overlap calls). */
  verzoegerungMs = 0;
  /** Set to make every call fail as „not reachable“. */
  offline = false;
  /** Answers with these bytes instead of the stored ones (a damaged or foreign delivery). */
  falscheBytes: Uint8Array | undefined;

  private async warte(): Promise<void> {
    if (this.verzoegerungMs > 0) await new Promise((r) => setTimeout(r, this.verzoegerungMs));
    if (this.offline) throw new QuelleNichtErreichbar('Der Server ist nicht erreichbar');
  }
  async hole(kennung: string): Promise<Uint8Array> {
    this.holeAufrufe.push(kennung);
    await this.warte();
    if (this.falscheBytes) return this.falscheBytes;
    const b = this.inhalte.get(kennung);
    if (!b) throw new QuelleFehler('Der Server kennt dieses Dokument nicht');
    return b;
  }
  async hat(kennung: string): Promise<boolean> {
    await this.warte();
    return this.inhalte.has(kennung);
  }
  async lege(kennung: string, bytes: Uint8Array): Promise<void> {
    await this.warte();
    if (!istKennung(kennung)) throw new QuelleFehler('Ungültige Kennung');
    this.inhalte.set(kennung, bytes);
  }
}

async function mitQuelle(...inhalte: Uint8Array[]) {
  const quelle = new FakeQuelle();
  const kennungen: string[] = [];
  for (const i of inhalte) {
    const kennung = await kennungVon(i);
    quelle.inhalte.set(kennung, i);
    kennungen.push(kennung);
  }
  return { quelle, kennungen, k: speicherKasten() };
}

describe('dokumentHolen', () => {
  it('fetches once, then serves from the device', async () => {
    const { quelle, kennungen, k } = await mitQuelle(bytes('Eins'));
    const kennung = kennungen[0]!;
    expect(await dokumentHolen(k, quelle, kennung)).toEqual(bytes('Eins'));
    expect(await dokumentHolen(k, quelle, kennung)).toEqual(bytes('Eins'));
    expect(quelle.holeAufrufe).toHaveLength(1);
    expect((await cacheUebersicht(k)).temporaer.anzahl).toBe(1);
  });

  it('SPE-11: a cached document opens in a tab that only reads (noting „last used“ is skipped)', async () => {
    const { quelle, kennungen, k: roh } = await mitQuelle(bytes('Zwischen'));
    const k = mitSchreibsperre(roh);
    const kennung = kennungen[0]!;
    await dokumentHolen(k, quelle, kennung); // fetched and cached by the writing tab
    schreibsperreSetzen(true);
    try {
      expect(await dokumentHolen(k, quelle, kennung)).toEqual(bytes('Zwischen'));
      expect(quelle.holeAufrufe).toHaveLength(1);
    } finally {
      schreibsperreSetzen(false);
    }
  });

  it('does not fetch a file that is already stored by hand (same identifier)', async () => {
    const { quelle, kennungen, k } = await mitQuelle(bytes('Lokal'));
    await dateiSpeichern(k, bytes('Lokal'));
    await dokumentHolen(k, quelle, kennungen[0]!);
    expect(quelle.holeAufrufe).toHaveLength(0);
  });

  it('fetches again when the stored piece is damaged', async () => {
    const { quelle, kennungen, k } = await mitQuelle(bytes('Heil'));
    const kennung = kennungen[0]!;
    await dokumentHolen(k, quelle, kennung);
    const stuecke = [...k.tresor.env.blobs.keys()].filter((n) =>
      n.startsWith(`~datei:${kennung}#`),
    );
    const stueck = k.tresor.env.blobs.get(stuecke[0]!)!;
    const ct = new Uint8Array(stueck.ct).slice();
    ct[0] = (ct[0] ?? 0) ^ 1;
    k.tresor.env.blobs.set(stuecke[0]!, { ...stueck, ct });
    expect(await dokumentHolen(k, quelle, kennung)).toEqual(bytes('Heil'));
    expect(quelle.holeAufrufe).toHaveLength(2);
  });

  it('refuses a delivery with the wrong checksum and stores nothing', async () => {
    const { quelle, kennungen, k } = await mitQuelle(bytes('Echt'));
    quelle.falscheBytes = bytes('Falsch');
    await expect(dokumentHolen(k, quelle, kennungen[0]!)).rejects.toThrow(/Prüfsumme/);
    expect(await dateiLesen(k, kennungen[0]!)).toBeUndefined();
    expect((await cacheUebersicht(k)).gesamtBytes).toBe(0);
  });

  it('says in plain text when the server cannot be reached', async () => {
    const { quelle, kennungen, k } = await mitQuelle(bytes('X'));
    quelle.offline = true;
    await expect(dokumentHolen(k, quelle, kennungen[0]!)).rejects.toThrow(/nicht erreichbar/);
  });

  it('parallel calls fetch once', async () => {
    const { quelle, kennungen, k } = await mitQuelle(bytes('Parallel'));
    quelle.verzoegerungMs = 20;
    const r = await Promise.all([1, 2, 3, 4].map(() => dokumentHolen(k, quelle, kennungen[0]!)));
    expect(quelle.holeAufrufe).toHaveLength(1);
    for (const x of r) expect(x).toEqual(bytes('Parallel'));
  });

  it('evicts the oldest temporary file when the limit is reached, never a pinned or hand-stored one', async () => {
    const a = new Uint8Array(6 * 1024 * 1024).fill(1);
    const b = new Uint8Array(6 * 1024 * 1024).fill(2);
    const c = new Uint8Array(6 * 1024 * 1024).fill(3);
    const { quelle, kennungen, k } = await mitQuelle(a, b, c);
    await cacheGrenzeSetzen(k, 14 * 1024 * 1024);
    await dokumentHolen(k, quelle, kennungen[0]!);
    await dokumentHolen(k, quelle, kennungen[1]!);
    // make the first one clearly older
    const index = k.daten.get('dokumentcache-index') as Record<string, { benutztAm: string }>;
    index[kennungen[0]!]!.benutztAm = '2000-01-01T00:00:00';
    await dokumentHolen(k, quelle, kennungen[2]!);
    expect(await dateiLesen(k, kennungen[0]!)).toBeUndefined();
    expect(await dateiLesen(k, kennungen[1]!)).toBeDefined();
    expect(await dateiLesen(k, kennungen[2]!)).toBeDefined();
    // pin everything left: nothing may be evicted, so a new file does not fit
    await cacheAnheften(k, kennungen[1]!, true);
    await cacheAnheften(k, kennungen[2]!, true);
    await expect(dokumentHolen(k, quelle, kennungen[0]!)).rejects.toThrow(/kein Platz/);
    expect(await dateiLesen(k, kennungen[1]!)).toBeDefined();
  });

  it('a file being read is not evicted by a concurrent fetch', async () => {
    const a = new Uint8Array(6 * 1024 * 1024).fill(1);
    const b = new Uint8Array(6 * 1024 * 1024).fill(2);
    const { quelle, kennungen, k } = await mitQuelle(a, b);
    await cacheGrenzeSetzen(k, 10 * 1024 * 1024);
    await dokumentHolen(k, quelle, kennungen[0]!);
    // start fetching b (needs a's space) while a is being fetched again by a second caller that waits
    // the fetch of b must reach its eviction decision only after the read of a ended: reading 6 MB from the
    // vault (decrypt in blocks, SHA-256) takes tens of milliseconds, so the delay is generous
    quelle.verzoegerungMs = 1000;
    const lesen = dokumentHolen(k, quelle, kennungen[0]!); // hit: in use while it is read
    const holen = dokumentHolen(k, quelle, kennungen[1]!);
    expect(Buffer.from(await lesen).equals(Buffer.from(a))).toBe(true);
    await holen; // evicts a only after the read ended
    expect(await dateiLesen(k, kennungen[1]!)).toBeDefined();
  });
});

describe('cacheLoeschen, cacheLeeren', () => {
  it('deletes one file; with a source only when the server holds it', async () => {
    const { quelle, kennungen, k } = await mitQuelle(bytes('Weg'));
    const kennung = kennungen[0]!;
    await dokumentHolen(k, quelle, kennung);
    quelle.inhalte.delete(kennung);
    await expect(cacheLoeschen(k, kennung, { quelle })).rejects.toThrow(/nur auf diesem Gerät/);
    expect(await dateiLesen(k, kennung)).toBeDefined();
    quelle.inhalte.set(kennung, bytes('Weg'));
    await cacheLoeschen(k, kennung, { quelle });
    expect(await dateiLesen(k, kennung)).toBeUndefined();
    expect((await cacheUebersicht(k)).gesamtBytes).toBe(0);
  });

  it('empties the temporary files and keeps pinned and hand-stored ones', async () => {
    const { quelle, kennungen, k } = await mitQuelle(bytes('T1'), bytes('T2'), bytes('F'));
    await dokumentHolen(k, quelle, kennungen[0]!);
    await dokumentHolen(k, quelle, kennungen[1]!);
    await dokumentHolen(k, quelle, kennungen[2]!, { fest: true });
    const hand = await dateiSpeichern(k, bytes('Hand'));
    expect(await cacheLeeren(k)).toBe(2);
    expect(await dateiLesen(k, kennungen[0]!)).toBeUndefined();
    expect(await dateiLesen(k, kennungen[2]!)).toBeDefined();
    expect(await dateiLesen(k, hand)).toBeDefined();
    const u = await cacheUebersicht(k);
    expect(u.temporaer.anzahl).toBe(0);
    expect(u.fest.anzahl).toBe(2);
  });
});
