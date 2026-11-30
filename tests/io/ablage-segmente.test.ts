/* eslint-disable @typescript-eslint/no-non-null-assertion */
// The stock in segments (`bv-stand:2`) as blobs of the vault: round trip, only affected blocks written, a crash
// while writing leaves a readable stock, the old single-text format is refused, a damaged block is reported.
import {
  rohBytes,
  testTresor,
  testTresorAn,
  zaehlen,
  type TestTresor,
  type Zaehlung,
} from './tresorHilfe';
import { describe, expect, it } from 'vitest';
import {
  PLATZ_BESTAND,
  bestandLaden,
  bestandSpeichern,
  bestandVerwerfen,
  type Kasten,
} from '../../src/io/ablage';
import { aendern } from '../../src/logic/modell/bestand';
import type { Bestand, Objekt } from '../../src/logic/modell/typen';
import {
  OBJEKTE_JE_BLOCK,
  PROTOKOLL_JE_BLOCK,
  bloeckeEntwerfen,
  kopfLesen,
} from '../../src/logic/speicher/segmente';
import { standText, type Vereinsstand } from '../../src/logic/speicher/vereinsstand';
import { beispielstand } from '../logic/speicher/beispielstand';

type Zaehl = Kasten & { tresor: TestTresor } & Zaehlung;

/** In-memory vault counting writes; `bis` = number of writes allowed before every put fails. */
function kasten(): Zaehl {
  const tresor = testTresor();
  const z = zaehlen(tresor);
  const k = {
    tresor,
    get puts() {
      return z.puts;
    },
    get dels() {
      return z.dels;
    },
    get bis() {
      return z.bis;
    },
    set bis(n: number) {
      z.bis = n;
    },
    get: async () => undefined,
    put: async () => undefined,
    del: async () => undefined,
    holenOderAnlegen: async <T>(_k: string, neu: T) => neu,
  };
  return k as Zaehl;
}

/** The same stored data seen by another page object of the app (no in-memory memory of earlier writes). */
const andereSicht = (k: Zaehl): Kasten => ({ ...k, tresor: testTresorAn(k.tresor.env) });

/** The example stock enlarged to several blocks of objects and change log. */
function grossStand(): Vereinsstand {
  const basis = beispielstand();
  const objekte = new Map<string, Objekt>();
  const orig = [...basis.abbildung.bestand.objekte.values()];
  for (let i = 0; objekte.size < OBJEKTE_JE_BLOCK * 3 + 10; i++) {
    const o = orig[i % orig.length]!;
    objekte.set(`${o.id}~${i}`, { ...o, id: `${o.id}~${i}` });
  }
  let b: Bestand = { objekte, protokoll: [] };
  const erste = [...objekte.values()][0]!;
  for (let i = 0; i < PROTOKOLL_JE_BLOCK + 20; i++)
    b = aendern(
      b,
      `a${i}`,
      erste.id,
      `feld${i % 3}`,
      [{ wert: `w${i}`, erfasstAm: '2026-01-01T00:00:00', quelle: 'app' }],
      { am: '2026-01-01T00:00:00' },
    );
  return { ...basis, abbildung: { ...basis.abbildung, bestand: b } };
}

const blockNamen = (k: Zaehl) =>
  [...k.tresor.env.blobs.keys()].filter((s) => s.startsWith('bestand:b:'));
const bloeckePuts = (k: Zaehl) => k.puts.filter((p) => p.startsWith('bestand:b:'));
const gleicherStand = (a: Vereinsstand, b: Vereinsstand) => expect(standText(a)).toBe(standText(b));

describe('stock in segments', () => {
  it('round trip, split into blocks, encrypted at rest', async () => {
    const k = kasten();
    const stand = grossStand();
    await bestandSpeichern(k, stand);
    const g = await bestandLaden(k);
    expect(g.art).toBe('da');
    if (g.art === 'da') gleicherStand(g.stand, stand);
    const bloecke = blockNamen(k);
    expect(bloecke.length).toBe(bloeckeEntwerfen(stand).length);
    expect(bloecke.length).toBeGreaterThan(5);
    for (const t of rohBytes(k.tresor.env)) expect(t).not.toContain('"wert"');
    expect(await k.tresor.auflisten('bestand:b:')).toEqual(bloecke.sort());
  });

  it('an empty stock (no objects, no log) round-trips', async () => {
    const k = kasten();
    const basis = beispielstand();
    const leer: Vereinsstand = {
      ...basis,
      abbildung: {
        bestand: { objekte: new Map(), protokoll: [] },
        pruefprotokoll: [],
        vergleich: {},
      },
    };
    await bestandSpeichern(k, leer);
    const g = await bestandLaden(k);
    expect(g.art).toBe('da');
    if (g.art === 'da') gleicherStand(g.stand, leer);
  });

  it('a change writes only the affected blocks (and not at all when nothing changed)', async () => {
    const k = kasten();
    const stand = grossStand();
    await bestandSpeichern(k, stand);
    const gesamt = bloeckePuts(k).length;
    k.puts.length = 0;

    // nothing changed: nothing written
    await bestandSpeichern(k, stand);
    expect(k.puts).toEqual([]);

    // one change to the LAST object: one object block + the last log block (appended)
    const b = stand.abbildung.bestand;
    const letzte = [...b.objekte.values()].at(-1)!;
    const b2 = aendern(
      b,
      'neu1',
      letzte.id,
      'nachname',
      [{ wert: 'Neu', erfasstAm: '2026-02-01T00:00:00', quelle: 'app' }],
      { am: '2026-02-01T00:00:00' },
    );
    const stand2: Vereinsstand = { ...stand, abbildung: { ...stand.abbildung, bestand: b2 } };
    await bestandSpeichern(k, stand2);
    expect(bloeckePuts(k).length).toBe(2);
    expect(gesamt).toBeGreaterThan(4);
    expect(k.dels.length).toBe(2); // the two superseded blocks
    // exactly as many blocks stored as the head names, no orphans
    expect(blockNamen(k).length).toBe(gesamt);

    // a second round with the loaded stock (cache from the load) writes only what changed again
    const g = await bestandLaden(k);
    expect(g.art).toBe('da');
    k.puts.length = 0;
    if (g.art === 'da') {
      await bestandSpeichern(k, g.stand);
      expect(k.puts).toEqual([]);
      gleicherStand(g.stand, stand2);
    }
  });

  it('a store without the in-memory cache (another page object) still skips unchanged blocks', async () => {
    const k = kasten();
    const stand = grossStand();
    await bestandSpeichern(k, stand);
    k.puts.length = 0;
    // same data, a vault object the module has never seen: unchanged blocks are found by checksum
    await bestandSpeichern(andereSicht(k), stand);
    expect(bloeckePuts(k)).toEqual([]);
  });

  it('a crash at any point of a write leaves a complete stock: the old or the new one', async () => {
    const stand = grossStand();
    const b = stand.abbildung.bestand;
    const erste = [...b.objekte.values()][0]!;
    const b2 = aendern(
      b,
      'neu2',
      erste.id,
      'nachname',
      [{ wert: 'Crash', erfasstAm: '2026-02-01T00:00:00', quelle: 'app' }],
      { am: '2026-02-01T00:00:00' },
    );
    const stand2: Vereinsstand = { ...stand, abbildung: { ...stand.abbildung, bestand: b2 } };
    // how many writes does the change take?
    const probe = kasten();
    await bestandSpeichern(probe, stand);
    probe.puts.length = 0;
    await bestandSpeichern(probe, stand2);
    const n = probe.puts.length;
    expect(n).toBeGreaterThanOrEqual(3); // two blocks and the head

    for (let bis = 0; bis < n; bis++) {
      const k = kasten();
      await bestandSpeichern(k, stand);
      k.puts.length = 0;
      k.bis = bis;
      await expect(bestandSpeichern(k, stand2)).rejects.toThrow(/Test/);
      k.bis = Infinity;
      // reading from a store object the module has no memory of
      const g = await bestandLaden(andereSicht(k));
      expect(g.art, `crash after ${bis} writes`).toBe('da');
      if (g.art === 'da') gleicherStand(g.stand, stand); // the head is the last write: before it the old stock stands
      // the next write succeeds, cleans up the orphans and ends with exactly the used blocks
      await bestandSpeichern(k, stand2);
      const g2 = await bestandLaden(k);
      expect(g2.art).toBe('da');
      if (g2.art === 'da') gleicherStand(g2.stand, stand2);
      expect(await k.tresor.lesen(PLATZ_BESTAND)).toBeDefined();
      expect(blockNamen(k).length).toBe(bloeckeEntwerfen(stand2).length);
    }
  });

  it('a crash while sweeping the superseded blocks (after the head) leaves the new stock; the next write sweeps', async () => {
    const stand = grossStand();
    const b = stand.abbildung.bestand;
    const erste = [...b.objekte.values()][0]!;
    const b2 = aendern(
      b,
      'neu3',
      erste.id,
      'nachname',
      [{ wert: 'Fegen', erfasstAm: '2026-02-01T00:00:00', quelle: 'app' }],
      { am: '2026-02-01T00:00:00' },
    );
    const stand2: Vereinsstand = { ...stand, abbildung: { ...stand.abbildung, bestand: b2 } };
    const k = kasten();
    await bestandSpeichern(k, stand);
    const gesamt = blockNamen(k).length;
    const entfernen = k.tresor.entfernen.bind(k.tresor);
    k.tresor.entfernen = () => Promise.reject(new Error('Entfernen schlägt fehl (Test)'));
    // R5B-5: the head is written, so the stock is stored: no failed write (the caller would take the stored
    // change back and „try again“ would make it twice)
    await expect(bestandSpeichern(k, stand2)).resolves.toBeUndefined();
    k.tresor.entfernen = entfernen;
    const g = await bestandLaden(andereSicht(k));
    expect(g.art).toBe('da');
    if (g.art === 'da') gleicherStand(g.stand, stand2);
    expect(blockNamen(k).length).toBeGreaterThan(gesamt); // the superseded blocks are still there
    await bestandSpeichern(k, stand2);
    expect(blockNamen(k).length).toBe(gesamt);
  });

  it('the old single-text format bv-stand:1 is no longer read: reported, not overwritten', async () => {
    const k = kasten();
    await k.tresor.schreiben(PLATZ_BESTAND, standText(grossStand()));
    const g = await bestandLaden(k);
    expect(g.art).toBe('unlesbar');
    expect(blockNamen(k)).toEqual([]);
    expect(await k.tresor.lesenText(PLATZ_BESTAND)).toContain('bv-stand:1');
  });

  it('a damaged, missing or swapped block is reported with its place; nothing is overwritten', async () => {
    const k = kasten();
    const stand = grossStand();
    await bestandSpeichern(k, stand);
    const u = kopfLesen((await k.tresor.lesenText(PLATZ_BESTAND)) ?? '');
    if (u.art !== 'v2') throw new Error('v2 erwartet');
    const e = u.kopf.bloecke[1]!;

    // a changed byte in the stored block (the vault's own authentication catches it)
    const stuecke = [...k.tresor.env.blobs.keys()].filter((s) => s.startsWith(`~${e.slot}#`));
    expect(stuecke.length).toBe(1);
    const original = k.tresor.env.blobs.get(stuecke[0]!)!;
    const ct = new Uint8Array(original.ct).slice();
    ct[3] = (ct[3] ?? 0) ^ 1;
    k.tresor.env.blobs.set(stuecke[0]!, { ...original, ct });
    const g = await bestandLaden(k);
    expect(g.art).toBe('unlesbar');
    if (g.art === 'unlesbar') expect(g.grund).toContain(`Block ${e.art} ${e.nr}`);
    k.tresor.env.blobs.set(stuecke[0]!, original);

    const kopfSatz = k.tresor.env.blobs.get(e.slot)!;
    k.tresor.env.blobs.delete(e.slot);
    const g2 = await bestandLaden(k);
    expect(g2).toEqual({
      art: 'unlesbar',
      grund: `Block ${e.art} ${e.nr} fehlt im Speicher dieses Geräts.`,
    });
    k.tresor.env.blobs.set(e.slot, kopfSatz);

    // a validly encrypted block with other content under the same name: the checksum catches it
    await k.tresor.schreiben(e.slot, '{"art":"x"}');
    const g3 = await bestandLaden(k);
    expect(g3.art).toBe('unlesbar');
    if (g3.art === 'unlesbar') expect(g3.grund).toContain('Prüfsumme');
  });

  it('verwerfen removes every block and the head, the logged-in vault stays open', async () => {
    const k = kasten();
    await bestandSpeichern(k, grossStand());
    await bestandVerwerfen(k);
    expect([...k.tresor.env.blobs.keys()].filter((s) => s.includes('bestand'))).toEqual([]);
    expect(await bestandLaden(k)).toEqual({ art: 'leer' });
    expect(k.tresor.offen()).toBe(true);
  });
});
