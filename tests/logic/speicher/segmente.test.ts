/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { describe, expect, it } from 'vitest';
import {
  STAND_FORMAT_2,
  blockPruefsumme,
  bloeckeEntwerfen,
  kopfLesen,
  kopfText,
  standAusBloecken,
  type BlockEintrag,
  type Kopf2,
} from '../../../src/logic/speicher/segmente';
import { StandFehler, standText } from '../../../src/logic/speicher/vereinsstand';
import { beispielstand } from './beispielstand';

const slot = (n: number) => `bestand:b:${n.toString(16).padStart(8, '0')}`;

async function kopfAus(): Promise<{ kopf: Kopf2; texte: Map<string, string> }> {
  const s = beispielstand();
  const texte = new Map<string, string>();
  const bloecke: BlockEintrag[] = [];
  for (const [i, e] of bloeckeEntwerfen(s).entries()) {
    const klar = e.text();
    texte.set(slot(i), klar);
    bloecke.push({
      slot: slot(i),
      art: e.art,
      nr: e.nr,
      anzahl: e.refs.length,
      pruef: await blockPruefsumme(klar),
    });
  }
  return {
    kopf: {
      format: STAND_FORMAT_2,
      serie: 's1',
      datei: s.datei,
      sicherungAm: s.sicherungAm,
      uebernommenAm: s.uebernommenAm,
      vergleich: s.abbildung.vergleich,
      bloecke,
    },
    texte,
  };
}

describe('bv-stand:2 head and blocks', () => {
  it('rebuilds exactly the stock, in the same order', async () => {
    const { kopf, texte } = await kopfAus();
    const r = standAusBloecken(kopf, (e) => texte.get(e.slot)!);
    expect(standText(r)).toBe(standText(beispielstand()));
  });

  it('the head round-trips as text; the old format is recognised', async () => {
    const { kopf } = await kopfAus();
    const u = kopfLesen(kopfText(kopf));
    expect(u.art === 'v2' && u.kopf).toEqual(kopf);
    expect(kopfLesen(standText(beispielstand())).art).toBe('v1');
  });

  it('refuses unknown fields, other formats, gaps, doubles and bad slots', async () => {
    const { kopf } = await kopfAus();
    const roh = JSON.parse(kopfText(kopf)) as Record<string, unknown> & {
      bloecke: { slot: string; anzahl: number; pruef: string }[];
    };
    const mit = (f: (r: typeof roh) => void) => {
      const k = JSON.parse(JSON.stringify(roh)) as typeof roh;
      f(k);
      return JSON.stringify(k);
    };
    expect(() => kopfLesen(mit((r) => (r.extra = 1)))).toThrow(StandFehler);
    expect(() => kopfLesen(mit((r) => (r.format = 'bv-stand:9')))).toThrow(StandFehler);
    expect(() => kopfLesen(mit((r) => (r.bloecke[0]!.slot = 'bestand:b:../x')))).toThrow(
      StandFehler,
    );
    expect(() => kopfLesen(mit((r) => (r.bloecke[1]!.slot = r.bloecke[0]!.slot)))).toThrow(
      /Platz doppelt/,
    );
    expect(() => kopfLesen(mit((r) => (r.bloecke[0]!.anzahl = 0)))).toThrow(StandFehler);
    expect(() => kopfLesen(mit((r) => (r.bloecke[0]!.pruef = 'zz')))).toThrow(StandFehler);
    expect(() => kopfLesen(mit((r) => r.bloecke.splice(0, 1)))).toThrow(/fehlt in der Liste/);
    expect(() => kopfLesen('nope')).toThrow(StandFehler);
  });

  it('refuses a block with a wrong count, wrong place or a broken object', async () => {
    const { kopf, texte } = await kopfAus();
    const e = kopf.bloecke[0]!;
    const orig = texte.get(e.slot)!;
    const gib = (t: string) => () =>
      standAusBloecken(kopf, (x) => (x.slot === e.slot ? t : texte.get(x.slot)!));
    const o = JSON.parse(orig) as { art: string; nr: number; eintraege: unknown[] };
    expect(gib(JSON.stringify({ ...o, eintraege: o.eintraege.slice(1) }))).toThrow(/Anzahl/);
    expect(gib(JSON.stringify({ ...o, nr: 7 }))).toThrow(/andere Stelle/);
    expect(
      gib(JSON.stringify({ ...o, eintraege: [{ id: 'x' }, ...o.eintraege.slice(1)] })),
    ).toThrow(StandFehler);
    expect(gib(JSON.stringify({ ...o, extra: 1 }))).toThrow(StandFehler);
  });
});
