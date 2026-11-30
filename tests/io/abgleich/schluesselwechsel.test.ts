// Key change after a block (abgleich-verdrahtung.md § 19): a new epoch of the club key reaches every device
// still admitted as an envelope of its own, new packages go under the new key, old ones stay readable, the
// blocked device never gets it — also not from a copy of the server's data. Against the stand-in server.
import { describe, expect, it } from 'vitest';
import { einzeln, type Maschine } from '../../../src/io/abgleich/maschine';
import { kopplungErstellen } from '../../../src/io/abgleich/koppeln';
import {
  epochenLaden,
  vereinsschluesselRohLaden,
  vereinsZugangLaden,
  vereinsZugangSpeichern,
} from '../../../src/io/abgleich/vereinsschluessel';
import { eigeneSchluessel } from '../../../src/io/geraeteschluessel';
import { bestandLaden } from '../../../src/io/ablage';
import { standPruefwert } from '../../../src/logic/abgleich/anwenden';
import {
  epochenKopf,
  neuesteEpoche,
  umschlagObjektId,
  umschlagOeffnen,
  umschlagVon,
} from '../../../src/logic/abgleich/epochen';
import { vorgangAusAktion } from '../../../src/logic/abgleich/fachvorgang';
import { kopplungOeffnen } from '../../../src/logic/abgleich/koppeln';
import { paketOeffnen, vereinsschluesselAus } from '../../../src/logic/abgleich/paket';
import { browserPacker } from '../../../src/io/vollstand';
import { vollstandLaden } from '../../../src/logic/abgleich/vollstand';
import type { Bestand } from '../../../src/logic/modell/typen';
import { geraetSperren } from '../../../src/logic/rechte/geraeteVerwalten';
import { anwendStandVon } from '../../../src/logic/speicher/anwendstand';
import {
  antwortVon,
  betriebBauen,
  fakeServer,
  geraetBauen,
  type FakeServer,
  type TestGeraet,
} from './hilfen';
import {
  benutzerAnlegenAktion,
  benutzerSperrenAktion,
  antwortPruefen,
  geraetAufnehmen,
  geraetSperrenAktion,
  vereinGruenden,
} from '../../../src/io/abgleich/verwaltung';
import { abgleichAktivSetzen } from '../../../src/io/abgleich/aktion';
import { antwortText } from '../../../src/logic/abgleich/koppeln';

const TAG = new Date().toISOString().slice(0, 10);

async function anwend(g: TestGeraet) {
  const r = await bestandLaden(g.kasten);
  if (r.art !== 'da') throw new Error('kein Bestand');
  return anwendStandVon(r.stand);
}

const bestaetigt = async (g: TestGeraet): Promise<Bestand> => (await anwend(g)).bestand;

async function gruenden(server: FakeServer): Promise<TestGeraet> {
  const a = await geraetBauen(server, 1);
  await a.maschine.gruenden({ benutzer: { kennung: 'anna', name: 'Anna' }, leer: true });
  await a.maschine.abgleichen();
  return a;
}

/** A device coupled by `einlader` (all the keys it holds, as the coupling text carries them). */
async function koppeln(server: FakeServer, einlader: TestGeraet, n: number): Promise<TestGeraet> {
  const b = await geraetBauen(server, n);
  const zugang = await vereinsZugangLaden(einlader.kasten);
  await vereinsZugangSpeichern(
    b.kasten,
    zugang?.verein ?? '',
    (await vereinsschluesselRohLaden(einlader.kasten)) ?? new Uint8Array(),
    ((await epochenLaden(einlader.kasten)) ?? []).filter((e) => e.epoche > 0),
  );
  await einlader.maschine.geraetAufnehmen(await antwortVon(b, `Gerät ${n}`), 'anna');
  return b;
}

/** Blocks a device in the club's stock (as `geraetSperrenAktion` does, without the server step). */
async function sperren(m: Maschine, kennung: string): Promise<void> {
  await m.stellen(
    async (ctx, ansicht, neu) =>
      einzeln(
        await vorgangAusAktion(
          ctx,
          ansicht,
          (b, wer) => geraetSperren(b, neu(), ctx.benutzer, kennung, TAG, wer),
          { seite: 'geraete', atomar: true },
        ),
      ),
    `Gerät ${kennung} gesperrt`,
  );
}

/** Rounds on every device until nothing changes any more. */
async function abgleichenBisRuhe(geraete: readonly TestGeraet[], runden = 6): Promise<void> {
  for (let i = 0; i < runden; i++) for (const g of geraete) await g.maschine.abgleichen();
}

/** Can this raw key open the package with receipt number `nr`? */
async function oeffnetPaket(
  server: FakeServer,
  verein: string,
  roh: Uint8Array,
  nr: number,
): Promise<boolean> {
  const p = server.pakete.find((x) => x.nr === nr);
  if (!p) throw new Error(`kein Paket ${nr}`);
  try {
    await paketOeffnen(p.block, {
      verein,
      schluessel: await vereinsschluesselAus(roh),
      packer: browserPacker,
    });
    return true;
  } catch {
    return false;
  }
}

describe('key change after a block', () => {
  it('a new epoch for every admitted device, new packages only under it, old ones readable, the blocked device never gets it', async () => {
    const server = fakeServer();
    const a = await gruenden(server);
    const b = await koppeln(server, a, 2);
    const c = await koppeln(server, a, 3);
    await abgleichenBisRuhe([a, b, c], 2);
    const verein = (await vereinsZugangLaden(a.kasten))?.verein ?? '';
    const roh0 = (await vereinsschluesselRohLaden(a.kasten)) as Uint8Array;
    // the blocked device's keys as an attacker with a copy of it would keep them (before it wipes)
    const cTausch = (await eigeneSchluessel(c.kasten)).tauschen.privateKey;
    const cKopie = await epochenLaden(c.kasten);
    const vorher = server.pakete.length;

    await sperren(a.maschine, c.id);
    expect((await a.maschine.schluesselStand()).wechselNoetig).toBe(true);
    await a.maschine.abgleichen(); // uploads the block, applies it, makes the key change and sends it
    await a.maschine.abgleichen(); // confirms the key change: A takes its key from its envelope
    server.gesperrt.add(c.id);
    expect(await a.maschine.schluesselStand()).toMatchObject({
      neueste: 1,
      eigene: 1,
      wechselNoetig: false,
      ohneUmschlag: 0,
    });
    const s = await bestaetigt(a);
    expect(neuesteEpoche(s)).toBe(1);
    expect(epochenKopf(s, 1)?.ausgeschlossen).toEqual([c.id]);
    expect(umschlagVon(s, 1, a.id)).toBeDefined();
    expect(umschlagVon(s, 1, b.id)).toBeDefined();
    expect(umschlagVon(s, 1, c.id)).toBeUndefined();

    // B takes its key from its envelope
    await b.maschine.abgleichen();
    expect((await epochenLaden(b.kasten))?.map((e) => e.epoche)).toEqual([1, 0]);
    expect((await b.maschine.schluesselStand()).eigene).toBe(1);

    // a new package of B goes under the new key only
    await b.maschine.markeSetzen();
    await b.maschine.abgleichen();
    const neuNr = server.pakete[server.pakete.length - 1]?.nr ?? 0;
    const roh1 = (await epochenLaden(b.kasten))?.find((e) => e.epoche === 1)?.roh as Uint8Array;
    expect(await oeffnetPaket(server, verein, roh0, neuNr)).toBe(false);
    expect(await oeffnetPaket(server, verein, roh1, neuNr)).toBe(true);
    // the packages from before the block stay readable with the old key (for the admitted devices)
    for (const p of server.pakete.filter((x) => x.nr <= vorher))
      expect(await oeffnetPaket(server, verein, roh0, p.nr)).toBe(true);
    await a.maschine.abgleichen();
    expect(standPruefwert(await anwend(a))).toBe(standPruefwert(await anwend(b)));

    // the blocked device: no envelope for it; its own key opens none of the others'; its copy of the keys
    // (and of every package on the server) never gives the new one
    expect(cKopie?.map((e) => e.epoche)).toEqual([0]);
    for (const g of [a, b]) {
      const u = umschlagVon(s, 1, g.id);
      if (!u) throw new Error('kein Umschlag');
      expect(
        await umschlagOeffnen(u, cTausch, { verein, epoche: 1, geraet: c.id }),
      ).toBeUndefined();
      expect(
        await umschlagOeffnen(u, cTausch, { verein, epoche: 1, geraet: g.id }),
      ).toBeUndefined();
    }
    for (const p of server.pakete.filter((x) => x.nr > vorher)) {
      const mitAlt = await oeffnetPaket(server, verein, roh0, p.nr);
      if (!mitAlt) continue;
      // what the old key opens after the block: only the key change itself (envelopes, no member data)
      const inhalt = await paketOeffnen(p.block, {
        verein,
        schluessel: await vereinsschluesselAus(roh0),
        packer: browserPacker,
      });
      expect(inhalt.kopfText).not.toContain(umschlagObjektId(1, c.id));
    }
    // and its next contact is refused (the server's block mark)
    expect((await c.maschine.abgleichen()).art).toBe('gesperrt');
  });

  it('a device coupled after the change gets every epoch with the coupling and replays to the same state', async () => {
    const server = fakeServer();
    const a = await gruenden(server);
    const b = await koppeln(server, a, 2);
    await abgleichenBisRuhe([a, b], 2);
    await sperren(a.maschine, b.id);
    await abgleichenBisRuhe([a], 3);
    expect((await a.maschine.schluesselStand()).eigene).toBe(1);
    await a.maschine.markeSetzen();
    await a.maschine.abgleichen();
    // the coupling text carries the later epochs (sealed by the one-time code)
    const t = await kopplungErstellen({
      kasten: a.kasten,
      client: {
        einladungErstellen: async () => ({
          einladungscode: '0'.repeat(32),
          gueltigBis: 0,
          verwalter: false,
        }),
      },
      verein: (await vereinsZugangLaden(a.kasten))?.verein ?? '',
      runden: 1_000,
    });
    const offen = await kopplungOeffnen(t.text, t.code, 1000);
    expect(offen?.epochen?.map((e) => e.epoche)).toEqual([1]);
    const d = await koppeln(server, a, 4);
    await abgleichenBisRuhe([a, d], 2);
    expect(standPruefwert(await anwend(d))).toBe(standPruefwert(await anwend(a)));
    expect((await d.maschine.schluesselStand()).eigene).toBe(1);
  });

  it('two devices block two devices at once: one key change wins, a second one follows; both blocked devices are excluded', async () => {
    const server = fakeServer();
    const a = await gruenden(server);
    const b = await koppeln(server, a, 2);
    const c = await koppeln(server, a, 3);
    const d = await koppeln(server, a, 4);
    await abgleichenBisRuhe([a, b, c, d], 2);
    // A blocks C and B blocks D, neither knows of the other
    await sperren(a.maschine, c.id);
    await a.maschine.schluesselWechseln();
    await sperren(b.maschine, d.id);
    await b.maschine.schluesselWechseln();
    await a.maschine.hochladen();
    await b.maschine.hochladen();
    await abgleichenBisRuhe([a, b], 4);
    const s = await bestaetigt(a);
    expect(neuesteEpoche(s)).toBe(2);
    expect(epochenKopf(s, 2)?.ausgeschlossen).toEqual([c.id, d.id].sort());
    // A's change (epoch 1) came first and did not know D was blocked: D got an envelope there, which is
    // why the second change (epoch 2) was needed; B's own epoch 1 was refused as a whole
    expect(umschlagVon(s, 1, d.id)).toBeDefined();
    expect(umschlagVon(s, 1, c.id)).toBeUndefined();
    expect(umschlagVon(s, 2, c.id)).toBeUndefined();
    expect(umschlagVon(s, 2, d.id)).toBeUndefined();
    expect(standPruefwert(await anwend(a))).toBe(standPruefwert(await anwend(b)));
    for (const g of [a, b]) expect((await g.maschine.schluesselStand()).eigene).toBe(2);
  });

  it('a device admitted while the key changed waits for its envelope, which is handed in afterwards', async () => {
    const server = fakeServer();
    const a = await gruenden(server);
    const b = await koppeln(server, a, 2);
    const c = await koppeln(server, a, 3);
    await abgleichenBisRuhe([a, b, c], 2);
    // A admits E (not sent yet); meanwhile B blocks C and changes the key without knowing E
    const e = await koppeln(server, a, 5);
    await sperren(b.maschine, c.id);
    await b.maschine.abgleichen();
    await b.maschine.abgleichen();
    expect((await b.maschine.schluesselStand()).eigene).toBe(1);
    await b.maschine.markeSetzen(); // a package under the new key, before E's admission
    await b.maschine.hochladen();
    await a.maschine.hochladen(); // E's admission comes after the key change
    // E has only the founding key: it stops at B's package and waits
    const r = await e.maschine.abgleichen();
    expect(r.art).toBe('ok');
    if (r.art === 'ok') {
      expect(r.geholt.schluesselWartet?.epochen).toEqual([1]);
      expect(r.geholt.meldungen.join(' ')).toMatch(/wartet auf den Vereinsschlüssel/);
    }
    // A takes the new key and hands one in for E; E finds it after the waiting place and goes on
    await a.maschine.abgleichen();
    expect(umschlagVon((await a.maschine.sicht()).bestand, 1, e.id)).toBeDefined();
    await abgleichenBisRuhe([e, a, b], 2);
    expect((await e.maschine.schluesselStand()).eigene).toBe(1);
    expect(standPruefwert(await anwend(e))).toBe(standPruefwert(await anwend(a)));
    expect(standPruefwert(await anwend(b))).toBe(standPruefwert(await anwend(a)));
  });

  it('a full state laid after the change is sealed with the new key', async () => {
    const server = fakeServer();
    const a = await gruenden(server);
    const b = await koppeln(server, a, 2);
    await abgleichenBisRuhe([a, b], 2);
    await sperren(a.maschine, b.id);
    await abgleichenBisRuhe([a], 3);
    await a.maschine.vollstandSichern();
    const [eintrag] = [...server.vollstaende.values()];
    if (!eintrag) throw new Error('kein Vollstand');
    const roh0 = (await vereinsschluesselRohLaden(a.kasten)) as Uint8Array;
    const roh1 = (await epochenLaden(a.kasten))?.find((x) => x.epoche === 1)?.roh as Uint8Array;
    const laden = async (roh: Uint8Array) =>
      vollstandLaden(eintrag.bytes, {
        schluessel: (await vereinsschluesselAus(roh)).aes,
        packer: browserPacker,
        signaturSchluessel: server.schluessel.get(a.id) ?? '',
      });
    // the old key does not open it (a device blocked before cannot read it), the new one does
    await expect(laden(roh0)).rejects.toThrow(/nicht öffnen/);
    expect((await laden(roh1)).eingang).toBeGreaterThan(0);
    // a joining device has the new epoch from its coupling and gets to the same state
    const d = await koppeln(server, a, 4);
    await a.maschine.abgleichen();
    await a.maschine.markeSetzen();
    await a.maschine.abgleichen();
    await d.maschine.abgleichen();
    expect(standPruefwert(await anwend(d))).toBe(standPruefwert(await anwend(a)));
  });
});

describe('the pages’ actions start the key change', () => {
  it('„Sperren“ on the page „Geräte“ and blocking a user change the key in the same round', async () => {
    const server = fakeServer();
    const a = await geraetBauen(server, 1);
    const bt = betriebBauen(server, a);
    try {
      expect(await bt.neuPruefen()).toBe('kein-verein');
      await vereinGruenden(bt, { benutzer: { kennung: 'anna', name: 'Anna' }, leer: true });
      await bt.anstossen();
      await benutzerAnlegenAktion(bt, 'berta', 'Berta');
      await bt.anstossen();
      const verein = (await vereinsZugangLaden(a.kasten))?.verein ?? '';
      const b = await geraetBauen(server, 2);
      const c = await geraetBauen(server, 3, 'berta');
      for (const [g, wem] of [
        [b, 'anna'],
        [c, 'berta'],
      ] as const) {
        await vereinsZugangSpeichern(
          g.kasten,
          verein,
          (await vereinsschluesselRohLaden(a.kasten)) ?? new Uint8Array(),
        );
        const t = await antwortText({ ...(await antwortVon(g, g.id.slice(-4))), verein });
        await geraetAufnehmen(bt, t, {
          benutzer: wem,
          bestaetigt: (await antwortPruefen(bt, t)).pruefcode,
        });
      }
      await bt.anstossen();
      const r = await geraetSperrenAktion(bt, b.id);
      expect(r.serverGesperrt).toBe(true);
      await bt.anstossen();
      await bt.anstossen();
      let s = await bestaetigt(a);
      expect(neuesteEpoche(s)).toBe(1);
      expect(epochenKopf(s, 1)?.ausgeschlossen).toEqual([b.id]);
      expect(umschlagVon(s, 1, c.id)).toBeDefined();
      // blocking the user berta excludes her device C from the next key
      await benutzerSperrenAktion(bt, 'berta', true);
      await bt.anstossen();
      await bt.anstossen();
      s = await bestaetigt(a);
      expect(neuesteEpoche(s)).toBe(2);
      expect(epochenKopf(s, 2)?.ausgeschlossen).toEqual([b.id, c.id].sort());
      expect(umschlagVon(s, 2, c.id)).toBeUndefined();
      expect(await a.maschine.schluesselStand()).toMatchObject({
        neueste: 2,
        eigene: 2,
        wechselNoetig: false,
        darf: true,
      });
    } finally {
      bt.beenden();
      abgleichAktivSetzen(undefined);
    }
  });
});
