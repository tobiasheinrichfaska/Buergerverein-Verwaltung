// Z4: the full state („Vollstand“) — creating, sealing, signing, checking, loading — the marks of other
// devices, the cases Z-22 and Z-23 of tests/fixtures/zusammenfuehren/faelle.json, and recomputing from a
// full state when a device signed two different transactions with one number (Z-09).
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  eingaengeAnwenden,
  standPruefwert,
  vorgangAnwenden,
  type AnwendStand,
  type Eingangsvorgang,
} from '../../../src/logic/abgleich/anwenden';
import {
  VollstandFehler,
  markeErzeugen,
  markeGrund,
  markeLesen,
  markenAbweichungen,
  markenPruefen,
  neuAbVollstand,
  vollstandBestaetigung,
  vollstandErzeugen,
  vollstandFaellig,
  vollstandLaden,
  vollstandPruefen,
  vollstandWaehlen,
  vollstandZerlegen,
  type Marke,
} from '../../../src/logic/abgleich/vollstand';
import {
  vorgangErzeugen,
  vorgangSignieren,
  type Vorgang,
} from '../../../src/logic/abgleich/vorgang';
import { vollstandHolenUndLaden, type VollstandServer } from '../../../src/io/vollstand';
import {
  KT,
  VEREIN,
  datenschluessel,
  geraetBauen,
  kette,
  nachname,
  startStand,
  vorgang,
  zlibPacker,
  type Geraet,
} from './vollstandHilfen';

interface Lauf {
  titel: string;
  vollstaende: { bei: number; von: string }[];
  marken: { von: string; bei: number; wert: 'richtig' | 'falsch' }[];
  erwartet: { geladenBei: number | null; uebersprungen?: number[] };
}
const DATEI = JSON.parse(
  readFileSync(new URL('../../fixtures/zusammenfuehren/faelle.json', import.meta.url), 'utf8'),
) as {
  faelle: {
    id: string;
    gesamt?: number;
    laeufe?: Lauf[];
    bei?: number;
    erwartet?: Record<string, unknown>;
  }[];
};

let geraete: Record<string, Geraet>;
let schluessel: CryptoKey;
let verlauf: { eingaenge: Eingangsvorgang[]; staende: AnwendStand[] };

beforeAll(async () => {
  geraete = { A: await geraetBauen('A'), B: await geraetBauen('B'), C: await geraetBauen('C') };
  schluessel = await datenschluessel();
  verlauf = await kette(60);
});

const schluesselVon = (g: string) => geraete[g]?.code.signaturSchluessel;
const gerade = (g: string): Geraet => geraete[g] as Geraet;

async function block(stand: AnwendStand, von: string) {
  return vollstandErzeugen(stand, {
    verein: VEREIN,
    geraet: von,
    schluessel,
    signierer: gerade(von).signierer,
    packer: zlibPacker,
    jetzt: '2026-11-20T10:00:00',
  });
}

let markenNr = 1000;
async function marke(
  von: string,
  stand: AnwendStand,
  wert: 'richtig' | 'falsch',
): Promise<Vorgang> {
  if (wert === 'richtig')
    return markeErzeugen(stand, {
      verein: VEREIN,
      geraet: von,
      nr: ++markenNr,
      benutzer: `u-${von}`,
      seite: 'geraete',
      geraetezeit: '2026-11-20T10:00:00',
      signierer: gerade(von).signierer,
    });
  const v = await vorgangErzeugen({
    verein: VEREIN,
    geraet: von,
    nr: ++markenNr,
    basis: stand.eingang,
    basisKette: stand.kette,
    benutzer: `u-${von}`,
    seite: 'geraete',
    art: 'vollstand-marke',
    geraetezeit: '2026-11-20T10:00:00',
    grund: markeGrund(stand.eingang, 'ab'.repeat(32)),
    teile: [],
  });
  return vorgangSignieren(v, gerade(von).signierer);
}

/** A fake exchange server: the blocks by day, a listing as the real one gives it. */
function fakeServer(
  eintraege: { id: string; geraet: string; block: Uint8Array }[],
): VollstandServer {
  return {
    vollstandLegen: async () => {
      throw new Error('nicht gebraucht');
    },
    vollstandListe: async () =>
      [...eintraege]
        .sort((a, b) => (a.id < b.id ? 1 : -1))
        .map((e) => ({
          id: e.id,
          groesse: e.block.length,
          sha256: '0'.repeat(64),
          geraet: e.geraet,
          zeit: 1,
        })),
    vollstandHolen: async (id) => {
      const e = eintraege.find((x) => x.id === id);
      if (!e) throw new Error('nicht da');
      return new Uint8Array(e.block);
    },
  };
}

describe('full state: create, check, load', () => {
  it('loads to exactly the state it was made from (check value, chain, stock, held-back ones, outcomes)', async () => {
    let s = verlauf.staende[30] as AnwendStand;
    s = vorgangAnwenden(s, await vorgang('B', 77, [nachname('a', 'b')]), 31, KT).stand; // held back
    expect(s.zurueck.size).toBe(1);
    const { block: b, kopf } = await block(s, 'A');
    expect(kopf.eingang).toBe(31);
    const geladen = await vollstandLaden(b, {
      schluessel,
      packer: zlibPacker,
      signaturSchluessel: schluesselVon('A') ?? '',
      verein: VEREIN,
    });
    expect(standPruefwert(geladen)).toBe(standPruefwert(s));
    expect(geladen.kettenAb).toBe(31);
    expect(geladen.ketten[31]).toBe(s.kette);
    expect(geladen.zurueck.size).toBe(1);
    expect(geladen.eindeutig.get('mitgliedsnummer:1')).toBe('A:3');
    // and it carries on exactly like the original
    const naechster = await vorgang('A', 40, [nachname('x', 'y')]);
    expect(standPruefwert(vorgangAnwenden(geladen, naechster, 32, KT).stand)).toBe(
      standPruefwert(vorgangAnwenden(s, naechster, 32, KT).stand),
    );
  });

  it('is sealed: no plain text of the stock in the block', async () => {
    const { block: b } = await block(verlauf.staende[10] as AnwendStand, 'A');
    const text = new TextDecoder('latin1').decode(b);
    expect(text).not.toContain('nachname');
    expect(text).not.toContain('"n0"');
  });

  it('refuses every kind of damage', async () => {
    const s = verlauf.staende[25] as AnwendStand;
    const { block: b } = await block(s, 'A');
    const opt = {
      schluessel,
      packer: zlibPacker,
      signaturSchluessel: schluesselVon('A') ?? '',
      verein: VEREIN,
    };
    await expect(vollstandLaden(b, opt)).resolves.toBeDefined();
    // a changed byte in the content: check value of the content
    const inhalt = Uint8Array.from(b);
    inhalt[inhalt.length - 20] = (inhalt[inhalt.length - 20] ?? 0) ^ 1;
    expect((await vollstandPruefen(inhalt, opt)).ok).toBe(false);
    await expect(vollstandLaden(inhalt, opt)).rejects.toThrow(VollstandFehler);
    // another signer's key
    await expect(
      vollstandLaden(b, { ...opt, signaturSchluessel: schluesselVon('B') ?? '' }),
    ).rejects.toThrow(/Signatur/);
    // another club
    await expect(vollstandLaden(b, { ...opt, verein: 'v-2' })).rejects.toThrow(/anderen Vereins/);
    // the wrong data key
    await expect(
      vollstandLaden(b, { ...opt, schluessel: await datenschluessel() }),
    ).rejects.toThrow(/Schlüssel/);
    // head changed (receipt number): signature no longer fits
    const z = vollstandZerlegen(b);
    const text = new TextDecoder().decode(b.subarray(8, 8 + (b[7] ?? 0)));
    expect(text).toContain(`"eingang":${z.kopf.eingang}`);
    const kopf2 = new TextEncoder().encode(
      text.replace(`"eingang":${z.kopf.eingang}`, `"eingang":${z.kopf.eingang + 1}`),
    );
    expect(kopf2.length).toBe(b[7]);
    const falsch = Uint8Array.from(b);
    falsch.set(kopf2, 8);
    expect((await vollstandPruefen(falsch, opt)).ok).toBe(false);
    // not a full state / too short
    await expect(vollstandLaden(new Uint8Array(10), opt)).rejects.toThrow(VollstandFehler);
    await expect(vollstandLaden(new TextEncoder().encode('x'.repeat(200)), opt)).rejects.toThrow(
      /kein Vollstand/,
    );
    // a fork: this device already knows another chain value at that receipt number
    await expect(vollstandLaden(b, { ...opt, eigeneKette: () => 'f'.repeat(64) })).rejects.toThrow(
      /Gabelung/,
    );
    await expect(vollstandLaden(b, { ...opt, eigeneKette: () => s.kette })).resolves.toBeDefined();
    // too large when unpacked
    await expect(
      vollstandLaden(b, {
        ...opt,
        packer: {
          ...zlibPacker,
          entpacken: async () => {
            throw new Error('zu groß');
          },
        },
      }),
    ).rejects.toThrow(/entpacken/);
  });
});

describe('marks of other devices', () => {
  it('a mark is a signed transaction without parts; it applies as „gleich“ and only valid ones count', async () => {
    const s = verlauf.staende[40] as AnwendStand;
    const m = await markeErzeugen(s, {
      verein: VEREIN,
      geraet: 'C',
      nr: 1, // a mark takes the device's next number like any transaction
      benutzer: 'u-C',
      seite: 'geraete',
      geraetezeit: '2026-11-20T10:00:00',
      signierer: gerade('C').signierer,
    });
    expect(markeLesen(m)).toMatchObject({ geraet: 'C', eingang: 40, pruefwert: standPruefwert(s) });
    expect(m.kopf.teile).toHaveLength(0);
    const r = vorgangAnwenden(s, m, 41, KT);
    expect(r.ergebnisse[0]?.ausgang.art).toBe('gleich');
    expect((await markenPruefen([m], schluesselVon)).map((x) => x.geraet)).toEqual(['C']);
    // signed by the wrong key, unknown device, unsigned, a transaction of another kind
    expect(await markenPruefen([m], (g) => schluesselVon(g === 'C' ? 'A' : g))).toEqual([]);
    expect(await markenPruefen([m], () => undefined)).toEqual([]);
    const ohne = { ...m, signatur: undefined } as unknown as Vorgang;
    expect(await markenPruefen([ohne], schluesselVon)).toEqual([]);
    expect(markeLesen(await vorgang('A', 1, [nachname('a', 'b')]))).toBeUndefined();
  });

  it('confirms only through another device; a contradicting mark withholds it', () => {
    const kopf = { eingang: 40, pruefwert: 'a'.repeat(64), geraet: 'A' };
    const m = (geraet: string, pruefwert: string, eingang = 40): Marke => ({
      geraet,
      eingang,
      pruefwert,
      kennung: `${geraet}:1`,
    });
    const gut = 'a'.repeat(64);
    const schlecht = 'b'.repeat(64);
    expect(vollstandBestaetigung(kopf, [m('B', gut)]).bestaetigt).toBe(true);
    expect(vollstandBestaetigung(kopf, [m('B', gut)]).durch).toEqual(['B']);
    expect(vollstandBestaetigung(kopf, [m('A', gut)]).bestaetigt).toBe(false); // the creator itself
    expect(vollstandBestaetigung(kopf, [m('B', gut)], 'B').bestaetigt).toBe(false); // the asking device
    expect(vollstandBestaetigung(kopf, [m('B', gut, 39)]).bestaetigt).toBe(false); // other number
    expect(vollstandBestaetigung(kopf, [m('B', gut), m('B', schlecht)]).bestaetigt).toBe(false);
    const w = vollstandBestaetigung(kopf, [m('B', gut), m('C', schlecht)]);
    expect(w.bestaetigt).toBe(false);
    expect(w.widerspruch.map((x) => x.geraet)).toEqual(['C']);
  });

  it('vollstandFaellig: after 500 transactions or 30 days, on the first one, never without news', () => {
    const tag = 86_400_000;
    expect(vollstandFaellig(undefined, 0, 0)).toBe(false);
    expect(vollstandFaellig(undefined, 3, 0)).toBe(true);
    expect(vollstandFaellig({ eingang: 100, zeitMs: 0 }, 599, tag)).toBe(false);
    expect(vollstandFaellig({ eingang: 100, zeitMs: 0 }, 600, tag)).toBe(true);
    expect(vollstandFaellig({ eingang: 100, zeitMs: 0 }, 101, 29 * tag)).toBe(false);
    expect(vollstandFaellig({ eingang: 100, zeitMs: 0 }, 101, 30 * tag)).toBe(true);
    expect(vollstandFaellig({ eingang: 100, zeitMs: 0 }, 100, 90 * tag)).toBe(false);
  });
});

describe('Z-22: a new device fetches a full state and replays', () => {
  const z22 = (): { gesamt: number; laeufe: Lauf[] } => {
    const f = DATEI.faelle.find((x) => x.id === 'Z-22');
    return { gesamt: f?.gesamt ?? 0, laeufe: f?.laeufe ?? [] };
  };
  it('the case is in the file with all its runs', () => {
    expect(z22().gesamt).toBe(60);
    expect(z22().laeufe.length).toBeGreaterThanOrEqual(5);
  });

  for (const [i, lauf] of (DATEI.faelle.find((x) => x.id === 'Z-22')?.laeufe ?? []).entries()) {
    it(`run ${i + 1}: ${lauf.titel}`, async () => {
      const { gesamt } = z22();
      const eintraege = await Promise.all(
        lauf.vollstaende.map(async (v, k) => ({
          id: `2026-11-${String(k + 1).padStart(2, '0')}`,
          geraet: v.von,
          block: (await block(verlauf.staende[v.bei] as AnwendStand, v.von)).block,
        })),
      );
      const markenVorgaenge = await Promise.all(
        lauf.marken.map((m) => marke(m.von, verlauf.staende[m.bei] as AnwendStand, m.wert)),
      );
      const marken = await markenPruefen(markenVorgaenge, schluesselVon);
      const g = await vollstandHolenUndLaden({
        server: fakeServer(eintraege),
        verein: VEREIN,
        schluessel,
        packer: zlibPacker,
        schluesselVon,
        marken,
        eigenesGeraet: 'C',
      });
      const soll = lauf.erwartet.geladenBei;
      let start: AnwendStand;
      if (soll === null) {
        expect(g.art).toBe('keiner');
        start = startStand();
      } else {
        expect(g.art).toBe('geladen');
        if (g.art !== 'geladen') return;
        expect(g.kopf.eingang).toBe(soll);
        expect(g.stand.eingang).toBe(soll);
        expect(g.uebersprungen).toEqual(lauf.erwartet.uebersprungen ?? []);
        expect(standPruefwert(g.stand)).toBe(standPruefwert(verlauf.staende[soll] as AnwendStand));
        start = g.stand;
      }
      // C replays the protocol after it, in any order and with repeats
      const nach = verlauf.eingaenge.filter((e) => e.eingang <= gesamt);
      const r = eingaengeAnwenden(start, [...nach].reverse().concat(nach), () => KT);
      expect(r.wartend).toHaveLength(0);
      expect(r.stand.eingang).toBe(gesamt);
      expect(standPruefwert(r.stand)).toBe(standPruefwert(verlauf.staende[gesamt] as AnwendStand));
      expect(r.stand.kette).toBe((verlauf.staende[gesamt] as AnwendStand).kette);
    });
  }
});

describe('Z-23: the server shows two devices different things at receipt 50', () => {
  it('marks disagree: noted as „unterschiedliche Stände“, no full state at 50 confirmed, nothing repaired', async () => {
    const f = DATEI.faelle.find((x) => x.id === 'Z-23');
    const bei = f?.bei ?? 0;
    expect(bei).toBe(50);
    const gemeinsam = verlauf.staende[49] as AnwendStand;
    const x = await vorgang('A', 40, [nachname('n34', 'x-server-1')]);
    const y = await vorgang('A', 40, [nachname('n34', 'y-server-2')]);
    const [x2] = [await vorgang('A', 40, [nachname('n34', 'x-server-1')])];
    expect(x2).toBeDefined();
    const s1 = vorgangAnwenden(gemeinsam, x, 50, KT).stand;
    const s2 = vorgangAnwenden(gemeinsam, y, 50, KT).stand;
    expect(standPruefwert(s1)).not.toBe(standPruefwert(s2));
    expect(s1.kette).not.toBe(s2.kette);

    const mB = await marke('B', s1, 'richtig');
    const mC = await marke('C', s2, 'richtig');
    const marken = await markenPruefen([mB, mC], schluesselVon);
    const meldungen = markenAbweichungen(s1, marken);
    expect(meldungen.join('\n')).toContain(String(f?.erwartet?.['meldungEnthaelt']));
    expect(meldungen.join('\n')).toContain('Eingang 50');

    // A's full state from view 1 is not confirmed although B agrees: C contradicts
    const { kopf } = await block(s1, 'A');
    const b = vollstandBestaetigung(kopf, marken);
    expect(b.bestaetigt).toBe(f?.erwartet?.['vollstandBestaetigt']);
    expect(b.widerspruch.map((m) => m.geraet)).toEqual(['C']);
    expect(vollstandWaehlen([{ kopf }], marken).gewaehlt).toBeUndefined();
    // the states stay as they are
    expect(standPruefwert(s1)).toBe(standPruefwert(vorgangAnwenden(gemeinsam, x, 50, KT).stand));

    // a transaction written on view 2 (basis 50, its chain) meets view 1: the chain's fork note (Z2)
    const d = await vorgang('D', 1, [nachname('y-server-2', 'weiter')], {
      basis: 50,
      basisKette: s2.kette,
    });
    const r = vorgangAnwenden(s1, d, 51, KT);
    expect(r.stand.meldungen.join('\n')).toContain(String(f?.erwartet?.['kettenMeldungEnthaelt']));
    expect(r.stand.meldungen.join('\n')).toContain('unterschiedliche Stände');
  });
});

describe('recomputing from a full state (Z-09 forgery suspicion)', () => {
  it('the first of two transactions with one number is not left applied: both and every later one are rejected', async () => {
    const vollstand = verlauf.staende[20] as AnwendStand;
    const jetzt = String(vollstand.bestand.objekte.get('p1')?.felder.nachname?.at(-1)?.wert);
    const a21 = await vorgang('F', 1, [nachname(jetzt, 'echt-1')]);
    const f1 = await vorgang('F', 2, [nachname('echt-1', 'echt-2')]);
    const f2 = await vorgang('F', 2, [nachname('echt-1', 'gefaelscht')]); // same number, other content
    const f3 = await vorgang('F', 3, [nachname('echt-2', 'spaeter')]);
    const eingaenge: Eingangsvorgang[] = [a21, f1, f2, f3].map((v, i) => ({
      eingang: 21 + i,
      vorgang: v,
    }));
    // the plain way: the first is applied and stays, the second is the forgery
    const einfach = eingaengeAnwenden(vollstand, eingaenge, () => KT);
    expect(einfach.stand.bestand.objekte.get('p1')?.felder.nachname?.at(-1)?.wert).toBe('echt-2');
    // from the full state with the suspicion known: F's number 2 and 3 are all rejected; its 1 stays
    const neu = neuAbVollstand(vollstand, eingaenge, () => KT);
    expect(neu.verdaechtig.get('F')).toBe(2);
    expect(neu.stand.bestand.objekte.get('p1')?.felder.nachname?.at(-1)?.wert).toBe('echt-1');
    const aus = new Map(neu.ergebnisse.map((e) => [e.kennung, e.ausgang]));
    expect(aus.get('F:1')?.art).toBe('uebernommen');
    expect(aus.get('F:2')?.art).toBe('abgelehnt');
    expect(aus.get('F:3')?.art).toBe('abgelehnt');
    expect(JSON.stringify(aus.get('F:2'))).toContain('zwei verschiedene Vorgänge');
    // deterministic: the same on every device, any order
    const gemischt = neuAbVollstand(
      vollstand,
      [...eingaenge].reverse().concat(eingaenge),
      () => KT,
    );
    expect(standPruefwert(gemischt.stand)).toBe(standPruefwert(neu.stand));
    // nothing suspicious: it is the plain replay
    const sauber = neuAbVollstand(vollstand, [eingaenge[0] as Eingangsvorgang], () => KT);
    expect(sauber.verdaechtig.size).toBe(0);
  });
});
