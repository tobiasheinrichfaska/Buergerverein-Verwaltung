// Helpers for the tests of the sync machine: a store in a map, a server stand-in that behaves like the PHP
// server (gapless numbers, same block same number, documents by SHA-256 with a check, a block flag) and a
// device (store + machine) set up as if enrolled.
import { testTresor, type TestTresor } from '../tresorHilfe';
import type { Kasten } from '../../../src/io/ablage';
import { Gesperrt, ServerFehler } from '../../../src/io/server/client';
import { serverAnmeldungSpeichern } from '../../../src/io/server/zugang';
import { eigeneSchluessel } from '../../../src/io/geraeteschluessel';
import { Maschine, type MaschinenOptionen } from '../../../src/io/abgleich/maschine';
import {
  Betrieb,
  type BetriebOptionen,
  type BetriebServer,
} from '../../../src/io/abgleich/betrieb';
import { base64url } from '../../../src/logic/echtheit/base64url';
import { dokumentKennung } from '../../../src/logic/abgleich/paket';
import type { PaketEintrag } from '../../../src/logic/server/protokoll';
import type { RechteauszugEintrag, SchwaerzungAuftrag } from '../../../src/logic/server/protokoll';
import {
  auftragKennung,
  auftragLesen,
  auftragSignaturBytes,
} from '../../../src/logic/abgleich/schwaerzen';
import { fromBase64url } from '../../../src/logic/echtheit/base64url';
import { SIGNATUR_ALGO, oeffentlichImportieren } from '../../../src/logic/echtheit/geraetecode';

export function mapKasten(): Kasten & { daten: Map<string, unknown>; tresor: TestTresor } {
  const daten = new Map<string, unknown>();
  return {
    daten,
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

export interface FakeServer {
  readonly pakete: PaketEintrag[];
  readonly dokumente: Map<string, Uint8Array>;
  /** Devices the server blocks (403 on every call). */
  readonly gesperrt: Set<string>;
  /** Called before an operation (`paket`, `dokumentLegen`, `dokumentHolen`, …); may throw. */
  hook: ((op: string, arg: string, geraet: string) => void) | undefined;
  /** Calls so far, `op geraet`. */
  readonly log: string[];
  /** Full states by id (a calendar day): who laid them and what. */
  readonly vollstaende: Map<string, { geraet: string; bytes: Uint8Array; zeit: number }>;
  zeit: number;
  /** Z6: the devices' public signing keys (raw point, base64url), as the real server holds them. */
  readonly schluessel: Map<string, string>;
  readonly rechteauszug: Map<string, RechteauszugEintrag>;
  readonly auftraege: Map<
    string,
    {
      text: string;
      von: string;
      signaturen: Map<string, string>;
      ausgefuehrt: number | null;
      ergebnis: SchwaerzungAuftrag['ergebnis'];
    }
  >;
  /** Package ids an order replaced (a re-upload of the old bytes gets the old number back). */
  readonly entfernt: Map<string, number>;
  fuer(geraet: string): BetriebServer;
}

export function fakeServer(): FakeServer {
  const ansicht = (id: string): SchwaerzungAuftrag => {
    const z = s.auftraege.get(id);
    if (!z) throw new ServerFehler('nicht-gefunden', 'nicht da', 404);
    return {
      id,
      auftrag: z.text,
      erstellt: 0,
      vonGeraet: z.von,
      ausgefuehrt: z.ausgefuehrt,
      ergebnis: z.ergebnis,
      signaturen: [...z.signaturen.keys()].map((g) => ({
        geraet: g,
        benutzer: s.rechteauszug.get(g)?.benutzer ?? '',
        am: 0,
      })),
    };
  };
  const s: FakeServer = {
    pakete: [],
    dokumente: new Map(),
    gesperrt: new Set(),
    hook: undefined,
    log: [],
    vollstaende: new Map(),
    schluessel: new Map(),
    rechteauszug: new Map(),
    auftraege: new Map(),
    entfernt: new Map(),
    zeit: 1_800_000_000,
    fuer(geraet) {
      const vor = (op: string, arg = '') => {
        s.log.push(`${op} ${geraet}`);
        if (s.gesperrt.has(geraet)) throw new Gesperrt();
        s.hook?.(op, arg, geraet);
      };
      return {
        einladungErstellen: async () => {
          vor('einladung');
          return {
            einladungscode: 'ab'.repeat(16),
            gueltigBis: s.zeit + 7 * 86_400,
            verwalter: false,
          };
        },
        geraetSperren: async (kennung, sperren = true) => {
          vor('sperren', kennung);
          if (sperren) s.gesperrt.add(kennung);
          else s.gesperrt.delete(kennung);
        },
        vollstandLegen: async (id, bytes) => {
          vor('vollstandLegen', id);
          s.vollstaende.set(id, { geraet, bytes: new Uint8Array(bytes), zeit: ++s.zeit });
          return {
            id,
            groesse: bytes.length,
            sha256: [
              ...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource)),
            ]
              .map((x) => x.toString(16).padStart(2, '0'))
              .join(''),
          };
        },
        vollstandListe: async () => {
          vor('vollstandListe');
          const hex = async (bytes: Uint8Array) =>
            [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource))]
              .map((x) => x.toString(16).padStart(2, '0'))
              .join('');
          return Promise.all(
            [...s.vollstaende.entries()]
              .sort((x, y) => y[0].localeCompare(x[0]))
              .map(async ([id, v]) => ({
                id,
                geraet: v.geraet,
                groesse: v.bytes.length,
                sha256: await hex(v.bytes),
                zeit: v.zeit,
              })),
          );
        },
        vollstandHolen: async (id) => {
          vor('vollstandHolen', id);
          const v = s.vollstaende.get(id);
          if (!v) throw new ServerFehler('nicht-gefunden', 'nicht da', 404);
          return new Uint8Array(v.bytes);
        },
        lebenszeichen: async () => {
          vor('lebenszeichen');
          return { serverzeit: s.zeit * 1000 };
        },
        paketeSenden: async (block, signatur) => {
          vor('paket');
          const kennung = dokumentKennung(block);
          const weg = s.entfernt.get(kennung);
          if (weg !== undefined) return { nr: weg, kennung, neu: false };
          const da = s.pakete.find((p) => p.kennung === kennung);
          if (da) return { nr: da.nr, kennung, neu: false };
          const nr = s.pakete.length + 1;
          s.pakete.push({
            nr,
            kennung,
            geraet,
            block: new Uint8Array(block),
            signatur,
            zeit: ++s.zeit,
          });
          s.hook?.('paketNach', String(nr), geraet); // the answer may get lost after the package was stored
          return { nr, kennung, neu: true };
        },
        paketeHolen: async (seit, limit = 100) => {
          vor('paketeHolen', String(seit));
          const liste = s.pakete.filter((p) => p.nr > seit).slice(0, limit);
          return {
            pakete: liste,
            letzte: liste.at(-1)?.nr ?? seit,
            hoechste: s.pakete.length,
            mehr: (liste.at(-1)?.nr ?? seit) < s.pakete.length,
            serverzeit: s.zeit,
          };
        },
        dokumentLegen: async (kennung, bytes) => {
          vor('dokumentLegen', kennung);
          if (dokumentKennung(bytes) !== kennung)
            throw new ServerFehler('ungueltig', 'Kennung passt nicht', 422);
          s.dokumente.set(kennung, new Uint8Array(bytes));
        },
        dokumentHolen: async (kennung) => {
          vor('dokumentHolen', kennung);
          const d = s.dokumente.get(kennung);
          if (!d) throw new ServerFehler('nicht-gefunden', 'nicht da', 404);
          return new Uint8Array(d);
        },
        dokumentDa: async (kennung) => {
          vor('dokumentDa', kennung);
          return s.dokumente.has(kennung);
        },
        // ---- Z6, like server/src/Schwaerzungen.php
        rechteauszugSenden: async (eintraege) => {
          vor('rechteauszug');
          if (geraet !== geraetId(1)) throw new ServerFehler('verboten', 'nicht-erlaubt', 403);
          s.rechteauszug.clear();
          for (const e of eintraege) s.rechteauszug.set(e.geraetId, e);
          return eintraege.length;
        },
        schwaerzungSignieren: async (text, signatur) => {
          vor('schwaerzung');
          const a = auftragLesen(text);
          const id = auftragKennung(text);
          const pruefen = async (g: string, sig: string) => {
            const k = await oeffentlichImportieren(s.schluessel.get(g) ?? '', 'signatur');
            if (!k) return false;
            return crypto.subtle
              .verify(
                { name: SIGNATUR_ALGO.name, hash: 'SHA-256' },
                k,
                fromBase64url(sig) as BufferSource,
                auftragSignaturBytes(text) as BufferSource,
              )
              .catch(() => false);
          };
          if (!(await pruefen(geraet, signatur)))
            throw new ServerFehler('ungueltig', 'signatur-falsch', 400);
          if (s.rechteauszug.get(geraet)?.datenschutz !== true)
            throw new ServerFehler('verboten', 'nicht-berechtigt', 403);
          const z = s.auftraege.get(id) ?? {
            text,
            von: geraet,
            signaturen: new Map<string, string>(),
            ausgefuehrt: null,
            ergebnis: null,
          };
          s.auftraege.set(id, z);
          if (z.ausgefuehrt === null) {
            z.signaturen.set(geraet, signatur);
            const benutzer = new Set(
              [...z.signaturen.keys()]
                .filter((g) => !s.gesperrt.has(g) && s.rechteauszug.get(g)?.datenschutz === true)
                .map((g) => s.rechteauszug.get(g)?.benutzer),
            );
            if (benutzer.size >= 2) {
              for (const p of a.pakete) {
                const i = s.pakete.findIndex((x) => x.nr === p.nr);
                const alt = s.pakete[i];
                if (!alt) throw new ServerFehler('ungueltig', 'paket-unbekannt', 422);
                if (alt.kennung === p.neu) continue;
                if (alt.kennung !== p.alt) throw new ServerFehler('ungueltig', 'paket-anders', 422);
                const kopie = s.dokumente.get(p.neu);
                if (!kopie) throw new ServerFehler('ungueltig', 'kopie-fehlt', 422);
                s.pakete[i] = {
                  ...alt,
                  kennung: p.neu,
                  block: kopie,
                  signatur: p.signatur,
                  geraet: z.von,
                };
                s.entfernt.set(p.alt, p.nr);
                s.dokumente.delete(p.neu);
              }
              let dok = 0;
              for (const k of a.dokumente) if (s.dokumente.delete(k)) dok++;
              let voll = 0;
              for (const v of a.vollstaende) if (s.vollstaende.delete(v)) voll++;
              z.ausgefuehrt = ++s.zeit;
              z.ergebnis = { pakete: a.pakete.length, dokumente: dok, vollstaende: voll };
            }
          }
          return ansicht(id);
        },
        schwaerzungen: async () => {
          vor('schwaerzungen');
          return [...s.auftraege.keys()].map(ansicht);
        },
      };
    },
  };
  return s;
}

export const geraetId = (n: number) => n.toString(16).padStart(32, '0');

export interface TestGeraet {
  readonly kasten: ReturnType<typeof mapKasten>;
  readonly maschine: Maschine;
  readonly id: string;
}

/** A device that is enrolled at the (fake) server; the club key comes with founding or coupling. */
export async function geraetBauen(
  server: FakeServer,
  n: number,
  benutzer = 'anna',
  extra: Partial<MaschinenOptionen> = {},
): Promise<TestGeraet> {
  const kasten = mapKasten();
  const id = geraetId(n);
  await serverAnmeldungSpeichern(kasten, {
    geraetId: id,
    adresse: '/api',
    verwalter: n === 1,
    angemeldetAm: 0,
  });
  const schluessel = await eigeneSchluessel(kasten);
  server.schluessel.set(
    id,
    base64url(new Uint8Array(await crypto.subtle.exportKey('raw', schluessel.signieren.publicKey))),
  );
  let zaehler = 0;
  const maschine = new Maschine({
    kasten,
    server: server.fuer(id),
    benutzer: () => benutzer,
    neueKennung: () => `g${n}-${++zaehler}`,
    // the real compression, the real clock
    ...extra,
  });
  return { kasten, maschine, id };
}

/** B's answer as the coupling makes it (public data), for tests that skip the real enrolment. */
export async function antwortVon(g: TestGeraet, name: string) {
  const e = await eigeneSchluessel(g.kasten);
  const punkt = async (k: CryptoKey) =>
    base64url(new Uint8Array(await crypto.subtle.exportKey('raw', k)));
  return {
    geraetId: g.id,
    name,
    signaturSchluessel: await punkt(e.signieren.publicKey),
    tauschSchluessel: await punkt(e.tauschen.publicKey),
  };
}

/** A runner (`Betrieb`) for a device of the fake server, set up like the app does it. */
export function betriebBauen(
  server: FakeServer,
  g: TestGeraet,
  benutzer = 'anna',
  extra: Partial<BetriebOptionen> = {},
): Betrieb {
  return new Betrieb({
    kasten: g.kasten,
    benutzer: () => benutzer,
    server: () => server.fuer(g.id),
    sichtbar: () => true,
    fenster: new EventTarget(),
    dokument: new EventTarget(),
    beiGesperrt: () => undefined,
    ...extra,
  });
}
