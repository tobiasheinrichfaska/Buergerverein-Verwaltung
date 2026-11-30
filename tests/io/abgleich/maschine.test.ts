// The sync machine against a server stand-in (the real PHP server: `integration.test.ts`). Two or three
// devices A, B, C: founding with the stock, a new member, uploading and downloading, a fee run in the size
// of a mid-size club with content blocks, a block that is missing, a break in the middle of uploading, two
// members with one number, a blocked device, unreadable packages, a wrong club key.
import { describe, expect, it } from 'vitest';
import { bestandLaden, bestandSpeichern } from '../../../src/io/ablage';
import { aktionAusfuehren, aenderungAusfuehren } from '../../../src/io/abgleich/aktion';
import { Maschine } from '../../../src/io/abgleich/maschine';
import { kastenQuelle } from '../../../src/io/abgleich/quelle';
import {
  PLATZ_GRUENDUNG,
  vereinsZugangLaden,
  vereinsZugangSpeichern,
  vereinsschluesselRohLaden,
} from '../../../src/io/abgleich/vereinsschluessel';
import { ausgangLaden } from '../../../src/io/ausgang';
import { ServerFehler } from '../../../src/io/server/client';
import { standPruefwert } from '../../../src/logic/abgleich/anwenden';
import { beitragsartAnlegen, beitragszuordnungAnlegen } from '../../../src/logic/modell/beitraege';
import { mitgliedAnlegen } from '../../../src/logic/modell/mitglied';
import { wertAm } from '../../../src/logic/modell/eintraege';
import { LEERER_BESTAND, type Bestand } from '../../../src/logic/modell/typen';
import { anwendStandVon, ausstehendVon } from '../../../src/logic/speicher/anwendstand';
import type { Vereinsstand } from '../../../src/logic/speicher/vereinsstand';
import { beispielstand } from '../../logic/speicher/beispielstand';
import { antwortVon, fakeServer, geraetBauen, type FakeServer, type TestGeraet } from './hilfen';

const personen = (b: Bestand) => [...b.objekte.values()].filter((o) => o.art === 'person').length;
const mitgliedschaften = (b: Bestand) =>
  [...b.objekte.values()].filter((o) => o.art === 'mitgliedschaft');
const NEU = {
  nachname: 'Neumann',
  vorname: 'Nora',
  eintritt: '2026-01-01',
  mitgliedsnummer: '9001',
};

async function stand(g: TestGeraet) {
  const s = await g.maschine.sicht();
  return s.bestand;
}
async function record(g: TestGeraet): Promise<Vereinsstand> {
  const r = await bestandLaden(g.kasten);
  if (r.art !== 'da') throw new Error('kein Bestand');
  return r.stand;
}

/** A founds the club with `start` (default: the example club), B joins as a device of the same user. */
async function verein(server: FakeServer, start?: Vereinsstand) {
  const a = await geraetBauen(server, 1);
  if (start) {
    await bestandSpeichern(a.kasten, start);
  }
  await a.maschine.gruenden({
    benutzer: { kennung: 'anna', name: 'Anna' },
    leer: start === undefined,
  });
  return a;
}

async function beitreten(server: FakeServer, a: TestGeraet, n: number): Promise<TestGeraet> {
  const b = await geraetBauen(server, n);
  const roh = await vereinsschluesselRohLaden(a.kasten);
  const zugang = await vereinsZugangLaden(a.kasten);
  await vereinsZugangSpeichern(b.kasten, zugang?.verein ?? '', roh ?? new Uint8Array());
  await a.maschine.geraetAufnehmen(await antwortVon(b, `Gerät ${n}`), 'anna');
  await a.maschine.abgleichen();
  await b.maschine.abgleichen();
  return b;
}

const N = 500;
let gross: Vereinsstand | undefined;
async function grosserVerein(): Promise<Vereinsstand> {
  if (gross) return gross;
  let zaehler = 0;
  const neu = () => `s${++zaehler}`;
  const wer = { am: '2026-11-20T10:00:00', von: 'anna', geraet: 'x' };
  let b: Bestand = LEERER_BESTAND;
  const art = beitragsartAnlegen(
    b,
    neu,
    { code: 'E', bezeichnung: 'Einzel', familie: false, betrag: 24, ab: '2020-01-01' },
    wer,
  );
  b = art.bestand;
  for (let i = 0; i < N; i++) {
    const m = mitgliedAnlegen(
      b,
      neu,
      { nachname: `Nachname${i}`, vorname: `Vorname${i}`, eintritt: '2020-01-01' },
      wer,
    );
    b = beitragszuordnungAnlegen(
      m.bestand,
      neu,
      {
        mitgliedschaftId: m.mitgliedschaftId,
        beitragsartId: art.id,
        zahlweise: 'j',
        status: 'a',
        seit: '2020-01-01',
      },
      wer,
    ).bestand;
  }
  gross = { ...beispielstand(), abbildung: { ...beispielstand().abbildung, bestand: b } };
  return gross;
}

describe('founding and the first round', () => {
  it('A founds with the stock; after upload and download the stock is confirmed and equal; B joins and gets it', async () => {
    const server = fakeServer();
    const start = beispielstand();
    const a = await verein(server, start);
    // before the round: the confirmed stock is empty, the view already shows everything
    expect(anwendStandVon(await record(a)).bestand.objekte.size).toBe(0);
    expect(personen(await stand(a))).toBe(personen(start.abbildung.bestand));
    const r = await a.maschine.abgleichen();
    expect(r.art).toBe('ok');
    const rec = await record(a);
    expect(ausstehendVon(rec)).toHaveLength(0);
    expect(anwendStandVon(rec).eingang).toBe(1);
    expect(personen(anwendStandVon(rec).bestand)).toBe(personen(start.abbildung.bestand));
    // the transaction ended „übernommen“ in the list of own changes
    expect((await ausgangLaden(a.kasten)).map((e) => e.ausgang.art)).toEqual(['uebernommen']);

    const b = await beitreten(server, a, 2);
    const sb = anwendStandVon(await record(b));
    expect(sb.bestand.objekte.size).toBeGreaterThan(0);
    expect(standPruefwert(sb)).toBe(
      standPruefwert(
        anwendStandVon(await record(a)).eingang === sb.eingang
          ? anwendStandVon(await record(a))
          : sb,
      ),
    );
    expect(personen(sb.bestand)).toBe(personen(start.abbildung.bestand));
  });

  it('the history of the take-over (spg-protokoll) goes along: the same lines on the founder and on B', async () => {
    const server = fakeServer();
    const start = beispielstand();
    const zeilen = start.abbildung.bestand.protokoll.filter((x) => x.status !== 'vorschlag');
    expect(zeilen.length).toBeGreaterThan(0);
    const a = await verein(server, start);
    const echt = (p: Bestand['protokoll']) => p.filter((x) => x.quelle === 'spg-protokoll');
    const erwartet = echt(zeilen);
    expect(erwartet.length).toBeGreaterThan(0);
    // the view shows the history at once (besides the lines the founding writes for the fields)
    expect(echt((await stand(a)).protokoll).length).toBe(erwartet.length);
    await a.maschine.abgleichen();
    const b = await beitreten(server, a, 2);
    for (const g of [a, b]) {
      const p = anwendStandVon(await record(g)).bestand.protokoll;
      const ids = new Set(p.map((x) => x.id));
      expect(zeilen.every((x) => ids.has(x.id))).toBe(true);
      expect(echt(p).map((x) => x.id)).toEqual(expect.arrayContaining(erwartet.map((x) => x.id)));
      expect(echt(p).length).toBe(erwartet.length);
    }
  });

  it('a second founding is refused', async () => {
    const server = fakeServer();
    const a = await verein(server, beispielstand());
    await expect(
      a.maschine.gruenden({ benutzer: { kennung: 'anna', name: 'Anna' } }),
    ).rejects.toThrow(/schon zu einem Verein/);
  });

  // ABG-8: the store is full (or the tab closes) after the club access is written, before the stock
  it('a founding that stopped before the stock was written leaves the device as before', async () => {
    const server = fakeServer();
    const a = await geraetBauen(server, 1);
    await bestandSpeichern(a.kasten, beispielstand());
    const echteQuelle = kastenQuelle(a.kasten);
    const kaputt = new Maschine({
      kasten: a.kasten,
      server: server.fuer(a.id),
      benutzer: () => 'anna',
      quelle: {
        lesen: () => echteQuelle.lesen(),
        schreiben: () => Promise.reject(new Error('Speicher voll')),
      },
    });
    await expect(kaputt.gruenden({ benutzer: { kennung: 'anna', name: 'Anna' } })).rejects.toThrow(
      /Speicher voll/,
    );
    // the next start: not in a club, the old stock untouched, founding possible again
    const neu = new Maschine({
      kasten: a.kasten,
      server: server.fuer(a.id),
      benutzer: () => 'anna',
    });
    expect(await neu.eingerichtet()).toBe(false);
    expect(await vereinsZugangLaden(a.kasten)).toBeUndefined();
    expect(personen((await record(a)).abbildung.bestand)).toBe(
      personen(beispielstand().abbildung.bestand),
    );
    await neu.gruenden({ benutzer: { kennung: 'anna', name: 'Anna' } });
    expect(await neu.eingerichtet()).toBe(true);
  });

  it('a founding whose stock was written keeps its club access when only the mark was left', async () => {
    const server = fakeServer();
    const a = await verein(server);
    const verein1 = (await vereinsZugangLaden(a.kasten))?.verein;
    await a.kasten.put(PLATZ_GRUENDUNG, verein1);
    expect(await a.maschine.eingerichtet()).toBe(true);
    expect((await vereinsZugangLaden(a.kasten))?.verein).toBe(verein1);
    expect(await a.kasten.get(PLATZ_GRUENDUNG)).toBeUndefined();
  });
});

describe('two devices', () => {
  it('A adds a member, B fetches it; B adds one, A fetches it; both end with the same check value', async () => {
    const server = fakeServer();
    const a = await verein(server);
    await a.maschine.abgleichen();
    const b = await beitreten(server, a, 2);
    const vorher = mitgliedschaften(await stand(b)).length;
    const r = await aktionAusfuehren(a.maschine, 'mitglied-anlegen', NEU);
    expect(r.ergebnis.mitgliedsnummer).toBe('9001');
    // at once in the view of A, not at B yet
    expect(mitgliedschaften(await stand(a)).length).toBe(vorher + 1);
    expect(mitgliedschaften(await stand(b)).length).toBe(vorher);
    await a.maschine.abgleichen();
    await b.maschine.abgleichen();
    expect(mitgliedschaften(await stand(b)).length).toBe(vorher + 1);
    await aktionAusfuehren(b.maschine, 'mitglied-anlegen', {
      ...NEU,
      nachname: 'Berg',
      mitgliedsnummer: '9002',
    });
    await b.maschine.abgleichen();
    await a.maschine.abgleichen();
    const sa = anwendStandVon(await record(a));
    const sb = anwendStandVon(await record(b));
    expect(sa.eingang).toBe(sb.eingang);
    expect(standPruefwert(sa)).toBe(standPruefwert(sb));
    expect(mitgliedschaften(sa.bestand).length).toBe(vorher + 2);
  });

  it('a generic change (any function stock → stock) travels too', async () => {
    const server = fakeServer();
    const a = await verein(server);
    await a.maschine.abgleichen();
    const b = await beitreten(server, a, 2);
    const m = await aktionAusfuehren(a.maschine, 'mitglied-anlegen', NEU);
    await a.maschine.abgleichen();
    await b.maschine.abgleichen();
    const personId =
      [...(await stand(b)).objekte.values()].find((o) => o.art === 'person')?.id ?? '';
    await aenderungAusfuehren(
      b.maschine,
      'mitglieder',
      (alt) =>
        mitgliedAnlegen(
          alt,
          () => `x-${Math.random()}`,
          { ...NEU, mitgliedsnummer: '9003', nachname: 'Zeta' },
          {
            am: '2026-11-21T10:00:00',
            von: 'anna',
          },
        ).bestand,
    );
    await b.maschine.abgleichen();
    await a.maschine.abgleichen();
    expect(personId).not.toBe('');
    expect(m.ergebnis.mitgliedsnummer).toBe('9001');
    const namen = [...(await stand(a)).objekte.values()]
      .filter((o) => o.art === 'person')
      .map((o) => String(wertAm(o.felder.nachname, '2026-11-21')));
    expect(namen).toContain('Zeta');
  });

  it('two members with one number at the same time: the later one gets the next free number', async () => {
    const server = fakeServer();
    const a = await verein(server);
    await a.maschine.abgleichen();
    const b = await beitreten(server, a, 2);
    // both create „5000“ without having heard of the other
    await aktionAusfuehren(a.maschine, 'mitglied-anlegen', { ...NEU, mitgliedsnummer: '5000' });
    await aktionAusfuehren(b.maschine, 'mitglied-anlegen', {
      ...NEU,
      nachname: 'Berg',
      mitgliedsnummer: '5000',
    });
    await a.maschine.abgleichen(); // A is first at the server
    await b.maschine.abgleichen();
    await a.maschine.abgleichen();
    const nummern = (b: Bestand) =>
      mitgliedschaften(b)
        .map((o) => String(wertAm(o.felder.mitgliedsnummer, '2026-12-31')))
        .sort();
    const na = nummern(await stand(a));
    expect(na).toEqual(nummern(await stand(b)));
    expect(na).toContain('5000');
    expect(na).toContain('5001');
    const lb = await ausgangLaden(b.kasten);
    expect(lb.some((e) => e.ausgang.art === 'nummer-neu')).toBe(true);
    expect(standPruefwert(anwendStandVon(await record(a)))).toBe(
      standPruefwert(anwendStandVon(await record(b))),
    );
  });
});

describe('large transactions: content blocks as documents', () => {
  it('founding with 500 members and a fee run of 500 memberships go A → B in blocks; blocks come before the head', async () => {
    const server = fakeServer();
    const gross = await grosserVerein();
    const a = await verein(server, gross);
    const t0 = performance.now();
    await a.maschine.abgleichen();
    const gruendungMs = performance.now() - t0;
    expect(server.dokumente.size).toBeGreaterThan(2); // the genesis lies in blocks
    // order of calls of A: every document before the (first) package
    const eigene = server.log.filter((l) => l.endsWith(a.id));
    const erstesPaket = eigene.findIndex((l) => l.startsWith('paket '));
    const letztesDokument = eigene.map((l) => l.startsWith('dokumentLegen')).lastIndexOf(true);
    expect(letztesDokument).toBeLessThan(erstesPaket);

    const lauf = await aktionAusfuehren(a.maschine, 'beitragslauf', {
      jahr: 2027,
      zeitraum: 'jahr',
      stichtag: '2027-01-01',
    });
    expect(lauf.ergebnis.gebucht).toBe(N);
    const dokumenteVorLauf = server.dokumente.size;
    await a.maschine.abgleichen();
    expect(server.dokumente.size).toBeGreaterThan(dokumenteVorLauf + 3);
    const b = await beitreten(server, a, 2);
    const buchungen = (x: Bestand) =>
      [...x.objekte.values()].filter((o) => o.art === 'kontobuchung').length;
    expect(buchungen(await stand(b))).toBe(N);
    expect(standPruefwert(anwendStandVon(await record(b)))).toBe(
      standPruefwert(anwendStandVon(await record(a))),
    );
    const paketBytes = server.pakete.map((p) => p.block.length);
    const dokBytes = [...server.dokumente.values()].map((d) => d.length);
    process.stderr.write(
      `MESSWERT 500: Gründung+Lauf ${Math.round(gruendungMs)} ms (Gründung), Pakete ${server.pakete.length} (max ${Math.max(...paketBytes)} B), Dokumente ${server.dokumente.size} (max ${Math.max(...dokBytes)} B, Summe ${dokBytes.reduce((x, y) => x + y, 0)} B)\n`,
    );
  }, 180_000);

  it('B waits at a missing block and fetches it later: nothing applied meanwhile, the receipt number is not used', async () => {
    const server = fakeServer();
    const gross = await grosserVerein();
    const a = await verein(server, gross);
    await a.maschine.abgleichen();
    const b = await geraetBauen(server, 2);
    await vereinsZugangSpeichern(
      b.kasten,
      (await vereinsZugangLaden(a.kasten))?.verein ?? '',
      (await vereinsschluesselRohLaden(a.kasten)) ?? new Uint8Array(),
    );
    // the second block of the genesis is „not there“ for B
    const fehlend = [...server.dokumente.keys()][1] as string;
    let sperre = true;
    server.hook = (op, arg, geraet) => {
      if (sperre && op === 'dokumentHolen' && arg === fehlend && geraet === b.id)
        throw new ServerFehler('nicht-gefunden', 'nicht da', 404);
    };
    const r1 = await b.maschine.holen();
    expect(r1.blockWartet?.eingang).toBe(1);
    expect(r1.blockWartet?.bloecke.length).toBeGreaterThan(0);
    expect(r1.angewendet).toBe(0);
    expect(r1.eingang).toBe(0);
    const holenVorher = server.log.filter((l) => l === `dokumentHolen ${b.id}`).length;
    sperre = false;
    const r2 = await b.maschine.holen();
    expect(r2.blockWartet).toBeUndefined();
    expect(r2.eingang).toBe(1);
    // only the missing block (and the ones after it) were fetched again: the others came from the local copy
    const holenNachher = server.log.filter((l) => l === `dokumentHolen ${b.id}`).length;
    expect(holenNachher - holenVorher).toBeLessThan(server.dokumente.size);
    expect(personen((await record(b)).abbildung.bestand)).toBe(
      personen((await record(a)).abbildung.bestand),
    );
  }, 180_000);
});

describe('breaks and refusals', () => {
  it('a break in the middle of uploading: no head is sent; a lost answer after the head is harmless; ONE package', async () => {
    const server = fakeServer();
    const a = await verein(server, await grosserVerein());
    let n = 0;
    server.hook = (op, _arg, geraet) => {
      if (geraet === a.id && op === 'dokumentLegen' && ++n === 3)
        throw new ServerFehler('netz', 'Netz weg');
    };
    await expect(a.maschine.abgleichen()).rejects.toThrow(/Netz weg/);
    expect(server.dokumente.size).toBe(2); // two blocks are there, the third never came
    expect(server.pakete).toHaveLength(0); // so the head was not sent: nobody waits for a missing block
    // the next try: the two known blocks are not sent again, then the rest, then the head — but the answer
    // of the head gets lost
    let weg = true;
    server.hook = (op, _arg, geraet) => {
      if (weg && geraet === a.id && op === 'paketNach') {
        weg = false;
        throw new ServerFehler('netz', 'Antwort verloren');
      }
    };
    const legenVorher = server.log.filter((l) => l.startsWith('dokumentLegen')).length;
    await expect(a.maschine.hochladen()).rejects.toThrow(/Antwort verloren/);
    expect(server.pakete).toHaveLength(1);
    expect(server.log.filter((l) => l.startsWith('dokumentLegen')).length - legenVorher).toBe(
      server.dokumente.size - 2,
    );
    // the repeat meets „same block, same number“: still one package, the same number
    await a.maschine.hochladen();
    expect(server.pakete).toHaveLength(1);
    await a.maschine.holen();
    expect(ausstehendVon(await record(a))).toHaveLength(0);
    expect(personen((await record(a)).abbildung.bestand)).toBe(N);
  }, 180_000);

  it('a blocked device: the next round deletes its data and says so; the others go on', async () => {
    const server = fakeServer();
    const a = await verein(server);
    await a.maschine.abgleichen();
    const b = await beitreten(server, a, 2);
    server.gesperrt.add(b.id);
    const r = await b.maschine.abgleichen();
    expect(r.art).toBe('gesperrt');
    expect((await bestandLaden(b.kasten)).art).toBe('leer');
    expect(await vereinsZugangLaden(b.kasten)).toBeUndefined();
    expect((await a.maschine.abgleichen()).art).toBe('ok');
  });

  it('an unreadable package uses up its receipt number with a note; later packages still apply', async () => {
    const server = fakeServer();
    const a = await verein(server);
    await a.maschine.abgleichen();
    // somebody (enrolled, without the club key) puts junk on the server
    await server.fuer(geraetId9()).paketeSenden(new Uint8Array(80).fill(7), 'AAAA');
    await aktionAusfuehren(a.maschine, 'mitglied-anlegen', NEU);
    await a.maschine.abgleichen();
    const rec = anwendStandVon(await record(a));
    expect(rec.eingang).toBe(3);
    expect(rec.meldungen.join(' ')).toMatch(/Eingang 2: Paket nicht lesbar/);
    expect(mitgliedschaften(rec.bestand)).toHaveLength(1);
    // another device sees the same
    const b = await beitreten(server, a, 2);
    await a.maschine.abgleichen();
    expect(standPruefwert(anwendStandVon(await record(b)))).toBe(
      standPruefwert(anwendStandVon(await record(a))),
    );
  });

  it('a device with the wrong club key at the start does not eat the packages: it reports', async () => {
    const server = fakeServer();
    const a = await verein(server);
    await a.maschine.abgleichen();
    const c = await geraetBauen(server, 3);
    await vereinsZugangSpeichern(c.kasten, 'v-falsch', crypto.getRandomValues(new Uint8Array(32)));
    await expect(c.maschine.holen()).rejects.toThrow(/Vereinsschlüssel/);
    expect((await bestandLaden(c.kasten)).art).toBe('leer');
  });

  it('upload runs one at a time and a repeat of a known transaction sends nothing new', async () => {
    const server = fakeServer();
    const a = await verein(server);
    const [x, y] = await Promise.all([a.maschine.hochladen(), a.maschine.hochladen()]);
    expect(x).toBe(y);
    expect(server.pakete).toHaveLength(1);
    const z = await a.maschine.hochladen();
    expect(z.gesendet).toBe(0);
  });

  it('without a machine nothing changes: a device without club key has no machine state', async () => {
    const server = fakeServer();
    const g = await geraetBauen(server, 1);
    expect(await g.maschine.eingerichtet()).toBe(false);
    await expect(g.maschine.holen()).rejects.toThrow(/Vereinsschlüssel/);
  });
});

const geraetId9 = () => '9'.repeat(32);

export type { Maschine };
