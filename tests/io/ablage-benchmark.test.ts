/* eslint-disable @typescript-eslint/no-non-null-assertion */
// Benchmark (no time assertion; the numbers go into the report): one change to a stock of about
// 15 MB — before (whole stock as one text) against now (segments). Run with `BV_BENCH=1`.
import { testTresor } from './tresorHilfe';
import { describe, expect, it } from 'vitest';
import { bestandLaden, bestandSpeichern, type Kasten } from '../../src/io/ablage';
import { aendern } from '../../src/logic/modell/bestand';
import type { Aenderung, Bestand, Objekt } from '../../src/logic/modell/typen';
import { standText, type Vereinsstand } from '../../src/logic/speicher/vereinsstand';
import { beispielstand } from '../logic/speicher/beispielstand';

function kasten(): Kasten {
  return {
    tresor: testTresor(),
    get: async () => undefined,
    put: async () => undefined,
    del: async () => undefined,
    holenOderAnlegen: async <T>(_k: string, neu: T) => neu,
  };
}

function riesenStand(): Vereinsstand {
  const basis = beispielstand();
  const orig = [...basis.abbildung.bestand.objekte.values()];
  const objekte = new Map<string, Objekt>();
  for (let i = 0; i < 17000; i++) {
    const o = orig[i % orig.length]!;
    objekte.set(`${o.id}~${i}`, { ...o, id: `${o.id}~${i}` });
  }
  const erste = [...objekte.values()][0]!;
  const protokoll: Aenderung[] = [];
  for (let i = 0; i < 22000; i++)
    protokoll.push({
      id: `a${i}`,
      objektId: erste.id,
      feld: 'nachname',
      vorher: [],
      nachher: [
        { wert: `Wert ${i} ${'x'.repeat(100)}`, erfasstAm: '2026-01-01T00:00:00', quelle: 'app' },
      ],
      erfasstAm: '2026-01-01T00:00:00',
      erfasstVon: 'benutzer',
      geraet: 'g1',
      quelle: 'app',
      status: 'angewendet',
    });
  const b: Bestand = { objekte, protokoll };
  return { ...basis, abbildung: { ...basis.abbildung, bestand: b } };
}

describe.skipIf(!process.env.BV_BENCH)('write time at about 15 MB', () => {
  it('one change: whole stock vs segments', async () => {
    const stand = riesenStand();
    const mb = (standText(stand).length / 1024 / 1024).toFixed(1);
    const erste = [...stand.abbildung.bestand.objekte.values()].at(-1)!;
    const b2 = aendern(
      stand.abbildung.bestand,
      'bench-neu',
      erste.id,
      'nachname',
      [{ wert: 'Neu', erfasstAm: '2026-02-01T00:00:00', quelle: 'app' }],
      { am: '2026-02-01T00:00:00' },
    );
    const stand2: Vereinsstand = { ...stand, abbildung: { ...stand.abbildung, bestand: b2 } };

    // before: serialise + encrypt + store the whole stock, every time
    const k1 = kasten();
    let t = performance.now();
    await k1.tresor?.schreiben('bestand-ganz', standText(stand2));
    const vorher = performance.now() - t;

    // now: first write (everything), then one change
    const k2 = kasten();
    t = performance.now();
    await bestandSpeichern(k2, stand);
    const erstes = performance.now() - t;
    t = performance.now();
    await bestandSpeichern(k2, stand2);
    const nachher = performance.now() - t;
    t = performance.now();
    const g = await bestandLaden(k2);
    const laden = performance.now() - t;
    expect(g.art).toBe('da');
    console.log(
      `BENCH stock ${mb} MB JSON: whole-stock write ${vorher.toFixed(0)} ms; ` +
        `segments: first write ${erstes.toFixed(0)} ms, one change ${nachher.toFixed(0)} ms, load ${laden.toFixed(0)} ms`,
    );
  }, 300000);
});
