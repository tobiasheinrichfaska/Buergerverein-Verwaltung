// The calculator: worker path against the direct path (same results), progress, cancel, end, fallback, errors
// of a call to the main thread, nothing left behind. The worker's code runs on a real MessageChannel.
import { afterEach, describe, expect, it } from 'vitest';
import { bestandSpeichern } from '../../../src/io/ablage';
import { Maschine } from '../../../src/io/abgleich/maschine';
import {
  vereinsZugangLaden,
  vereinsZugangSpeichern,
  vereinsschluesselRohLaden,
} from '../../../src/io/abgleich/vereinsschluessel';
import { arbeitBeobachten, arbeitJetzt, type Arbeit } from '../../../src/io/arbeiter/fortschritt';
import { ArbeitAbgebrochen, ArbeiterNichtVerfuegbar } from '../../../src/io/arbeiter/protokoll';
import {
  RechnerArbeiter,
  RechnerAuto,
  RechnerDirekt,
  type Rechner,
} from '../../../src/io/arbeiter/rechner';
import { bestandLaden } from '../../../src/io/ablage';
import { ServerFehler } from '../../../src/io/server/client';
import { standPruefwert } from '../../../src/logic/abgleich/anwenden';
import { anwendStandVon } from '../../../src/logic/speicher/anwendstand';
import { beispielstand } from '../../logic/speicher/beispielstand';
import { antwortVon, fakeServer, geraetBauen, type FakeServer } from '../abgleich/hilfen';
import { LEERER_BESTAND } from '../../../src/logic/modell/typen';
import { testTresor } from '../tresorHilfe';
import { standardRechner, standardRechnerEinrichten } from '../../../src/io/arbeiter/rechner';
import { knotenArbeiter } from './hilfen';

const gesehen: Arbeit[] = [];
const ab = arbeitBeobachten(() => {
  const a = arbeitJetzt();
  if (a) gesehen.push(a);
});
afterEach(() => (gesehen.length = 0));
void ab;

async function gegruendet(server: FakeServer, rechner?: Rechner) {
  const a = await geraetBauen(server, 1, 'anna', rechner ? { rechner } : {});
  await bestandSpeichern(a.kasten, beispielstand());
  await a.maschine.gruenden({ benutzer: { kennung: 'anna', name: 'Anna' } });
  await a.maschine.abgleichen();
  return a;
}

/** A second device that joins with A's club key; the same protocol is replayed on each. */
async function beitreten(
  server: FakeServer,
  a: Awaited<ReturnType<typeof gegruendet>>,
  n: number,
  rechner?: Rechner,
) {
  const b = await geraetBauen(server, n, 'anna', rechner ? { rechner } : {});
  const roh = await vereinsschluesselRohLaden(a.kasten);
  const z = await vereinsZugangLaden(a.kasten);
  await vereinsZugangSpeichern(b.kasten, z?.verein ?? '', roh ?? new Uint8Array());
  await a.maschine.geraetAufnehmen(await antwortVon(b, `Gerät ${n}`), 'anna');
  await a.maschine.abgleichen();
  return b;
}

async function pruefwert(g: { kasten: Parameters<typeof bestandLaden>[0] }) {
  const r = await bestandLaden(g.kasten);
  if (r.art !== 'da') throw new Error('kein Bestand');
  return standPruefwert(anwendStandVon(r.stand));
}

describe('worker path = direct path', () => {
  it('two devices replay the same protocol, one in the worker, one directly: same check value, same full state', async () => {
    const server = fakeServer();
    const w = knotenArbeiter();
    const a = await gegruendet(server);
    const imArbeiter = await beitreten(server, a, 2, new RechnerArbeiter(w.erzeugen));
    const direkt = await beitreten(server, a, 3, new RechnerDirekt());
    const r1 = await imArbeiter.maschine.abgleichen();
    const r2 = await direkt.maschine.abgleichen();
    expect(r1.art).toBe('ok');
    expect(r2.art).toBe('ok');
    expect(w.z.gestartet).toBe(1);
    expect(w.z.gesendet).toContain('aufgabe');
    const p1 = await pruefwert(imArbeiter);
    expect(p1).toBe(await pruefwert(direkt));
    expect(p1).toBe(await pruefwert(a));
    // progress was reported while it ran, and is gone afterwards
    expect(gesehen.some((x) => x.was === 'anwenden' && x.von > 0)).toBe(true);
    expect(arbeitJetzt()).toBeUndefined();
    // the full state made in the worker (signature made on the main thread) is accepted like any other
    const abgelegt = await imArbeiter.maschine.vollstandSichern();
    expect(abgelegt.kopf.pruefwert).toBe(p1);
  });

  it('founding in the worker gives the same stock and chain as founding directly', async () => {
    const w = knotenArbeiter();
    const s1 = fakeServer();
    const s2 = fakeServer();
    const imArbeiter = await gegruendet(s1, new RechnerArbeiter(w.erzeugen));
    const direkt = await gegruendet(s2);
    expect(w.z.gesendet).toContain('aufgabe');
    expect(gesehen.some((x) => x.was === 'gruendung')).toBe(true);
    // the club ids differ (random); the stock after the round has the same size on both
    const n = async (g: typeof direkt) => {
      const r = await bestandLaden(g.kasten);
      if (r.art !== 'da') throw new Error('kein Bestand');
      const st = anwendStandVon(r.stand).bestand;
      return { objekte: st.objekte.size, protokoll: st.protokoll.length };
    };
    expect(await n(imArbeiter)).toEqual(await n(direkt));
    expect(s1.pakete.length).toBe(s2.pakete.length);
  });
});

describe('calculator behaviour', () => {
  const ein = {
    stand: undefined as never,
    verein: 'v',
    geraet: 'g',
    vereinsschluessel: new Uint8Array(32),
    jetzt: 'x',
  };

  it('an end of the worker (lock) fails the running task and leaves no worker behind', async () => {
    const w = knotenArbeiter();
    const r = new RechnerArbeiter(w.erzeugen);
    // a founding whose signing never answers
    const hängt = r.ausfuehren(
      'gruendung',
      {
        bestand: LEERER_BESTAND,
        verein: 'v',
        geraet: 'g'.repeat(32),
        benutzer: { kennung: 'anna', name: 'Anna' },
        geraetDaten: {
          kennung: 'g'.repeat(32),
          name: 'G',
          signaturSchluessel: 'a',
          tauschSchluessel: 'b',
          pruefcode: 'c',
        },
        am: '2026-11-20T10:00:00',
      },
      { signieren: () => new Promise(() => undefined) },
    );
    await new Promise((x) => setTimeout(x, 30));
    r.beenden();
    await expect(hängt).rejects.toBeInstanceOf(ArbeitAbgebrochen);
    expect(w.z.beendet).toBe(1);
    expect(arbeitJetzt()).toBeUndefined();
    void ein;
  });

  it('a cancel signal stops the only task and ends the worker', async () => {
    const w = knotenArbeiter();
    const r = new RechnerArbeiter(w.erzeugen);
    const c = new AbortController();
    const p = r.ausfuehren(
      'vorbereiten',
      {
        pakete: [],
        verein: 'v',
        vereinsschluessel: new Uint8Array(32),
      },
      {},
      { abbruch: c.signal },
    );
    c.abort();
    await expect(p).rejects.toBeInstanceOf(ArbeitAbgebrochen);
    expect(w.z.beendet).toBe(1);
    await expect(
      r.ausfuehren(
        'vorbereiten',
        { pakete: [], verein: 'v', vereinsschluessel: new Uint8Array(32) },
        {},
        { abbruch: c.signal },
      ),
    ).rejects.toBeInstanceOf(ArbeitAbgebrochen);
  });

  it('direct: a cancel signal stops at the next progress report', async () => {
    const r = new RechnerDirekt();
    const c = new AbortController();
    c.abort();
    await expect(
      r.ausfuehren(
        'vorbereiten',
        { pakete: [], verein: 'v', vereinsschluessel: new Uint8Array(32) },
        {},
        { abbruch: c.signal },
      ),
    ).rejects.toBeInstanceOf(ArbeitAbgebrochen);
  });

  it('the worker rests: it ends itself after the idle time', async () => {
    const w = knotenArbeiter();
    const r = new RechnerArbeiter(w.erzeugen, 20);
    await r.ausfuehren('vorbereiten', {
      pakete: [],
      verein: 'v',
      vereinsschluessel: new Uint8Array(32),
    });
    expect(w.z.beendet).toBe(0);
    await new Promise((x) => setTimeout(x, 80));
    expect(w.z.beendet).toBe(1);
  });

  it('the error a call to the main thread threw comes back as it was (identity kept)', async () => {
    const w = knotenArbeiter();
    const r = new RechnerArbeiter(w.erzeugen);
    // a real package would be needed to reach the block call: make one through a founding
    const server = fakeServer();
    const a = await gegruendet(server);
    const roh = await vereinsschluesselRohLaden(a.kasten);
    const pakete = (await server.fuer(a.id).paketeHolen(0, 10)).pakete;
    const fehler = new ServerFehler('netz', 'kein Netz');
    // the founding of the example club has content blocks: opening its package asks for them
    const aus = r.ausfuehren(
      'vorbereiten',
      {
        pakete,
        verein: (await vereinsZugangLaden(a.kasten))?.verein ?? '',
        vereinsschluessel: roh as Uint8Array,
      },
      {
        block: async () => {
          throw fehler;
        },
      },
    );
    await expect(aus).rejects.toBe(fehler);
  });

  it('no worker available: the task and every later one run directly, with the same result', async () => {
    let versuche = 0;
    const auto = new RechnerAuto(() => {
      versuche++;
      throw new Error('worker-src blockiert');
    });
    expect(auto.art).toBe('arbeiter');
    const aus = await auto.ausfuehren('vorbereiten', {
      pakete: [],
      verein: 'v',
      vereinsschluessel: new Uint8Array(32),
    });
    expect(aus).toEqual([]);
    expect(auto.art).toBe('direkt');
    await auto.ausfuehren('vorbereiten', {
      pakete: [],
      verein: 'v',
      vereinsschluessel: new Uint8Array(32),
    });
    expect(versuche).toBe(1);
    expect(new RechnerAuto(undefined).art).toBe('direkt');
  });

  it('a worker that reports an error before it is ready counts as not available', async () => {
    const auto = new RechnerAuto(() => ({
      post: () => undefined,
      hoeren: () => undefined,
      beiFehler: (f) => queueMicrotask(() => f('CSP')),
      beenden: () => undefined,
    }));
    const aus = await auto.ausfuehren('vorbereiten', {
      pakete: [],
      verein: 'v',
      vereinsschluessel: new Uint8Array(32),
    });
    expect(aus).toEqual([]);
    expect(auto.art).toBe('direkt');
    void ArbeiterNichtVerfuegbar;
  });

  it('a Machine whose worker is switched off during a round still completes it', async () => {
    const server = fakeServer();
    const a = await gegruendet(server);
    const auto = new RechnerAuto(() => {
      throw new Error('kein Worker');
    });
    const b = await beitreten(server, a, 2, auto);
    expect((await b.maschine.abgleichen()).art).toBe('ok');
    expect(await pruefwert(b)).toBe(await pruefwert(a));
  });
});

void Maschine;

describe('lock and logout', () => {
  it('closing the vault (logout, lock, wipe) ends the page worker and its running task', async () => {
    const w = knotenArbeiter();
    standardRechnerEinrichten(w.erzeugen);
    const r = standardRechner();
    const laeuft = r.ausfuehren('vorbereiten', {
      pakete: [],
      verein: 'v',
      vereinsschluessel: new Uint8Array(32),
    });
    await laeuft;
    expect(w.z.gestartet).toBe(1);
    testTresor().schliessen(); // a logout of any vault ends the session
    expect(w.z.beendet).toBe(1);
    standardRechnerEinrichten(() => {
      throw new Error('aus');
    });
  });
});
