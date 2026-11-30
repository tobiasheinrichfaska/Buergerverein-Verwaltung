// Z6 end to end against the server stand-in (behaves like server/src/Schwaerzungen.php): a redaction as a
// transaction, the deletion order of the first device, the check and second signature of a device of
// another user, the server replaces the packages, deletes block documents and full states; a new device
// that replays the protocol afterwards finds none of the old values. Invented data only.
import { describe, expect, it } from 'vitest';
import { bestandLaden, tresorVon } from '../../../src/io/ablage';
import { aenderungAusfuehren } from '../../../src/io/abgleich/aktion';
import {
  PLATZ_VEREIN,
  vereinsZugangLaden,
  vereinsZugangSpeichern,
  vereinsschluesselRohLaden,
} from '../../../src/io/abgleich/vereinsschluessel';
import { AbgleichFehler } from '../../../src/io/abgleich/maschine';
import { ausgangLaden } from '../../../src/io/ausgang';
import { standPruefwert } from '../../../src/logic/abgleich/anwenden';
import { vorgangAusAktion } from '../../../src/logic/abgleich/fachvorgang';
import { inhaltText } from '../../../src/logic/abgleich/vollstand';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';
import type { Bestand, Eintrag } from '../../../src/logic/modell/typen';
import { benutzerAnlegen } from '../../../src/logic/rechte/geraeteVerwalten';
import { alleRechte, rechteSetzen, type Rechte } from '../../../src/logic/rechte/rechte';
import { anwendStandVon, ausstehendVon } from '../../../src/logic/speicher/anwendstand';
import { antwortVon, fakeServer, geraetBauen, type FakeServer, type TestGeraet } from './hilfen';

const AM = '2026-11-21T10:00:00';
const TAG = new Date().toISOString().slice(0, 10);
const e = (wert: Eintrag['wert']): Eintrag => ({ wert, erfasstAm: AM, quelle: 'app' });
const GEHEIM = ['Zwetschgenbaum', 'Holundergasse', 'DE89370400440532013000'];
const geheimIn = (t: string) => GEHEIM.filter((g) => t.includes(g));
const ohne = (r: Rechte, seite: string): Rechte => ({
  ...r,
  seiten: { ...r.seiten, [seite]: { lesen: true, schreiben: false } },
  rechteVerwalten: false,
});

async function anwend(g: TestGeraet) {
  const r = await bestandLaden(g.kasten);
  if (r.art !== 'da') throw new Error('kein Bestand');
  return { a: anwendStandVon(r.stand), rec: r.stand };
}

/** What a device holds in plain form: its application state (as a full state would carry it) and „Meine Änderungen“. */
async function alles(_server: FakeServer, g: TestGeraet): Promise<string> {
  const { a } = await anwend(g);
  return inhaltText(a).text + JSON.stringify(await ausgangLaden(g.kasten));
}

async function koppeln(server: FakeServer, a: TestGeraet, n: number, benutzer: string) {
  const b = await geraetBauen(server, n, benutzer);
  const roh = await vereinsschluesselRohLaden(a.kasten);
  const zugang = await vereinsZugangLaden(a.kasten);
  await vereinsZugangSpeichern(b.kasten, zugang?.verein ?? '', roh ?? new Uint8Array());
  await a.maschine.geraetAufnehmen(await antwortVon(b, `Gerät ${n}`), benutzer);
  await a.maschine.abgleichen();
  await b.maschine.abgleichen();
  return b;
}

/** Anna founds; berta gets a device and the given rights; a person with name, address and IBAN. */
async function verein(server: FakeServer, bertaRechte: Rechte = alleRechte()) {
  const a = await geraetBauen(server, 1, 'anna');
  await a.maschine.gruenden({ benutzer: { kennung: 'anna', name: 'Anna' }, leer: true });
  await a.maschine.abgleichen();
  const wer = { am: AM, von: 'anna' };
  await a.maschine.stellen(async (ctx, ansicht) => {
    const f = await vorgangAusAktion(
      ctx,
      ansicht,
      (x) => {
        const y = benutzerAnlegen(x, 'u-b', 'anna', 'berta', 'Berta', TAG, wer);
        return rechteSetzen(
          y,
          'r-b',
          'anna',
          'berta',
          { ...bertaRechte, rechteVerwalten: false },
          TAG,
          wer,
        );
      },
      { seite: 'benutzer', atomar: true },
    );
    return { vorgaenge: [f.vorgang], bestand: f.bestand, ergebnis: undefined };
  }, 'Berta');
  await a.maschine.abgleichen();
  const b = await koppeln(server, a, 2, 'berta');
  await aenderungAusfuehren(a.maschine, 'mitglieder', (x: Bestand) => {
    let y = objektAnlegen(x, 'p1', 'person');
    y = aendern(y, 'p1-n', 'p1', 'nachname', [e('Zwetschgenbaum')], wer);
    y = objektAnlegen(y, 'an1', 'anschrift', { personId: 'p1', art: 'haupt' });
    y = aendern(y, 'an1-s', 'an1', 'strasse', [e('Holundergasse 7')], wer);
    y = objektAnlegen(y, 'bk1', 'bankverbindung', { personId: 'p1' });
    y = aendern(y, 'bk1-i', 'bk1', 'iban', [e('DE89370400440532013000')], wer);
    y = objektAnlegen(y, 'q1', 'person');
    return aendern(y, 'q1-n', 'q1', 'nachname', [e('Mustermann')], wer);
  });
  await a.maschine.abgleichen();
  await b.maschine.abgleichen();
  // the name changes once more (the old one stays in the log and in the package)
  await aenderungAusfuehren(b.maschine, 'mitglieder', (x: Bestand) =>
    aendern(
      x,
      'p1-n2',
      'p1',
      'nachname',
      [...(x.objekte.get('p1')?.felder.nachname ?? []), e('Zwetschgenbaum-Neu')],
      { am: AM, von: 'berta' },
    ),
  );
  await b.maschine.abgleichen();
  await a.maschine.abgleichen();
  return { a, b };
}

describe('Z6 Schwärzen through the machine and the server', () => {
  it('Z-21 end to end: two signatures, packages replaced, documents and full states gone, a new device finds nothing', async () => {
    const server = fakeServer();
    const { a, b } = await verein(server);
    // an old full state exists (it holds the name)
    await a.maschine.vollstandSichern();
    expect(server.vollstaende.size).toBe(1);
    const sw = await a.maschine.schwaerzen('p1', 'Antrag nach Art. 17 vom 21.11.');
    expect(sw.vorgaenge[0]?.kopf.art).toBe('schwaerzen');
    await a.maschine.abgleichen();
    await b.maschine.abgleichen();
    const liste = await a.maschine.schwaerzungsliste();
    expect(liste).toHaveLength(1);
    expect(await b.maschine.schwaerzungsliste()).toEqual(liste);
    const kennung = liste[0]?.kennung ?? '';
    // the stock of both is clean at once
    for (const g of [a, b]) expect(geheimIn(await alles(server, g))).toEqual([]);
    // on the server the old packages still hold it (encrypted) — until the order is carried out
    expect(server.rechteauszug.get(a.id)?.datenschutz).toBe(true);
    const r1 = await a.maschine.schwaerzungAuftragSenden(kennung);
    expect(r1.ausgefuehrt).toBeNull();
    expect(r1.signaturen).toHaveLength(1);
    // a second signature by the same device is refused by the device itself
    await expect(a.maschine.schwaerzungBestaetigen(r1.id)).rejects.toThrow(AbgleichFehler);
    const auftraege = await b.maschine.schwaerzungsauftraege();
    expect(auftraege).toHaveLength(1);
    const ersetzt = auftraege[0]?.auftrag.pakete.map((p) => p.nr) ?? [];
    expect(ersetzt.length).toBeGreaterThanOrEqual(2);
    const alteKennungen = server.pakete.filter((p) => ersetzt.includes(p.nr)).map((p) => p.kennung);
    const r2 = await b.maschine.schwaerzungBestaetigen(r1.id);
    expect(r2.ausgefuehrt).not.toBeNull();
    expect(r2.ergebnis?.vollstaende).toBe(1);
    // replaced on the server: new ids, same numbers, the ordering device as sender; a new full state of B
    for (const nr of ersetzt) {
      const p = server.pakete.find((x) => x.nr === nr);
      expect(alteKennungen).not.toContain(p?.kennung);
      expect(p?.geraet).toBe(a.id);
    }
    expect([...server.vollstaende.values()].map((v) => v.geraet)).toEqual([b.id]);
    // the ordering device follows up once (its mark confirms B's full state when both stand at the same receipt)
    await a.maschine.abgleichen();
    expect(await a.maschine.schwaerzungNachbereiten(r1.id)).toBe(true);
    expect(await a.maschine.schwaerzungNachbereiten(r1.id)).toBe(false);
    await a.maschine.abgleichen();
    await b.maschine.abgleichen();

    // a new device of berta replays the whole protocol (the full state is not confirmed for it yet, or it plays)
    const c = await koppeln(server, a, 3, 'berta');
    await c.maschine.abgleichen();
    await a.maschine.abgleichen();
    await c.maschine.abgleichen();
    const ac = await anwend(c);
    const aa = await anwend(a);
    expect(ac.a.eingang).toBe(aa.a.eingang);
    expect(standPruefwert(ac.a)).toBe(standPruefwert(aa.a));
    expect(geheimIn(await alles(server, c))).toEqual([]);
    expect(inhaltText(ac.a).text).toContain('Mustermann');
    // the old bytes of a replaced package are not taken again
    const alt = alteKennungen[0] ?? '';
    expect(server.entfernt.has(alt)).toBe(true);
  });

  it('a late change of B with the old content (written before B learned of the redaction) is rejected and redacted', async () => {
    const server = fakeServer();
    const { a, b } = await verein(server);
    // B writes offline (not yet uploaded) on the name
    await aenderungAusfuehren(b.maschine, 'mitglieder', (x: Bestand) =>
      aendern(x, 'p1-n3', 'p1', 'nachname', [e('Zwetschgenbaum-Spaet')], { am: AM, von: 'berta' }),
    );
    await a.maschine.schwaerzen('p1', 'Art. 17');
    await a.maschine.abgleichen();
    // B fetches first (hochladen comes first in a round, so fetch alone): its pending one loses its content
    await b.maschine.holen();
    const { rec } = await anwend(b);
    const offen = ausstehendVon(rec);
    expect(offen).toHaveLength(1);
    expect(JSON.stringify(offen)).not.toContain('Zwetschgenbaum');
    await b.maschine.abgleichen();
    const ausgang = (await ausgangLaden(b.kasten)).find(
      (x) => x.beschreibung === 'Änderung' && x.ausgang.art === 'abgelehnt',
    );
    expect(ausgang?.ausgang).toMatchObject({ art: 'abgelehnt' });
    expect(geheimIn(await alles(server, b))).toEqual([]);
  });

  it('a straggler package with the old content that arrives after the order gets a further order', async () => {
    const server = fakeServer();
    const { a, b } = await verein(server);
    // a third device of berta writes offline on the name and stays away
    const c = await koppeln(server, a, 3, 'berta');
    await c.maschine.abgleichen();
    await aenderungAusfuehren(c.maschine, 'mitglieder', (x: Bestand) =>
      aendern(x, 'p1-n4', 'p1', 'nachname', [e('Zwetschgenbaum-Nachzuegler')], {
        am: AM,
        von: 'berta',
      }),
    );
    await a.maschine.schwaerzen('p1', 'Art. 17');
    await a.maschine.abgleichen();
    await b.maschine.abgleichen();
    const kennung = (await a.maschine.schwaerzungsliste())[0]?.kennung ?? '';
    const r1 = await a.maschine.schwaerzungAuftragSenden(kennung);
    const r2 = await b.maschine.schwaerzungBestaetigen(r1.id);
    expect(r2.ausgefuehrt).not.toBeNull();
    // nothing to add yet
    expect(
      await a.maschine.schwaerzungAuftragSenden(kennung, { nurWennNoetig: true }),
    ).toBeUndefined();
    // now the straggler arrives (uploaded before C learns of the redaction) and is rejected everywhere
    const vorher = server.pakete.length;
    await c.maschine.abgleichen();
    expect(server.pakete.length).toBeGreaterThan(vorher);
    await a.maschine.abgleichen();
    await b.maschine.abgleichen();
    const zwei = await a.maschine.schwaerzungAuftragSenden(kennung, { nurWennNoetig: true });
    expect(zwei).toBeDefined();
    expect(zwei?.id).not.toBe(r1.id);
    expect(zwei?.ausgefuehrt).toBeNull();
    const auftrag = (await b.maschine.schwaerzungsauftraege()).find(
      (x) => x.server.id === zwei?.id,
    );
    expect(auftrag?.auftrag.pakete).toHaveLength(1);
    const ende = await b.maschine.schwaerzungBestaetigen(zwei?.id ?? '');
    expect(ende.ausgefuehrt).not.toBeNull();
    // the order is carried out once; nothing is left to add
    expect(
      await a.maschine.schwaerzungAuftragSenden(kennung, { nurWennNoetig: true }),
    ).toBeUndefined();
    for (const g of [a, b, c]) {
      await g.maschine.abgleichen();
      expect(geheimIn(await alles(server, g))).toEqual([]);
    }
  });

  it('a second device of the same user, or a user without the right „Datenschutz“, cannot give the second signature', async () => {
    const server = fakeServer();
    const ohneRecht = ohne(alleRechte(), 'datenschutz');
    const { a, b } = await verein(server, ohneRecht);
    // berta may not redact: her transaction is rejected
    await b.maschine.schwaerzen('p1', 'Art. 17');
    await b.maschine.abgleichen();
    expect(await b.maschine.schwaerzungsliste()).toEqual([]);
    const abgelehnt = (await ausgangLaden(b.kasten)).find((x) =>
      x.beschreibung.startsWith('Person geschwärzt'),
    );
    expect(abgelehnt?.ausgang).toEqual({
      art: 'abgelehnt',
      grund: 'ohne Schreibrecht für datenschutz',
    });
    // anna may; berta cannot countersign (the server's extract says no)
    await a.maschine.abgleichen();
    await a.maschine.schwaerzen('p1', 'Art. 17');
    await a.maschine.abgleichen();
    await b.maschine.abgleichen();
    expect(server.rechteauszug.get(b.id)?.datenschutz).toBe(false);
    const k = (await a.maschine.schwaerzungsliste())[0]?.kennung ?? '';
    const r = await a.maschine.schwaerzungAuftragSenden(k);
    await expect(b.maschine.schwaerzungBestaetigen(r.id)).rejects.toThrow(/nicht-berechtigt/);
    // a second device of anna: the server waits for another user
    const a2 = await koppeln(server, a, 4, 'anna');
    await a.maschine.abgleichen();
    expect(server.rechteauszug.get(a2.id)?.datenschutz).toBe(true);
    const r2 = await a2.maschine.schwaerzungBestaetigen(r.id);
    expect(r2.ausgefuehrt).toBeNull();
  });

  it('the second device refuses an order whose copy holds other content than it computes', async () => {
    const server = fakeServer();
    const { a, b } = await verein(server);
    await a.maschine.schwaerzen('p1', 'Art. 17');
    await a.maschine.abgleichen();
    await b.maschine.abgleichen();
    const k = (await a.maschine.schwaerzungsliste())[0]?.kennung ?? '';
    const r = await a.maschine.schwaerzungAuftragSenden(k);
    // the server (or someone there) swaps one copy for the bytes of another package
    const auftrag = (await b.maschine.schwaerzungsauftraege())[0]?.auftrag;
    const erstes = auftrag?.pakete[0];
    const fremd = server.pakete.find((p) => p.nr !== erstes?.nr);
    if (erstes && fremd) server.dokumente.set(erstes.neu, fremd.block);
    await expect(b.maschine.schwaerzungBestaetigen(r.id)).rejects.toThrow(/passt nicht/);
    expect(server.auftraege.get(r.id)?.ausgefuehrt).toBeNull();
  });

  it('ABG-11: a device that lacks the key of an epoch refuses to build an order instead of skipping packages', async () => {
    const server = fakeServer();
    const { a, b } = await verein(server);
    // a key change: the next change of the name is sealed with the key of epoch 1
    expect(await a.maschine.schluesselWechseln({ immer: true })).toBe(1);
    await a.maschine.abgleichen();
    await b.maschine.abgleichen();
    await aenderungAusfuehren(b.maschine, 'mitglieder', (x: Bestand) =>
      aendern(
        x,
        'p1-n3',
        'p1',
        'nachname',
        [...(x.objekte.get('p1')?.felder.nachname ?? []), e('Zwetschgenbaum-Dritt')],
        { am: AM, von: 'berta' },
      ),
    );
    await b.maschine.abgleichen();
    await a.maschine.abgleichen();
    await a.maschine.schwaerzen('p1', 'Art. 17');
    await a.maschine.abgleichen();
    const k = (await a.maschine.schwaerzungsliste())[0]?.kennung ?? '';
    // A loses the key of epoch 1 (only the founding key is left)
    const roh = JSON.parse((await tresorVon(a.kasten).lesenText(PLATZ_VEREIN)) ?? '{}') as {
      epochen?: unknown[];
    };
    await tresorVon(a.kasten).schreiben(PLATZ_VEREIN, JSON.stringify({ ...roh, epochen: [] }));
    await expect(a.maschine.schwaerzungAuftragSenden(k)).rejects.toThrow(/Epoche 1/);
    expect(server.auftraege.size).toBe(0);
  });
});
