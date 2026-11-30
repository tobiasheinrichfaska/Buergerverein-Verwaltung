// Plays the merge cases Z-01 … Z-20, Z-24, Z-25 (tests/fixtures/zusammenfuehren/faelle.json, data) through
// `vorgangAnwenden` and checks, for every run, that devices fed in other orders and with repeats end with
// the same `standPruefwert`.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  anwendStandNeu,
  bestandKanonisch,
  eingaengeAnwenden,
  standPruefwert,
  vorgangAnwenden,
  voraussetzungPruef,
  type AnwendStand,
  type Eingangsvorgang,
} from '../../../src/logic/abgleich/anwenden';
import {
  vorgangErzeugen,
  vorgangKennung,
  type Ausgang,
  type TeilInhalt,
  type Vorgang,
} from '../../../src/logic/abgleich/vorgang';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';
import { wertAm } from '../../../src/logic/modell/eintraege';
import { kanonisch } from '../../../src/logic/modell/kanonisch';
import {
  LEERER_BESTAND,
  type Bestand,
  type Eintrag,
  type Feld,
  type Objektart,
} from '../../../src/logic/modell/typen';

// ---- the data format ------------------------------------------------------------------------

type EintragSpec = string | number | boolean | null | Record<string, unknown>;
interface TeilSpec {
  typ: 'anlegen' | 'feld';
  objekt: string;
  objektart?: Objektart;
  bezug?: Record<string, string>;
  feld?: string;
  vorher?: EintragSpec[];
  nachher?: EintragSpec[];
}
interface VorgangSpec {
  geraet: string;
  nr: number;
  basis?: number;
  benutzer: string;
  art?: 'aendern' | 'entscheidung';
  atomar?: boolean;
  geraetezeit?: string;
  eindeutig?: string[];
  voraussetzungen?: { objekt: string; feld: string; gelesen: EintragSpec[] }[];
  bezugVorschlag?: string;
  teile: TeilSpec[];
}
type Erwartet = {
  ausgaenge?: Record<string, string | { art: string; [k: string]: unknown }>;
  felder?: Record<string, unknown[]>;
  offen?: {
    vorgang: string;
    objekt: string;
    feld: string;
    vorher: unknown[];
    jetzt: unknown[];
    vorgeschlagen: unknown[];
  }[];
  offenAnzahl?: number;
  objekte?: { vorhanden?: string[]; fehlen?: string[] };
  status?: Record<string, string>;
  meldungen?: string[];
  zeilenVon?: Record<string, number>;
  zurueckgestellt?: number;
  wertAm?: Record<string, string>;
};
interface Fall {
  id: string;
  titel: string;
  status?: 'offen' | 'vollstand';
  braucht?: string;
  start?: {
    objekte: {
      id: string;
      art: Objektart;
      bezug?: Record<string, string>;
      felder?: Record<string, EintragSpec[]>;
    }[];
    eindeutig?: string[];
  };
  vorgaenge?: Record<string, VorgangSpec>;
  objekteGleich?: boolean;
  laeufe?: { reihenfolge: string[]; erwartet: Erwartet }[];
}

const DATEI = JSON.parse(
  readFileSync(new URL('../../fixtures/zusammenfuehren/faelle.json', import.meta.url), 'utf8'),
) as { tag: string; faelle: Fall[] };

const AM = '2026-11-20T10:00:00';
const fest = (n: number) => new Uint8Array(n).fill(3);

function eintraege(spec: readonly EintragSpec[] | undefined): Feld {
  return (spec ?? []).map((e): Eintrag => {
    if (typeof e === 'object' && e !== null)
      return {
        ...e,
        ...('erfasstAm' in e ? {} : { erfasstAm: AM }),
        ...('quelle' in e ? {} : { quelle: 'app' }),
      } as unknown as Eintrag;
    return { wert: e, erfasstAm: AM, quelle: 'app' };
  });
}

function startBestand(fall: Fall): Bestand {
  let b = LEERER_BESTAND;
  for (const o of fall.start?.objekte ?? []) {
    b = objektAnlegen(b, o.id, o.art, o.bezug ?? {});
    for (const [feld, spec] of Object.entries(o.felder ?? {}))
      b = aendern(b, `start-${o.id}-${feld}`, o.id, feld, eintraege(spec), {
        am: AM,
        quelle: 'werkseinstellung',
      });
  }
  return b;
}

async function bauen(spec: VorgangSpec, ref: AnwendStand): Promise<Vorgang> {
  const basis = spec.basis ?? 0;
  const teile = spec.teile.map((t): TeilInhalt =>
    t.typ === 'anlegen'
      ? {
          typ: 'anlegen',
          objektId: t.objekt,
          objektart: t.objektart as Objektart,
          bezug: t.bezug ?? {},
        }
      : {
          typ: 'feld',
          objektId: t.objekt,
          feld: t.feld ?? '',
          vorher: eintraege(t.vorher),
          nachher: eintraege(t.nachher),
        },
  );
  return vorgangErzeugen(
    {
      verein: 'v-1',
      geraet: spec.geraet,
      nr: spec.nr,
      basis,
      basisKette: basis > 0 ? (ref.ketten[basis] ?? '') : '',
      benutzer: spec.benutzer,
      seite: 'mitglieder',
      art: spec.art ?? 'aendern',
      atomar: spec.atomar ?? false,
      geraetezeit: spec.geraetezeit ?? AM,
      eindeutig: spec.eindeutig ?? [],
      voraussetzungen: (spec.voraussetzungen ?? []).map((x) => ({
        objektId: x.objekt,
        feld: x.feld,
        pruef: voraussetzungPruef(eintraege(x.gelesen)),
      })),
      ...(spec.bezugVorschlag !== undefined ? { bezugVorschlag: spec.bezugVorschlag } : {}),
      teile,
    },
    fest,
  );
}

const werte = (f: Feld | undefined) => (f ?? []).map((e) => e.wert);

interface Gespielt {
  ref: AnwendStand;
  eingaenge: Eingangsvorgang[];
  ausgaenge: Map<string, Ausgang>;
}

async function spielen(fall: Fall, reihenfolge: string[]): Promise<Gespielt> {
  const vorgaenge = fall.vorgaenge ?? {};
  const nameVon = new Map<string, string>();
  for (const [name, v] of Object.entries(vorgaenge)) {
    const k = `${v.geraet}:${v.nr}`;
    if (!nameVon.has(k)) nameVon.set(k, name);
  }
  let ref = anwendStandNeu(startBestand(fall), fall.start?.eindeutig ?? []);
  const gebaut = new Map<string, Vorgang>();
  const eingaenge: Eingangsvorgang[] = [];
  const ausgaenge = new Map<string, Ausgang>();
  const gesehen = new Set<string>();
  for (const [i, name] of reihenfolge.entries()) {
    const spec = vorgaenge[name];
    if (!spec) throw new Error(`Vorgang ${name} fehlt`);
    let v = gebaut.get(name);
    if (!v) {
      v = await bauen(spec, ref);
      gebaut.set(name, v);
    }
    const r = vorgangAnwenden(ref, v, i + 1, { tag: DATEI.tag });
    ref = r.stand;
    eingaenge.push({ eingang: i + 1, vorgang: v });
    const eigene = vorgangKennung(v.kopf);
    for (const e of r.ergebnisse) {
      if (e.kennung === eigene) {
        if (!gesehen.has(name)) ausgaenge.set(name, e.ausgang);
      } else ausgaenge.set(nameVon.get(e.kennung) ?? e.kennung, e.ausgang);
    }
    gesehen.add(name);
  }
  return { ref, eingaenge, ausgaenge };
}

function pruefen(g: Gespielt, erwartet: Erwartet) {
  const b = g.ref.bestand;
  for (const [name, soll] of Object.entries(erwartet.ausgaenge ?? {})) {
    const ist = g.ausgaenge.get(name);
    if (typeof soll === 'string') expect(ist?.art, `Ausgang ${name}`).toBe(soll);
    else {
      const { grundEnthaelt, ...rest } = soll as { grundEnthaelt?: string; [k: string]: unknown };
      expect(ist, `Ausgang ${name}`).toMatchObject(rest);
      if (grundEnthaelt !== undefined)
        expect(JSON.stringify(ist), `Grund ${name}`).toContain(grundEnthaelt);
    }
  }
  for (const [pfad, soll] of Object.entries(erwartet.felder ?? {})) {
    const [objekt = '', feld = ''] = pfad.split('.');
    expect(werte(b.objekte.get(objekt)?.felder[feld]), pfad).toEqual(soll);
  }
  for (const [pfad, soll] of Object.entries(erwartet.wertAm ?? {})) {
    const [ziel = '', tag = ''] = pfad.split('@');
    const [objekt = '', feld = ''] = ziel.split('.');
    expect(wertAm(b.objekte.get(objekt)?.felder[feld], tag), pfad).toBe(soll);
  }
  const offen = b.protokoll.filter((a) => a.status === 'vorschlag');
  if (erwartet.offen)
    expect(
      offen.map((a) => ({
        vorgang: a.vorgang,
        objekt: a.objektId,
        feld: a.feld,
        vorher: werte(a.vorher),
        jetzt: werte(b.objekte.get(a.objektId)?.felder[a.feld]),
        vorgeschlagen: werte(a.nachher),
      })),
    ).toEqual(erwartet.offen);
  if (erwartet.offenAnzahl !== undefined) expect(offen).toHaveLength(erwartet.offenAnzahl);
  for (const id of erwartet.objekte?.vorhanden ?? [])
    expect(b.objekte.has(id), `da: ${id}`).toBe(true);
  for (const id of erwartet.objekte?.fehlen ?? [])
    expect(b.objekte.has(id), `fehlt: ${id}`).toBe(false);
  for (const [id, status] of Object.entries(erwartet.status ?? {}))
    expect(b.protokoll.find((a) => a.id === id)?.status, `Status ${id}`).toBe(status);
  for (const teil of erwartet.meldungen ?? [])
    expect(g.ref.meldungen.join('\n'), `Meldung „${teil}“`).toContain(teil);
  for (const [k, n] of Object.entries(erwartet.zeilenVon ?? {}))
    expect(b.protokoll.filter((a) => a.vorgang === k)).toHaveLength(n);
  if (erwartet.zurueckgestellt !== undefined)
    expect(g.ref.zurueck.size).toBe(erwartet.zurueckgestellt);
}

// ---- delivery orders ----------------------------------------------------------------------------

function zufallsfolge(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function mischen<T>(liste: readonly T[], rnd: () => number): T[] {
  const a = [...liste];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}

/** A device that gets the packages in some order, in chunks, with repeats, and finally everything once more. */
function geraetSpielen(
  start: AnwendStand,
  eingaenge: readonly Eingangsvorgang[],
  lieferungen: readonly (readonly Eingangsvorgang[])[],
): AnwendStand {
  let stand = start;
  let wartend: readonly Eingangsvorgang[] = [];
  const ctx = () => ({ tag: DATEI.tag });
  for (const chunk of [...lieferungen, eingaenge]) {
    const r = eingaengeAnwenden(stand, [...wartend, ...chunk], ctx);
    stand = r.stand;
    wartend = r.wartend;
  }
  expect(wartend).toHaveLength(0);
  return stand;
}

// ---- the cases --------------------------------------------------------------------------------

// 'vollstand' = played in vollstand-faelle.test.ts (Z4), with its own data format
const abspielbar = DATEI.faelle.filter((f) => f.status === undefined);
const offene = DATEI.faelle.filter((f) => f.status === 'offen');

describe('Zusammenführen: Fälle als Daten', () => {
  it('every case Z-01 … Z-25 is in the file, the open ones say what they need', () => {
    const ids = DATEI.faelle.map((f) => f.id);
    expect(ids).toEqual(
      Array.from({ length: 25 }, (_, i) => `Z-${String(i + 1).padStart(2, '0')}`),
    );
    expect(offene.map((f) => f.id)).toEqual(['Z-21']);
    expect(DATEI.faelle.filter((f) => f.status === 'vollstand').map((f) => f.id)).toEqual([
      'Z-22',
      'Z-23',
    ]);
    for (const f of offene) expect(f.braucht).toMatch(/Z[3-6]/);
  });

  for (const fall of abspielbar) {
    (fall.laeufe ?? []).forEach((lauf, nr) => {
      const titel = `${fall.id} lauf ${nr + 1} (${lauf.reihenfolge.join(', ')}): ${fall.titel}`;
      it(titel, async () => {
        pruefen(await spielen(fall, lauf.reihenfolge), lauf.erwartet);
      });

      it(`${fall.id} lauf ${nr + 1}: every device ends with the same state, whatever the delivery`, async () => {
        const g = await spielen(fall, lauf.reihenfolge);
        const start = anwendStandNeu(startBestand(fall), fall.start?.eindeutig ?? []);
        const soll = standPruefwert(g.ref);
        const doppelt = [...g.eingaenge, ...g.eingaenge];
        const plaene: (readonly (readonly Eingangsvorgang[])[])[] = [
          [g.eingaenge],
          [[...g.eingaenge].reverse(), [...doppelt].reverse()],
          mischen(doppelt, zufallsfolge(7)).reduce<Eingangsvorgang[][]>((chunks, e, i) => {
            if (i % 2 === 0) chunks.push([]);
            chunks.at(-1)?.push(e);
            return chunks;
          }, []),
          [mischen(g.eingaenge, zufallsfolge(11)), mischen(doppelt, zufallsfolge(13))],
        ];
        for (const plan of plaene)
          expect(standPruefwert(geraetSpielen(start, g.eingaenge, plan))).toBe(soll);
      });
    });
  }

  it('Z-08: with the packages in another order the objects end the same', async () => {
    const fall = abspielbar.find((f) => f.id === 'Z-08');
    expect(fall?.objekteGleich).toBe(true);
    const staende = await Promise.all(
      (fall?.laeufe ?? []).map(async (l) => spielen(fall as Fall, l.reihenfolge)),
    );
    const objekte = staende.map((s) => kanonisch(bestandKanonisch(s.ref.bestand)).length);
    expect(
      new Set(
        staende.map((s) =>
          kanonisch((bestandKanonisch(s.ref.bestand) as { objekte: unknown }).objekte),
        ),
      ).size,
    ).toBe(1);
    expect(objekte).toHaveLength(2);
  });
});
