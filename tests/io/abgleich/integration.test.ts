// The sync machine with the REAL client against the REAL PHP server (`php -S`, SQLite). Skipped without
// php. Two devices A and B (B is coupled with the one-time code, as in the app), a stock in the size of
// a mid-size club (500 members, a fee run of 500 memberships) goes through blocks as documents; a member
// number given twice, a block that is missing, a break in the middle of uploading, a blocked device.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bestandLaden, bestandSpeichern } from '../../../src/io/ablage';
import { aenderungAusfuehren, aktionAusfuehren } from '../../../src/io/abgleich/aktion';
import { vorgangAusAktion } from '../../../src/logic/abgleich/fachvorgang';
import { inhaltText } from '../../../src/logic/abgleich/vollstand';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';
import { benutzerAnlegen } from '../../../src/logic/rechte/geraeteVerwalten';
import { alleRechte, rechteSetzen } from '../../../src/logic/rechte/rechte';
import { kopplungAnnehmen, kopplungErstellen } from '../../../src/io/abgleich/koppeln';
import { Maschine } from '../../../src/io/abgleich/maschine';
import { vereinsZugangLaden } from '../../../src/io/abgleich/vereinsschluessel';
import { ausgangLaden } from '../../../src/io/ausgang';
import { ServerClient, type Holer } from '../../../src/io/server/client';
import { serverAdresseSetzen, serverAnmeldung } from '../../../src/io/server/zugang';
import { standPruefwert } from '../../../src/logic/abgleich/anwenden';
import { antwortLesen } from '../../../src/logic/abgleich/koppeln';
import { beitragsartAnlegen, beitragszuordnungAnlegen } from '../../../src/logic/modell/beitraege';
import { wertAm } from '../../../src/logic/modell/eintraege';
import { mitgliedAnlegen } from '../../../src/logic/modell/mitglied';
import { LEERER_BESTAND, type Bestand } from '../../../src/logic/modell/typen';
import { anwendStandVon, ausstehendVon } from '../../../src/logic/speicher/anwendstand';
import type { Vereinsstand } from '../../../src/logic/speicher/vereinsstand';
import { beispielstand } from '../../logic/speicher/beispielstand';
import { mapKasten } from './hilfen';

const SERVER = join(__dirname, '../../../server');
const EINRICHTUNG = 'einrichtungscode-fuer-den-test';
const N = 500;

const hatPhp = (() => {
  try {
    execFileSync('php', [
      '-r',
      'exit(extension_loaded("pdo_sqlite") && extension_loaded("openssl") ? 0 : 1);',
    ]);
    return true;
  } catch {
    return false;
  }
})();

const freierPort = () =>
  new Promise<number>((ok, nein) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => ok(p));
    });
    s.on('error', nein);
  });

const personen = (b: Bestand) => [...b.objekte.values()].filter((o) => o.art === 'person').length;
const mitgliedschaften = (b: Bestand) =>
  [...b.objekte.values()].filter((o) => o.art === 'mitgliedschaft');

function grosserVerein(): Vereinsstand {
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
  return { ...beispielstand(), abbildung: { ...beispielstand().abbildung, bestand: b } };
}

describe.skipIf(!hatPhp)('Abgleichsmaschine gegen den echten PHP-Server', () => {
  let ordner = '';
  let proc: ChildProcess | undefined;
  let basis = '';

  // every test gets its own server and database: the set-up code works only for the first device
  beforeEach(async () => {
    ordner = mkdtempSync(join(tmpdir(), 'bv-abgleich-'));
    const hash = execFileSync('php', [
      '-r',
      'echo password_hash($argv[1], PASSWORD_BCRYPT, ["cost" => 4]);',
      EINRICHTUNG,
    ]).toString();
    const konfig = join(ordner, 'config.php');
    writeFileSync(
      konfig,
      `<?php return [
  'datenbank' => ['dsn' => 'sqlite:${join(ordner, 'db.sqlite')}', 'benutzer' => null, 'passwort' => null],
  'speicher_pfad' => '${join(ordner, 'storage')}',
  'einrichtungscode_hash' => '${hash.replace(/'/g, "\\'")}',
  'grenzen' => [],
];`,
    );
    const umgebung = { ...process.env, BV_KONFIG: konfig };
    execFileSync('php', [join(SERVER, 'bin/installieren.php')], { env: umgebung });
    const port = await freierPort();
    proc = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', join(SERVER, 'public')], {
      env: umgebung,
      stdio: 'ignore',
    });
    basis = `http://127.0.0.1:${port}/api.php`;
    for (let i = 0; i < 100; i++) {
      try {
        await fetch(`${basis}/pakete`);
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    throw new Error('php -S did not start');
  }, 30_000);

  afterEach(() => {
    proc?.kill();
    if (ordner) rmSync(ordner, { recursive: true, force: true });
  });

  interface Haken {
    fn?: ((url: string, init: RequestInit) => Response | undefined) | undefined;
  }

  interface Gerat {
    kasten: ReturnType<typeof mapKasten>;
    client: ServerClient;
    maschine: Maschine;
    id: string;
  }

  const neuerHolerMitHaken =
    (haken: Haken): Holer =>
    async (url, init) =>
      haken.fn?.(url, init) ?? fetch(url, init);

  /** Founds a fresh club on the (shared) server: the server's first-device rule only holds for the first. */
  async function ersterVerein(start: Vereinsstand | undefined) {
    const kasten = mapKasten();
    await serverAdresseSetzen(kasten, basis);
    const haken: Haken = {};
    const client = new ServerClient({ adresse: basis, kasten, holer: neuerHolerMitHaken(haken) });
    const an = await client.einladungAnnehmen(EINRICHTUNG, 'Gerät A');
    let zaehler = 0;
    const maschine = new Maschine({
      kasten,
      server: client,
      benutzer: () => 'anna',
      neueKennung: () => `a-${++zaehler}`,
      sperreAktiv: true,
    });
    if (start) await bestandSpeichern(kasten, start);
    const { verein } = await maschine.gruenden({
      benutzer: { kennung: 'anna', name: 'Anna' },
      geraetename: 'Gerät A',
      leer: start === undefined,
    });
    const a: Gerat = { kasten, client, maschine, id: an.geraetId };
    return { a, verein, haken };
  }

  async function koppeln(a: Gerat, verein: string, name: string, benutzer = 'anna') {
    const einladung = await kopplungErstellen({
      kasten: a.kasten,
      client: a.client,
      verein,
      runden: 1_000,
    });
    const kasten = mapKasten();
    const haken: Haken = {};
    const angenommen = await kopplungAnnehmen({
      kasten,
      minRunden: 1_000,
      text: einladung.text,
      code: einladung.code.toLowerCase().replace(/-/g, ' '),
      geraetename: name,
      holer: neuerHolerMitHaken(haken),
    });
    const an = await serverAnmeldung(kasten);
    const client = new ServerClient({ adresse: basis, kasten, holer: neuerHolerMitHaken(haken) });
    let zaehler = 0;
    const maschine = new Maschine({
      kasten,
      server: client,
      benutzer: () => benutzer,
      neueKennung: () => `b-${++zaehler}`,
    });
    await a.maschine.geraetAufnehmen(await antwortLesen(angenommen.antwort), benutzer);
    await a.maschine.abgleichen();
    const b: Gerat = { kasten, client, maschine, id: an?.geraetId ?? '' };
    return { b, haken, angenommen };
  }

  it('A founds with the example club; B is coupled with the one-time code and gets the stock', async () => {
    const start = beispielstand();
    const { a, verein } = await ersterVerein(start);
    expect((await a.maschine.abgleichen()).art).toBe('ok');
    const { b, angenommen } = await koppeln(a, verein, 'Gerät B');
    expect(angenommen.verein).toBe(verein);
    // the club key is on B, the server never saw it (it is not in any package in plain form)
    expect(await vereinsZugangLaden(b.kasten)).toBeDefined();
    const r = await b.maschine.abgleichen();
    expect(r.art).toBe('ok');
    const sb = anwendStandVon(
      (await bestandLaden(b.kasten)).art === 'da'
        ? ((await bestandLaden(b.kasten)) as { stand: Vereinsstand }).stand
        : start,
    );
    expect(personen(sb.bestand)).toBe(personen(start.abbildung.bestand));
    await a.maschine.abgleichen();
    const sa = anwendStandVon(((await bestandLaden(a.kasten)) as { stand: Vereinsstand }).stand);
    expect(standPruefwert(sa)).toBe(standPruefwert(sb));
  }, 120_000);

  it('a wrong code does not open the invitation', async () => {
    const { a, verein } = await ersterVerein(undefined);
    const e = await kopplungErstellen({
      kasten: a.kasten,
      client: a.client,
      verein,
      runden: 1_000,
    });
    await expect(
      kopplungAnnehmen({
        kasten: mapKasten(),
        minRunden: 1_000,
        text: e.text,
        code: '0000-0000-0000-0000-0000',
        geraetename: 'X',
      }),
    ).rejects.toThrow(/Code passt nicht/);
  });

  it('500 members and a fee run of 500 memberships through blocks; a member number given twice; B waits at a missing block', async () => {
    const { a, verein } = await ersterVerein(grosserVerein());
    const t0 = performance.now();
    expect((await a.maschine.abgleichen()).art).toBe('ok');
    const gruendungMs = performance.now() - t0;
    const { b, haken } = await koppeln(a, verein, 'Gerät B');

    const lauf = await aktionAusfuehren(a.maschine, 'beitragslauf', {
      jahr: 2027,
      zeitraum: 'jahr',
      stichtag: '2027-01-01',
    });
    expect(lauf.ergebnis.gebucht).toBe(N);
    const t1 = performance.now();
    const h = await a.maschine.hochladen();
    const hochMs = performance.now() - t1;
    expect(h.bloecke).toBeGreaterThan(3);
    // B: one block of the run is not there at first (the server answers 404 once)
    let kaputt = 1;
    haken.fn = (url, init) => {
      if (init.method === 'GET' && /\/dokumente\/[0-9a-f]{64}$/.test(url) && kaputt-- > 0)
        return new Response(JSON.stringify({ fehler: 'nicht-gefunden' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      return undefined;
    };
    const t2 = performance.now();
    const r1 = await b.maschine.holen();
    expect(r1.blockWartet).toBeDefined();
    const eingangVor = r1.eingang;
    const r2 = await b.maschine.holen();
    const holenMs = performance.now() - t2;
    expect(r2.blockWartet).toBeUndefined();
    expect(r2.eingang).toBeGreaterThan(eingangVor);
    const buchungen = (x: Bestand) =>
      [...x.objekte.values()].filter((o) => o.art === 'kontobuchung').length;
    const sb = anwendStandVon(((await bestandLaden(b.kasten)) as { stand: Vereinsstand }).stand);
    expect(buchungen(sb.bestand)).toBe(N);
    await a.maschine.holen();
    const sa = anwendStandVon(((await bestandLaden(a.kasten)) as { stand: Vereinsstand }).stand);
    expect(standPruefwert(sa)).toBe(standPruefwert(sb));
    process.stderr.write(
      `MESSWERT PHP 500: Gründung+Abgleich ${Math.round(gruendungMs)} ms, Lauf hochladen ${Math.round(hochMs)} ms (${h.bloecke} Blöcke), Holen mit Wartepause ${Math.round(holenMs)} ms\n`,
    );

    // the same number twice at the same time: the later one gets the next free number
    const neu = { nachname: 'Neu', vorname: 'N', eintritt: '2026-01-01', mitgliedsnummer: '70001' };
    await aktionAusfuehren(a.maschine, 'mitglied-anlegen', neu);
    await aktionAusfuehren(b.maschine, 'mitglied-anlegen', { ...neu, nachname: 'Neu2' });
    await a.maschine.abgleichen();
    await b.maschine.abgleichen();
    await a.maschine.abgleichen();
    const nummern = (x: Bestand) =>
      mitgliedschaften(x)
        .map((o) => String(wertAm(o.felder.mitgliedsnummer, '2026-12-31')))
        .filter((n) => n.startsWith('7000'))
        .sort();
    const na = nummern((await a.maschine.sicht()).bestand);
    expect(na).toEqual(['70001', '70002']);
    expect(nummern((await b.maschine.sicht()).bestand)).toEqual(na);
    expect((await ausgangLaden(b.kasten)).some((e) => e.ausgang.art === 'nummer-neu')).toBe(true);
  }, 300_000);

  it('a break in the middle of uploading and its resumption; a blocked device is wiped', async () => {
    const { a, verein, haken } = await ersterVerein(grosserVerein());
    let n = 0;
    haken.fn = (url, init) => {
      if (init.method === 'PUT' && url.includes('/dokumente/') && ++n === 4)
        throw new TypeError('Netz weg');
      return undefined;
    };
    await expect(a.maschine.abgleichen()).rejects.toThrow(/nicht erreichbar/);
    haken.fn = undefined;
    // nothing is applied by anybody yet: no head was sent
    const leer = await a.client.paketeHolen(0);
    expect(leer.pakete).toHaveLength(0);
    expect((await a.maschine.abgleichen()).art).toBe('ok');
    expect(
      ausstehendVon(((await bestandLaden(a.kasten)) as { stand: Vereinsstand }).stand),
    ).toHaveLength(0);
    const { b } = await koppeln(a, verein, 'Gerät B');
    await b.maschine.abgleichen();
    expect(personen((await b.maschine.sicht()).bestand)).toBe(N);
    // the club blocks B
    await a.client.geraetSperren(b.id, true);
    const r = await b.maschine.abgleichen();
    expect(r.art).toBe('gesperrt');
    expect((await bestandLaden(b.kasten)).art).toBe('leer');
    expect(await vereinsZugangLaden(b.kasten)).toBeUndefined();
    expect((await a.maschine.abgleichen()).art).toBe('ok');
  }, 300_000);
  it('Z6: redaction with two users of the right „Datenschutz“; the real server replaces the packages and deletes the old full state', async () => {
    const { a, verein } = await ersterVerein(undefined);
    expect((await a.maschine.abgleichen()).art).toBe('ok');
    const tag = new Date().toISOString().slice(0, 10);
    const wer = { am: '2026-11-21T10:00:00', von: 'anna' };
    await a.maschine.stellen(async (ctx, ansicht) => {
      const f = await vorgangAusAktion(
        ctx,
        ansicht,
        (x) =>
          rechteSetzen(
            benutzerAnlegen(x, 'u-b', 'anna', 'berta', 'Berta', tag, wer),
            'r-b',
            'anna',
            'berta',
            { ...alleRechte(), rechteVerwalten: false },
            tag,
            wer,
          ),
        { seite: 'benutzer', atomar: true },
      );
      return { vorgaenge: [f.vorgang], bestand: f.bestand, ergebnis: undefined };
    }, 'Berta');
    await a.maschine.abgleichen();
    const { b } = await koppeln(a, verein, 'Gerät B', 'berta');
    await b.maschine.abgleichen();
    const e = (wert: string) => ({ wert, erfasstAm: wer.am, quelle: 'app' as const });
    await aenderungAusfuehren(a.maschine, 'mitglieder', (x: Bestand) => {
      let y = objektAnlegen(x, 'p1', 'person');
      y = aendern(y, 'p1-n', 'p1', 'nachname', [e('Zwetschgenbaum')], wer);
      y = objektAnlegen(y, 'bk1', 'bankverbindung', { personId: 'p1' });
      return aendern(y, 'bk1-i', 'bk1', 'iban', [e('DE89370400440532013000')], wer);
    });
    await a.maschine.abgleichen();
    await b.maschine.abgleichen();
    await a.maschine.vollstandSichern();
    await a.maschine.schwaerzen('p1', 'Art. 17');
    await a.maschine.abgleichen();
    await b.maschine.abgleichen();
    const k = (await a.maschine.schwaerzungsliste())[0]?.kennung ?? '';
    const r1 = await a.maschine.schwaerzungAuftragSenden(k);
    expect(r1.ausgefuehrt).toBeNull();
    const r2 = await b.maschine.schwaerzungBestaetigen(r1.id);
    expect(r2.ausgefuehrt).not.toBeNull();
    expect(r2.ergebnis?.pakete).toBeGreaterThanOrEqual(1);
    expect(r2.ergebnis?.vollstaende).toBe(1);
    expect((await b.client.vollstandListe()).map((v) => v.geraet)).toEqual([b.id]);
    // a new device replays the redacted protocol from the beginning: the same state, nothing to find
    const { b: c } = await koppeln(a, verein, 'Gerät C', 'anna');
    await c.maschine.abgleichen();
    await a.maschine.abgleichen();
    await c.maschine.abgleichen();
    const sa = anwendStandVon(((await bestandLaden(a.kasten)) as { stand: Vereinsstand }).stand);
    const sc = anwendStandVon(((await bestandLaden(c.kasten)) as { stand: Vereinsstand }).stand);
    expect(sc.eingang).toBe(sa.eingang);
    expect(standPruefwert(sc)).toBe(standPruefwert(sa));
    const text = inhaltText(sc).text;
    expect(text).not.toContain('Zwetschgenbaum');
    expect(text).not.toContain('DE89370400440532013000');
  }, 120_000);
});
