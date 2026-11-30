// Z4: full states on the server through an injectable client (a fake that behaves like the server: one slot
// per calendar day, the last one written wins, listing newest first), and measurements for the example club.
import { testTresor } from './tresorHilfe';
import { describe, expect, it } from 'vitest';
import type { Kasten } from '../../src/io/ablage';
import {
  VollstandAblegenFehler,
  browserPacker,
  letzterVollstand,
  vollstandAblegen,
  vollstandHolenUndLaden,
  vollstandId,
  vollstandWennFaellig,
  type VollstandServer,
} from '../../src/io/vollstand';
import { standPruefwert, type AnwendStand } from '../../src/logic/abgleich/anwenden';
import { markenPruefen, markeErzeugen } from '../../src/logic/abgleich/vollstand';
import { sha256Hex } from '../../src/logic/server/protokoll';
import { anwendStandVon } from '../../src/logic/speicher/anwendstand';
import { VEREIN, datenschluessel, geraetBauen, kette } from '../logic/abgleich/vollstandHilfen';
import { beispielstand } from '../logic/speicher/beispielstand';

function fakeServer(wer = 'A') {
  const slots = new Map<string, { bytes: Uint8Array; geraet: string; zeit: number }>();
  let zeit = 1_700_000_000;
  const aufrufe: string[] = [];
  const server: VollstandServer = {
    vollstandLegen: async (id, bytes) => {
      aufrufe.push(`legen ${id}`);
      slots.set(id, { bytes: new Uint8Array(bytes), geraet: wer, zeit: ++zeit });
      return { id, groesse: bytes.length, sha256: await sha256Hex(bytes) };
    },
    vollstandListe: async () =>
      [...slots.entries()]
        .sort((a, b) => (a[0] < b[0] ? 1 : -1))
        .map(([id, s]) => ({
          id,
          groesse: s.bytes.length,
          sha256: '0'.repeat(64),
          geraet: s.geraet,
          zeit: s.zeit,
        })),
    vollstandHolen: async (id) => {
      const s = slots.get(id);
      if (!s) throw new Error('nicht da');
      return new Uint8Array(s.bytes);
    },
  };
  return { server, slots, aufrufe };
}

function mapKasten(): Kasten {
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

describe('browser packer', () => {
  it('round trip, and it refuses to unpack more than allowed', async () => {
    const klar = new TextEncoder().encode('abc'.repeat(100_000));
    const g = await browserPacker.packen(klar);
    expect(g.length).toBeLessThan(klar.length / 10);
    expect(await browserPacker.entpacken(g, klar.length)).toEqual(klar);
    await expect(browserPacker.entpacken(g, 1000)).rejects.toThrow(/entpackt/);
    await expect(browserPacker.entpacken(new Uint8Array([1, 2, 3, 4]), 1000)).rejects.toThrow();
  });
});

describe('lay a full state on the server and fetch it again', () => {
  it('round trip with a second device confirming; a re-enabled device ends with the same state', async () => {
    const { server } = fakeServer();
    const schluessel = await datenschluessel();
    const a = await geraetBauen('A');
    const b = await geraetBauen('B');
    const { staende } = await kette(30);
    const s = staende[30] as AnwendStand;
    const kasten = mapKasten();
    const jetzt = new Date('2026-11-20T10:00:00Z');
    const r = await vollstandAblegen({
      server,
      stand: s,
      verein: VEREIN,
      geraet: 'A',
      schluessel,
      signierer: a.signierer,
      jetzt,
      kasten,
    });
    expect(r.id).toBe('2026-11-20');
    expect(r.kopf.eingang).toBe(30);
    expect(r.bytes).toBeGreaterThan(0);
    expect(await letzterVollstand(kasten)).toEqual({ eingang: 30, zeitMs: jetzt.getTime() });
    expect(vollstandId(jetzt)).toBe('2026-11-20');

    const mB = await markeErzeugen(s, {
      verein: VEREIN,
      geraet: 'B',
      nr: 1,
      benutzer: 'u-B',
      seite: 'geraete',
      geraetezeit: '2026-11-20T10:00:00',
      signierer: b.signierer,
    });
    const schluesselVon = (g: string) => ({ A: a, B: b })[g as 'A' | 'B']?.code.signaturSchluessel;
    const marken = await markenPruefen([mB], schluesselVon);
    const g = await vollstandHolenUndLaden({
      server,
      verein: VEREIN,
      schluessel,
      schluesselVon,
      marken,
      eigenesGeraet: 'C',
    });
    expect(g.art).toBe('geladen');
    if (g.art === 'geladen') expect(standPruefwert(g.stand)).toBe(standPruefwert(s));

    // without the mark: not confirmed, the new device replays from the beginning
    const ohne = await vollstandHolenUndLaden({
      server,
      verein: VEREIN,
      schluessel,
      schluesselVon,
      marken: [],
    });
    expect(ohne).toMatchObject({ art: 'keiner' });
    // a device whose key this one does not know: not usable
    const fremd = await vollstandHolenUndLaden({
      server,
      verein: VEREIN,
      schluessel,
      schluesselVon: () => undefined,
      marken,
    });
    expect(fremd).toMatchObject({ art: 'keiner' });
    // another club's full state is refused
    const andererVerein = await vollstandHolenUndLaden({
      server,
      verein: 'v-2',
      schluessel,
      schluesselVon,
      marken,
    });
    expect(andererVerein.art).toBe('keiner');
  });

  it("does not overwrite today's full state of another device; replaces its own", async () => {
    const { server, slots } = fakeServer();
    const schluessel = await datenschluessel();
    const a = await geraetBauen('A');
    const { staende } = await kette(5);
    const jetzt = new Date('2026-11-20T10:00:00Z');
    const eigen = (geraet: string) => ({
      server,
      stand: staende[5] as AnwendStand,
      verein: VEREIN,
      geraet,
      schluessel,
      signierer: a.signierer,
      jetzt,
    });
    await vollstandAblegen(eigen('A'));
    const e = slots.get('2026-11-20');
    if (e) e.geraet = 'B';
    await expect(vollstandAblegen(eigen('A'))).rejects.toThrow(VollstandAblegenFehler);
    if (e) e.geraet = 'A';
    await expect(vollstandAblegen(eigen('A'))).resolves.toBeDefined();
  });

  it('a server that reports another content is not believed', async () => {
    const { server } = fakeServer();
    const lueger: VollstandServer = {
      ...server,
      vollstandLegen: async (id, x) => ({
        ...(await server.vollstandLegen(id, x)),
        sha256: 'f'.repeat(64),
      }),
    };
    const a = await geraetBauen('A');
    const { staende } = await kette(3);
    await expect(
      vollstandAblegen({
        server: lueger,
        stand: staende[3] as AnwendStand,
        verein: VEREIN,
        geraet: 'A',
        schluessel: await datenschluessel(),
        signierer: a.signierer,
      }),
    ).rejects.toThrow(/anderen Inhalt/);
  });

  it('when due: only with the right, only after 500 transactions or 30 days', async () => {
    const { server } = fakeServer();
    const a = await geraetBauen('A');
    const { staende } = await kette(6);
    const basis = {
      server,
      stand: staende[6] as AnwendStand,
      verein: VEREIN,
      geraet: 'A',
      schluessel: await datenschluessel(),
      signierer: a.signierer,
      kasten: mapKasten(),
      jetzt: new Date('2026-11-20T10:00:00Z'),
    };
    expect(await vollstandWennFaellig({ ...basis, hatRecht: false })).toBeUndefined();
    expect(await vollstandWennFaellig({ ...basis, hatRecht: true })).toBeDefined(); // the first one
    expect(await vollstandWennFaellig({ ...basis, hatRecht: true })).toBeUndefined(); // nothing new
    const spaeter = {
      ...basis,
      jetzt: new Date('2026-12-25T10:00:00Z'),
      stand: staende[6] as AnwendStand,
    };
    expect(await vollstandWennFaellig({ ...spaeter, hatRecht: true })).toBeUndefined(); // no news, 35 days
  });
});

describe('measurements for the example club', () => {
  it('size and time of a full state of the example club stay small', async () => {
    const a = await geraetBauen('A');
    const schluessel = await datenschluessel();
    const stand: AnwendStand = anwendStandVon(beispielstand());
    const { server } = fakeServer();
    const t0 = performance.now();
    const r = await vollstandAblegen({
      server,
      stand,
      verein: VEREIN,
      geraet: 'A',
      schluessel,
      signierer: a.signierer,
    });
    const ablegenMs = performance.now() - t0;
    const t1 = performance.now();
    const g = await vollstandHolenUndLaden({
      server,
      verein: VEREIN,
      schluessel,
      schluesselVon: () => a.code.signaturSchluessel,
      marken: [{ geraet: 'B', eingang: 0, pruefwert: r.kopf.pruefwert, kennung: 'B:1' }],
    });
    const ladenMs = performance.now() - t1;
    expect(g.art).toBe('geladen');
    if (g.art === 'geladen') expect(standPruefwert(g.stand)).toBe(standPruefwert(stand));
    const klar =
      JSON.stringify([...stand.bestand.objekte.values()]).length +
      JSON.stringify(stand.bestand.protokoll).length;
    console.info(
      `Vollstand Beispielverein: ${stand.bestand.objekte.size} Objekte, ${stand.bestand.protokoll.length} Protokollzeilen, ` +
        `unverpackt ca. ${(klar / 1024).toFixed(0)} KB, Block ${(r.bytes / 1024).toFixed(0)} KB, ` +
        `erzeugen ${r.erzeugenMs.toFixed(0)} ms, ablegen gesamt ${ablegenMs.toFixed(0)} ms, holen+prüfen+laden ${ladenMs.toFixed(0)} ms`,
    );
    expect(r.bytes).toBeLessThan(8 * 1024 * 1024);
    expect(ablegenMs).toBeLessThan(30_000);
    expect(ladenMs).toBeLessThan(30_000);
  });
});
