// Z4: the application state in the segmented store (`bv-stand:2` blocks `meta`, `eindeutig`, `koepfe`,
// `ausgaenge`, `zurueck`, `ketten`, `ausstehend`): round trip, pending own transactions kept apart from the
// confirmed state, migration of a stock without it, a damaged block reported.
import { testTresor, zaehlen, type TestTresor } from './tresorHilfe';
import { describe, expect, it } from 'vitest';
import { bestandLaden, bestandSpeichern, type Kasten } from '../../src/io/ablage';
import {
  eingaengeAnwenden,
  standPruefwert,
  type AnwendStand,
} from '../../src/logic/abgleich/anwenden';
import { vorgangKennung } from '../../src/logic/abgleich/vorgang';
import {
  anwendStandVon,
  ausstehendHinzufuegen,
  sichtBerechnen,
  standMitAnwend,
} from '../../src/logic/speicher/anwendstand';
import { kopfLesen, blockSlot } from '../../src/logic/speicher/segmente';
import type { Vereinsstand } from '../../src/logic/speicher/vereinsstand';
import { KT, TAG, kette, nachname, vorgang } from '../logic/abgleich/vollstandHilfen';
import { beispielstand } from '../logic/speicher/beispielstand';

function kasten(): Kasten & { tresor: TestTresor; puts: string[] } {
  const tresor = testTresor();
  const { puts } = zaehlen(tresor);
  return {
    tresor,
    puts,
    get: async () => undefined,
    put: async () => undefined,
    del: async () => undefined,
    holenOderAnlegen: async <T>(_k: string, neu: T) => neu,
  };
}

const mitStand = (b: AnwendStand['bestand']): Vereinsstand => ({
  ...beispielstand(),
  abbildung: { ...beispielstand().abbildung, bestand: b },
});

describe('application state in the store', () => {
  it('stock, confirmed state and pending transactions survive a write and a load', async () => {
    const { staende } = await kette(12);
    const bestaetigt = staende[12] as AnwendStand;
    const k = kasten();
    const jetzt = String(bestaetigt.bestand.objekte.get('p1')?.felder.nachname?.at(-1)?.wert);
    let rec = standMitAnwend(mitStand(bestaetigt.bestand), bestaetigt, []);
    rec = ausstehendHinzufuegen(rec, await vorgang('C', 1, [nachname(jetzt, 'eigen1')]));
    rec = ausstehendHinzufuegen(rec, await vorgang('C', 2, [nachname('eigen1', 'eigen2')]));
    await bestandSpeichern(k, rec);
    const g = await bestandLaden(k);
    expect(g.art).toBe('da');
    if (g.art !== 'da') return;
    expect(g.stand.anwend?.ausstehend.map((v) => vorgangKennung(v.kopf))).toEqual(['C:1', 'C:2']);
    const a = anwendStandVon(g.stand);
    expect(standPruefwert(a)).toBe(standPruefwert(bestaetigt));
    expect(a.ketten).toEqual(bestaetigt.ketten);
    // the confirmed stock is stored apart from the pending changes; the view puts them on top
    expect(a.bestand.objekte.get('p1')?.felder.nachname?.at(-1)?.wert).toBe(jetzt);
    const sicht = sichtBerechnen(a, g.stand.anwend?.ausstehend ?? [], TAG);
    expect(sicht.bestand.objekte.get('p1')?.felder.nachname?.at(-1)?.wert).toBe('eigen2');
  });

  it('a later receipt writes only the blocks that changed; pending ones that were confirmed drop out', async () => {
    const { staende, eingaenge } = await kette(8);
    const k = kasten();
    const eigen = await vorgang('C', 1, [nachname('n5', 'eigen')]);
    let rec = standMitAnwend(
      mitStand((staende[8] as AnwendStand).bestand),
      staende[8] as AnwendStand,
      [],
    );
    rec = ausstehendHinzufuegen(rec, eigen);
    await bestandSpeichern(k, rec);
    // the objects block is not rewritten when only the application part grows
    k.puts.length = 0;
    const r = eingaengeAnwenden(anwendStandVon(rec), [{ eingang: 9, vorgang: eigen }], () => KT);
    rec = standMitAnwend(rec, r.stand);
    expect(rec.anwend?.ausstehend).toHaveLength(0);
    await bestandSpeichern(k, rec);
    const g = await bestandLaden(k);
    if (g.art !== 'da') throw new Error('nicht geladen');
    expect(g.stand.anwend?.ausstehend).toHaveLength(0);
    expect(g.stand.anwend?.eingang).toBe(9);
    expect(g.stand.anwend?.geraete.get('C')?.letzteNr).toBe(1);
    expect(eingaenge).toHaveLength(8);
    const bloecke = k.puts.filter((p) => p.startsWith('bestand:b:'));
    expect(bloecke.length).toBeGreaterThan(0);
    expect(bloecke.length).toBeLessThan(10); // not all of them: the example club has many more blocks
  });

  it('a stock without application state (stored before Z4) loads as before and gets receipt 0', async () => {
    const k = kasten();
    await bestandSpeichern(k, beispielstand());
    const g = await bestandLaden(k);
    if (g.art !== 'da') throw new Error('nicht geladen');
    expect(g.stand.anwend).toBeUndefined();
    const a = anwendStandVon(g.stand);
    expect(a.eingang).toBe(0);
    // taking it into the merge model and storing it again
    await bestandSpeichern(k, standMitAnwend(g.stand, a, []));
    const g2 = await bestandLaden(k);
    if (g2.art !== 'da') throw new Error('nicht geladen');
    expect(g2.stand.anwend?.eingang).toBe(0);
    expect(g2.stand.anwend?.eindeutig.size).toBe(a.eindeutig.size);
  });

  it('a damaged application block is reported, nothing is overwritten', async () => {
    const { staende } = await kette(5);
    const k = kasten();
    await bestandSpeichern(
      k,
      standMitAnwend(mitStand((staende[5] as AnwendStand).bestand), staende[5] as AnwendStand, []),
    );
    const kopf = kopfLesen((await k.tresor.lesenText('bestand')) ?? '');
    if (kopf.art !== 'v2') throw new Error('kein v2');
    const meta = kopf.kopf.bloecke.find((b) => b.art === 'meta');
    expect(meta).toBeDefined();
    const slot = meta?.slot ?? blockSlot('x');
    const klar = (await k.tresor.lesenText(slot)) ?? '';
    const kaputt = klar.replace(/"eingang":5/, '"eingang":6');
    expect(kaputt).not.toBe(klar);
    await k.tresor.schreiben(slot, kaputt);
    const g = await bestandLaden(k);
    expect(g.art).toBe('unlesbar'); // the check value of the block no longer fits
  });
});
