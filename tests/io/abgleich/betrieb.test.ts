// The runner of the sync (`Betrieb`, #20b): phases, the rounds (start, after an own action, on the clock),
// offline and failure texts, a server block, and what the pages „Geräte“ and „Benutzer“ do through the
// machine (found, couple, block, replace a blocked device, users). Against the stand-in server of `hilfen.ts`.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bestandLaden, bestandSpeichern, schreibsperreSetzen } from '../../../src/io/ablage';
import { aenderungAusfuehren } from '../../../src/io/abgleich/aktion';
import { objektAnlegen } from '../../../src/logic/modell/bestand';
import {
  abgleichMaschine,
  abgleichAktivSetzen,
  aktionAusfuehren,
} from '../../../src/io/abgleich/aktion';
import { PLATZ_ANTWORT, type Betrieb } from '../../../src/io/abgleich/betrieb';
import {
  vereinsZugangSpeichern,
  vereinsschluesselRohLaden,
  vereinsZugangLaden,
} from '../../../src/io/abgleich/vereinsschluessel';
import {
  benutzerAnlegenAktion,
  benutzerSperrenAktion,
  benutzerSperrenMeldung,
  antwortPruefen,
  geraetAufnehmen,
  geraeteSchluessel,
  geraetSperrenAktion,
  geraetSperrenMeldung,
  kopplungAnbieten,
  vereinGruenden,
} from '../../../src/io/abgleich/verwaltung';
import { ausgangAnzeigen } from '../../../src/io/ausgang';
import { ServerFehler } from '../../../src/io/server/client';
import { NichtAufgenommen } from '../../../src/io/abgleich/maschine';
import { standPruefwert } from '../../../src/logic/abgleich/anwenden';
import {
  markenAnsicht,
  vereinsBenutzer,
  vereinsGeraete,
} from '../../../src/logic/abgleich/betrieb';
import { antwortText, kopplungOeffnen } from '../../../src/logic/abgleich/koppeln';
import { geraetStatus } from '../../../src/logic/rechte/vertrauen';
import { anwendStandVon } from '../../../src/logic/speicher/anwendstand';
import type { Vereinsstand } from '../../../src/logic/speicher/vereinsstand';
import { beispielstand } from '../../logic/speicher/beispielstand';
import {
  antwortVon,
  betriebBauen,
  fakeServer,
  geraetBauen,
  type FakeServer,
  type TestGeraet,
} from './hilfen';

const NEU = {
  nachname: 'Neumann',
  vorname: 'Nora',
  eintritt: '2026-01-01',
  mitgliedsnummer: '9001',
};
const TAG = new Date().toISOString().slice(0, 10);
const laufende: Betrieb[] = [];

afterEach(() => {
  vi.useRealTimers();
  for (const b of laufende.splice(0)) b.beenden();
  abgleichAktivSetzen(undefined);
});

async function record(g: TestGeraet): Promise<Vereinsstand> {
  const r = await bestandLaden(g.kasten);
  if (r.art !== 'da') throw new Error('kein Bestand');
  return r.stand;
}

/** A device that founded the club (empty, or with the example club) and runs its rounds. */
async function gruender(server: FakeServer, mitBeispiel = false) {
  const a = await geraetBauen(server, 1);
  if (mitBeispiel) await bestandSpeichern(a.kasten, beispielstand());
  const bt = betriebBauen(server, a);
  laufende.push(bt);
  expect(await bt.neuPruefen()).toBe('kein-verein');
  await vereinGruenden(bt, {
    benutzer: { kennung: 'anna', name: 'Anna Arnold' },
    geraetename: 'Laptop',
    leer: !mitBeispiel,
  });
  await bt.anstossen();
  return { a, bt };
}

/** The new device B: key and club id as the coupling leaves them, entered by A like the page does. */
async function koppeln(
  server: FakeServer,
  a: TestGeraet,
  bt: Betrieb,
  n: number,
  benutzer = 'anna',
  ersetzt?: string,
) {
  const b = await geraetBauen(server, n, benutzer);
  const roh = (await vereinsschluesselRohLaden(a.kasten)) ?? new Uint8Array();
  await vereinsZugangSpeichern(b.kasten, (await vereinsZugangLaden(a.kasten))?.verein ?? '', roh);
  const antwort = await antwortText({
    ...(await antwortVon(b, `Gerät ${n}`)),
    verein: (await vereinsZugangLaden(a.kasten))?.verein ?? '',
  });
  // like the page: check, show the code, the person confirms it
  const { pruefcode } = await antwortPruefen(bt, antwort);
  await geraetAufnehmen(bt, antwort, {
    benutzer,
    ...(ersetzt ? { ersetzt } : {}),
    bestaetigt: pruefcode,
  });
  await bt.anstossen();
  const bb = betriebBauen(server, b, benutzer);
  laufende.push(bb);
  return { b, bb };
}

describe('phases and the status line', () => {
  it('not enrolled → no sync; enrolled → can found; founded → active, the pages go through the machine', async () => {
    const server = fakeServer();
    const g = await geraetBauen(server, 1);
    await g.kasten.del('geraet:serverAnmeldung');
    const bt = betriebBauen(server, g);
    laufende.push(bt);
    expect(await bt.neuPruefen()).toBe('kein-server');
    expect(abgleichMaschine()).toBeUndefined();
    const { a, bt: b2 } = await gruender(server);
    expect(b2.zustand().phase).toBe('aktiv');
    expect(abgleichMaschine()).toBe(b2.maschine());
    const z = b2.zustand();
    expect(z).toMatchObject({
      eingang: 1,
      ausstehend: 0,
      offline: false,
      aufgenommen: true,
      besitzer: 'anna',
    });
    expect(z.letzterErfolg).toBeDefined();
    expect(z.zeile.kurz).toMatch(/^Stand 1 · abgeglichen gerade eben$/);
    expect(z.zeile.stufe).toBe('ok');
    expect(a.id).toBe(z.geraet);
  });

  it('a device of another user is not the owner (the page shows the notice)', async () => {
    const { bt } = await gruender(fakeServer());
    expect(bt.istBesitzer('anna')).toBe(true);
    expect(bt.istBesitzer('Anna')).toBe(true);
    expect(bt.istBesitzer('berta')).toBe(false);
  });
});

describe('the rounds', () => {
  it('an own action is sent a moment later by itself and ends „übernommen“', async () => {
    const server = fakeServer();
    const { a } = await gruender(server);
    const bt = betriebBauen(server, a, 'anna', { verzoegerung: 40 });
    laufende.push(bt);
    await bt.neuPruefen();
    const m = bt.maschine();
    if (!m) throw new Error('keine Maschine');
    await aktionAusfuehren(m, 'mitglied-anlegen', NEU);
    await vi.waitFor(() => expect(bt.zustand().ausstehend).toBe(1), { timeout: 2000 });
    await vi.waitFor(() => expect(bt.zustand().ausstehend).toBe(0), { timeout: 10_000 });
    expect(bt.zustand().eingang).toBeGreaterThanOrEqual(2);
    expect((await ausgangAnzeigen(m.kasten))[0]?.art).toBe('uebernommen');
  });

  it('the clock brings what others did; a hidden page does not ask', async () => {
    const server = fakeServer();
    const { a, bt } = await gruender(server);
    const { b } = await koppeln(server, a, bt, 2);
    await b.maschine.abgleichen();
    await aktionAusfuehren(b.maschine, 'mitglied-anlegen', NEU);
    await b.maschine.abgleichen();
    const vor = bt.zustand().eingang;
    // a second runner on A with a fast clock
    const schnell = betriebBauen(server, a, 'anna', { takt: 30 });
    laufende.push(schnell);
    await schnell.neuPruefen();
    // wait for the result, not for a fixed time: a loaded PC needs far longer than the clock tick
    await vi.waitFor(() => expect(schnell.zustand().eingang).toBeGreaterThan(vor), {
      timeout: 60_000,
    });
    // hidden: only the round of the start, none on the clock. Every other runner on A is ended first AND its
    // round still under way is awaited: `beenden` stops the clock, not a round already talking to the server
    // (with the 30 ms clock one nearly always runs), and `bt` still holds the delayed send of the coupling
    // above (3 s). Under full-suite load either one landed in the window measured below (17 → 18).
    for (const r of [schnell, bt]) {
      const rest = r.anstossen();
      r.beenden();
      await rest;
    }
    const versteckt = betriebBauen(server, a, 'anna', { takt: 30, sichtbar: () => false });
    laufende.push(versteckt);
    await versteckt.neuPruefen();
    await versteckt.anstossen();
    await new Promise((r) => setTimeout(r, 100));
    const nachher = server.log.length;
    await new Promise((r) => setTimeout(r, 200));
    expect(server.log.length).toBe(nachher);
  });

  // why the test above awaits the rest: ending a runner does not cut off the round it is in
  it('a round already under way when the runner ends still reaches the server', async () => {
    const server = fakeServer();
    const { bt } = await gruender(server);
    const vor = server.log.length;
    const rest = bt.anstossen();
    bt.beenden();
    await rest;
    expect(server.log.length).toBeGreaterThan(vor);
    const danach = server.log.length;
    await bt.anstossen();
    expect(server.log.length).toBe(danach);
  });

  it('offline: friendly, nothing lost, goes later; a server error is told in words', async () => {
    const server = fakeServer();
    const { bt } = await gruender(server);
    const m = bt.maschine();
    if (!m) throw new Error('keine Maschine');
    let aus: 'netz' | 'server' | undefined = 'netz';
    server.hook = () => {
      if (aus) throw new ServerFehler(aus, 'x', aus === 'netz' ? 0 : 500);
    };
    await aktionAusfuehren(m, 'mitglied-anlegen', NEU);
    await bt.anstossen();
    let z = bt.zustand();
    expect(z).toMatchObject({ offline: true, ausstehend: 1 });
    expect(z.fehler).toBeUndefined();
    expect(z.zeile.kurz).toContain('offline');
    expect(z.zeile.lang).toMatch(/bleiben auf diesem Gerät/);
    aus = 'server';
    await bt.anstossen();
    z = bt.zustand();
    expect(z.offline).toBe(false);
    expect(z.fehler).toMatch(/Vereinsserver hat einen Fehler gemeldet/);
    expect(z.zeile.stufe).toBe('fehler');
    aus = undefined;
    await bt.anstossen();
    z = bt.zustand();
    expect(z).toMatchObject({ offline: false, ausstehend: 0 });
    expect(z.fehler).toBeUndefined();
  });

  it('a block by the club: the data are wiped, the pages go direct again, the lock page is shown', async () => {
    const server = fakeServer();
    const aufgerufen = vi.fn();
    const a = await geraetBauen(server, 1);
    const bt = betriebBauen(server, a, 'anna', { beiGesperrt: aufgerufen });
    laufende.push(bt);
    await bt.neuPruefen();
    await vereinGruenden(bt, { benutzer: { kennung: 'anna', name: 'Anna' }, leer: true });
    await bt.anstossen();
    server.gesperrt.add(a.id);
    await bt.anstossen();
    expect(bt.zustand().phase).toBe('gesperrt');
    expect(aufgerufen).toHaveBeenCalledTimes(1);
    expect(abgleichMaschine()).toBeUndefined();
    expect((await bestandLaden(a.kasten)).art).toBe('leer');
    expect(await vereinsZugangLaden(a.kasten)).toBeUndefined();
  });
});

describe('two tabs', () => {
  it('a reading tab does not sync; the tab that takes over writing runs one round first (offline is fine, a failure is not)', async () => {
    const server = fakeServer();
    const { a, bt } = await gruender(server);
    const { b, bb } = await koppeln(server, a, bt, 2);
    await bb.neuPruefen();
    await bb.anstossen();
    await aktionAusfuehren(b.maschine, 'mitglied-anlegen', NEU);
    await bb.anstossen();
    const eingang = bt.zustand().eingang;
    schreibsperreSetzen(true);
    try {
      const vor = server.log.length;
      await bt.anstossen();
      expect(server.log.length).toBe(vor);
      expect(bt.zustand().eingang).toBe(eingang);
      // taking over: one round (the page lifts the write flag for it first, as `abgleichKontext` does: the
      // vault refuses every write while the flag is set)
      const uebernehmen = async () => {
        schreibsperreSetzen(false);
        try {
          await bt.vorSchreiben();
        } finally {
          schreibsperreSetzen(true);
        }
      };
      await uebernehmen();
      expect(bt.zustand().eingang).toBeGreaterThan(eingang);
      // offline: no reason to stay read-only
      server.hook = () => {
        throw new ServerFehler('netz', 'x');
      };
      await expect(uebernehmen()).resolves.toBeUndefined();
      // another failure keeps the tab reading and says why
      server.hook = () => {
        throw new ServerFehler('server', 'x', 500);
      };
      await expect(uebernehmen()).rejects.toThrow(/Vereinsserver hat einen Fehler gemeldet/);
    } finally {
      server.hook = undefined;
      schreibsperreSetzen(false);
    }
  });
});

describe('the club: coupling, blocking, users', () => {
  it('the coupling text names user, devices and keys', async () => {
    const server = fakeServer();
    const { a, bt } = await gruender(server);
    const e = await kopplungAnbieten(bt, { benutzer: 'Anna', runden: 1000 });
    const k = await kopplungOeffnen(e.text, e.code, 1000);
    expect(k).toBeDefined();
    expect(k?.benutzer).toBe('anna');
    expect(k?.verein).toBe(e.verein);
    expect(k?.geraete?.map((g) => g.kennung)).toEqual([a.id]);
    expect(k?.ersetzt).toBeUndefined();
    expect(server.log.some((l) => l.startsWith('einladung'))).toBe(true);
  });

  it('couples B for berta, who is created first; the two see the same users and devices', async () => {
    const server = fakeServer();
    const { a, bt } = await gruender(server);
    await benutzerAnlegenAktion(bt, 'berta', 'Berta Bode');
    await bt.anstossen();
    const { b, bb } = await koppeln(server, a, bt, 2, 'berta');
    await bb.neuPruefen();
    await bb.anstossen();
    expect(bb.zustand()).toMatchObject({ phase: 'aktiv', besitzer: 'berta', aufgenommen: true });
    expect(bb.istBesitzer('berta')).toBe(true);
    const sa = (await a.maschine.anzeige()).abbildung.bestand;
    const sb = (await b.maschine.anzeige()).abbildung.bestand;
    expect(vereinsBenutzer(sa, TAG).map((u) => [u.kennung, u.status])).toEqual([
      ['anna', 'aktiv'],
      ['berta', 'aktiv'],
    ]);
    expect(vereinsBenutzer(sb, TAG)).toHaveLength(2);
    expect(
      vereinsGeraete(sb, bb.zustand().geraet, TAG).map((g) => [g.benutzer, g.eigenes]),
    ).toEqual([
      ['berta', true],
      ['anna', false],
    ]);
    // berta has no rights object yet: with rights, she works without any
    expect(standPruefwert(anwendStandVon(await record(a)))).toBe(
      standPruefwert(anwendStandVon(await record(b))),
    );
  });

  // R7B-1: the answer travels by any means; the inviting device recomputes the code and admits only the
  // code the person confirmed
  it('attack: an answer with swapped keys is not admitted, whether its code is left or recomputed', async () => {
    const server = fakeServer();
    const { a, bt } = await gruender(server);
    const verein = (await vereinsZugangLaden(a.kasten))?.verein ?? '';
    const b = await geraetBauen(server, 2);
    const angreifer = await geraetBauen(server, 3);
    const echt = await antwortText({ ...(await antwortVon(b, 'Gerät 2')), verein });
    const echterCode = (JSON.parse(echt) as { pruefcode: string }).pruefcode;
    const fremd = await antwortVon(angreifer, 'Gerät 2');
    const getauscht = JSON.stringify({
      ...(JSON.parse(echt) as Record<string, unknown>),
      signaturSchluessel: fremd.signaturSchluessel,
      tauschSchluessel: fremd.tauschSchluessel,
    });
    // the code left unchanged: refused before anything is shown or entered
    await expect(antwortPruefen(bt, getauscht)).rejects.toThrow(/Prüfcode passt nicht/);
    await expect(
      geraetAufnehmen(bt, getauscht, { benutzer: 'anna', bestaetigt: echterCode }),
    ).rejects.toThrow(/Prüfcode passt nicht/);
    // the code recomputed by the attacker: the page shows another code than device B does, and the
    // code B shows does not admit it
    const neuBerechnet = await antwortText({ ...fremd, geraetId: b.id, verein });
    const gezeigt = await antwortPruefen(bt, neuBerechnet);
    expect(gezeigt.pruefcode).not.toBe(echterCode);
    await expect(
      geraetAufnehmen(bt, neuBerechnet, { benutzer: 'anna', bestaetigt: echterCode }),
    ).rejects.toThrow(/bestätigte Prüfcode passt nicht/);
    await bt.anstossen();
    const sa = (await a.maschine.anzeige()).abbildung.bestand;
    expect(vereinsGeraete(sa, undefined, TAG).map((g) => g.kennung)).not.toContain(b.id);
    // the genuine answer with the code B shows is admitted; the stock keeps the computed code
    await geraetAufnehmen(bt, echt, { benutzer: 'anna', bestaetigt: echterCode });
    await bt.anstossen();
    const nachher = (await a.maschine.anzeige()).abbildung.bestand;
    expect(vereinsGeraete(nachher, undefined, TAG).find((g) => g.kennung === b.id)?.pruefcode).toBe(
      echterCode,
    );
    expect(geraetStatus(nachher, b.id)).toBe('aktiv');
  });

  it('a freshly coupled device keeps its answer for the inviting device until that device has entered it', async () => {
    const server = fakeServer();
    const { a, bt } = await gruender(server);
    const b = await geraetBauen(server, 2);
    const verein = (await vereinsZugangLaden(a.kasten))?.verein ?? '';
    await vereinsZugangSpeichern(
      b.kasten,
      verein,
      (await vereinsschluesselRohLaden(a.kasten)) ?? new Uint8Array(),
    );
    await b.kasten.put(PLATZ_ANTWORT, { antwort: 'text', pruefcode: 'AAAA', start: 'protokoll' });
    const bb = betriebBauen(server, b);
    laufende.push(bb);
    await bb.neuPruefen();
    await bb.anstossen();
    expect(bb.zustand().aufgenommen).toBe(false);
    expect(await bb.beitrittsAntwort()).toEqual({
      antwort: 'text',
      pruefcode: 'AAAA',
      start: 'protokoll',
    });
    const t2 = await antwortText({ ...(await antwortVon(b, 'Gerät 2')), verein });
    await geraetAufnehmen(bt, t2, {
      benutzer: 'anna',
      bestaetigt: (await antwortPruefen(bt, t2)).pruefcode,
    });
    await bt.anstossen();
    await bb.anstossen();
    expect(bb.zustand().aufgenommen).toBe(true);
    expect(await bb.beitrittsAntwort()).toBeUndefined();
  });

  it('blocking a device: in the stock for everyone and at the server; the blocked one wipes at its next round; the replacement is a new device', async () => {
    const server = fakeServer();
    const { a, bt } = await gruender(server);
    const { b, bb } = await koppeln(server, a, bt, 2);
    await bb.neuPruefen();
    await bb.anstossen();
    const r = await geraetSperrenAktion(bt, b.id);
    expect(r.serverGesperrt).toBe(true);
    expect(server.gesperrt.has(b.id)).toBe(true);
    await bt.anstossen();
    const sa = (await a.maschine.anzeige()).abbildung.bestand;
    expect(geraetStatus(sa, b.id)).toBe('gesperrt');
    // the blocked device wipes its data at its next round
    const gesperrt = vi.fn();
    const b2 = betriebBauen(server, b, 'anna', { beiGesperrt: gesperrt });
    laufende.push(b2);
    await b2.neuPruefen();
    await b2.anstossen();
    expect(b2.zustand().phase).toBe('gesperrt');
    expect((await bestandLaden(b.kasten)).art).toBe('leer');
    // „unblocking“: a new device id replaces it
    const { b: c } = await koppeln(server, a, bt, 3, 'anna', b.id);
    await bt.anstossen();
    const zeilen = vereinsGeraete((await a.maschine.anzeige()).abbildung.bestand, a.id, TAG);
    expect(zeilen.find((g) => g.kennung === b.id)).toMatchObject({
      status: 'gesperrt',
      ersetztDurch: c.id,
    });
    expect(zeilen.find((g) => g.kennung === c.id)).toMatchObject({
      status: 'aktiv',
      ersetzt: b.id,
    });
  });

  it('a user blocked by the club cannot work; the own account and the last manager cannot be blocked', async () => {
    const server = fakeServer();
    const { a, bt } = await gruender(server);
    await expect(benutzerSperrenAktion(bt, 'anna', true)).rejects.toThrow(/nicht selbst sperren/);
    await benutzerAnlegenAktion(bt, 'berta', 'Berta');
    await expect(benutzerAnlegenAktion(bt, 'berta', 'Doppelt')).rejects.toThrow(/gibt es schon/);
    await benutzerSperrenAktion(bt, 'berta', true);
    await bt.anstossen();
    expect(
      vereinsBenutzer((await a.maschine.anzeige()).abbildung.bestand, TAG).find(
        (u) => u.kennung === 'berta',
      )?.status,
    ).toBe('gesperrt');
    await benutzerSperrenAktion(bt, 'berta', false);
    const keys = await geraeteSchluessel(bt.maschine() ?? (undefined as never));
    expect(keys).toHaveLength(1);
  });

  // NEU-F: a device blocked only in the stock (the server refused) was reported as a success
  it('a device block that failed at the server is reported as an error', () => {
    expect(geraetSperrenMeldung('Kasse', { serverGesperrt: false, serverFehler: '503' })).toEqual({
      art: 'fehler',
      text: expect.stringContaining('Am Server ließ es sich nicht sperren (503)') as string,
    });
    expect(geraetSperrenMeldung('Kasse', { serverGesperrt: true }).art).toBe('ok');
  });

  // NEU-F: the key change after blocking a user failed silently, the page said only „gesperrt“
  it('a failed key change after blocking a user is reported, the block stays', async () => {
    const server = fakeServer();
    const { a, bt } = await gruender(server);
    await benutzerAnlegenAktion(bt, 'berta', 'Berta');
    const m = bt.maschine() ?? (undefined as never);
    vi.spyOn(m, 'schluesselWechseln').mockRejectedValueOnce(new Error('Netz weg'));
    const r = await benutzerSperrenAktion(bt, 'berta', true);
    expect(r.schluesselFehler).toBe('Netz weg');
    expect(benutzerSperrenMeldung('berta', true, r)).toContain('Netz weg');
    await bt.anstossen();
    expect(
      vereinsBenutzer((await a.maschine.anzeige()).abbildung.bestand, TAG).find(
        (u) => u.kennung === 'berta',
      )?.status,
    ).toBe('gesperrt');
  });
});

describe('check marks and the full state for a new device', () => {
  it('A lays a full state, B confirms it with its mark, C starts from it and ends with the same state', async () => {
    const server = fakeServer();
    const { a, bt } = await gruender(server);
    const { b, bb } = await koppeln(server, a, bt, 2);
    await bb.neuPruefen();
    await bb.anstossen();
    expect((await a.maschine.pruefmarke()).eingang).toBe((await b.maschine.pruefmarke()).eingang);
    const abgelegt = await a.maschine.vollstandSichern();
    expect(abgelegt.kopf.eingang).toBe((await a.maschine.pruefmarke()).eingang);
    // B marks its state; the mark goes to the server with the next round
    const marke = await b.maschine.markeSetzen();
    expect(marke.eingang).toBe(abgelegt.kopf.eingang);
    await bb.anstossen();
    await bt.anstossen();
    const gesehen = await a.maschine.marken();
    expect(gesehen.map((m) => [m.geraet, m.eingang])).toEqual([[b.id, marke.eingang]]);
    const ansicht = markenAnsicht(await a.maschine.pruefmarke(), gesehen, a.id, new Map());
    // A's own state is one further now (B's mark is a transaction), but A had B's state when the mark came in
    expect(gesehen[0]?.eigen).toBe(marke.pruefwert);
    expect(ansicht).toMatchObject({ bestaetigt: true, widerspruch: false });
    expect(ansicht.zeilen[0]?.vergleich).toBe('gleich');
    // C joins: the full state of A is confirmed by B's mark
    const c = await geraetBauen(server, 3);
    const roh = (await vereinsschluesselRohLaden(a.kasten)) ?? new Uint8Array();
    await vereinsZugangSpeichern(c.kasten, (await vereinsZugangLaden(a.kasten))?.verein ?? '', roh);
    const r = await c.maschine.beitreten(await geraeteSchluessel(a.maschine));
    expect(r).toEqual({ art: 'vollstand', eingang: abgelegt.kopf.eingang });
    expect((await c.maschine.pruefmarke()).eingang).toBe(abgelegt.kopf.eingang);
    await c.maschine.abgleichen();
    await a.maschine.abgleichen();
    expect((await c.maschine.pruefmarke()).pruefwert).toBe(
      (await a.maschine.pruefmarke()).pruefwert,
    );
    expect((await c.maschine.pruefmarke()).eingang).toBe((await a.maschine.pruefmarke()).eingang);
  }, 120_000);

  it('a joining device finds the confirming mark even when it lies beyond the first window', async () => {
    const server = fakeServer();
    const { a, bt } = await gruender(server);
    const { b, bb } = await koppeln(server, a, bt, 2);
    await bb.neuPruefen();
    await bb.anstossen();
    const abgelegt = await a.maschine.vollstandSichern();
    await b.maschine.markeSetzen();
    await bb.anstossen();
    await bt.anstossen();
    // three ordinary transactions after the mark push it out of a window of two packets
    for (const id of ['x-1', 'x-2', 'x-3'])
      await aenderungAusfuehren(a.maschine, 'mitglieder', (alt) =>
        objektAnlegen(alt, id, 'person'),
      );
    await bt.anstossen();
    const c = await geraetBauen(server, 3, 'anna', { markenFenster: 2 });
    const roh = (await vereinsschluesselRohLaden(a.kasten)) ?? new Uint8Array();
    await vereinsZugangSpeichern(c.kasten, (await vereinsZugangLaden(a.kasten))?.verein ?? '', roh);
    const r = await c.maschine.beitreten(await geraeteSchluessel(a.maschine));
    expect(r).toEqual({ art: 'vollstand', eingang: abgelegt.kopf.eingang });
  }, 120_000);

  it('without a confirming mark the new device replays the protocol and says why', async () => {
    const server = fakeServer();
    const { a, bt } = await gruender(server);
    await a.maschine.vollstandSichern();
    const c = await geraetBauen(server, 3);
    const roh = (await vereinsschluesselRohLaden(a.kasten)) ?? new Uint8Array();
    await vereinsZugangSpeichern(c.kasten, (await vereinsZugangLaden(a.kasten))?.verein ?? '', roh);
    const r = await c.maschine.beitreten(await geraeteSchluessel(a.maschine));
    expect(r.art).toBe('protokoll');
    expect(r.art === 'protokoll' ? r.grund : '').toMatch(/von keinem zweiten Gerät bestätigt/);
    await c.maschine.abgleichen();
    expect((await c.maschine.pruefmarke()).pruefwert).toBe(
      (await a.maschine.pruefmarke()).pruefwert,
    );
    void bt;
  }, 120_000);

  it('a mark needs a state to mark', async () => {
    const server = fakeServer();
    const a = await geraetBauen(server, 1);
    await vereinsZugangSpeichern(a.kasten, 'v-x', new Uint8Array(32).fill(1));
    await expect(a.maschine.markeSetzen()).rejects.toThrow(/noch keinen bestätigten Stand/);
  });
});

describe('ABG-9: a device the club does not know yet', () => {
  it('writes no transaction until it is entered, and its round does not hand on keys', async () => {
    const server = fakeServer();
    const { a, bt } = await gruender(server);
    // coupled (key and club id), but the inviting device has not entered it yet
    const b = await geraetBauen(server, 2);
    const roh = (await vereinsschluesselRohLaden(a.kasten)) ?? new Uint8Array();
    await vereinsZugangSpeichern(b.kasten, (await vereinsZugangLaden(a.kasten))?.verein ?? '', roh);
    await b.maschine.holen();
    await expect(
      aenderungAusfuehren(b.maschine, 'mitglieder', (alt) => objektAnlegen(alt, 'x-1', 'person')),
    ).rejects.toBeInstanceOf(NichtAufgenommen);
    expect((await b.maschine.status()).ausstehend).toBe(0);
    await expect(b.maschine.schluesselPflegen()).resolves.toMatchObject({ nachgereicht: 0 });
    // once entered, the same change goes through and is taken by the server
    const t2 = await antwortText({
      ...(await antwortVon(b, 'Gerät 2')),
      verein: (await vereinsZugangLaden(a.kasten))?.verein ?? '',
    });
    await geraetAufnehmen(bt, t2, {
      benutzer: 'anna',
      bestaetigt: (await antwortPruefen(bt, t2)).pruefcode,
    });
    await bt.anstossen();
    await b.maschine.holen();
    await aenderungAusfuehren(b.maschine, 'mitglieder', (alt) =>
      objektAnlegen(alt, 'x-1', 'person'),
    );
    await b.maschine.abgleichen();
    expect((await b.maschine.status()).ausstehend).toBe(0);
    expect((await record(b)).abbildung.bestand.objekte.has('x-1')).toBe(true);
  }, 60_000);
});
