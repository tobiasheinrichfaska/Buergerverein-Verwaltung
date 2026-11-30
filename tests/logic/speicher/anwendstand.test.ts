// Z4: the application state stored and read back strictly, the view with pending own transactions,
// chain values cut, migration of a stock without application state.
import { describe, expect, it } from 'vitest';
import {
  eingaengeAnwenden,
  standPruefwert,
  vorgangAnwenden,
  type AnwendStand,
} from '../../../src/logic/abgleich/anwenden';
import { vorgangKennung } from '../../../src/logic/abgleich/vorgang';
import {
  KETTEN_BEHALTEN,
  anwendStandAus,
  anwendStandVon,
  ausstehendBereinigen,
  ausstehendHinzufuegen,
  eindeutigAusBestand,
  kettenKuerzen,
  sektionenAus,
  sichtBerechnen,
  standMitAnwend,
  zusatzAus,
  zusatzLesen,
  type AnwendSektionen,
} from '../../../src/logic/speicher/anwendstand';
import { StandFehler, type Vereinsstand } from '../../../src/logic/speicher/vereinsstand';
import { KT, TAG, kette, nachname, vorgang } from '../abgleich/vollstandHilfen';
import { beispielstand } from './beispielstand';

const json = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const stand = (b: AnwendStand['bestand']): Vereinsstand => ({
  datei: 'x',
  sicherungAm: '2026-11-01T00:00:00',
  uebernommenAm: '2026-11-20T00:00:00',
  abbildung: { bestand: b, pruefprotokoll: [], vergleich: {} },
});

describe('sections: every part of the state goes out and comes back the same', () => {
  it('round trip through JSON keeps the check value (with a proposal, a number key, a held-back one)', async () => {
    const { staende, eingaenge } = await kette(20);
    // a transaction of B that arrives before its predecessor: held back
    const frueh = await vorgang('B', 99, [nachname('x', 'y')]);
    let s = staende.at(-1) as AnwendStand;
    s = vorgangAnwenden(s, frueh, s.eingang + 1, KT).stand;
    expect(s.zurueck.size).toBe(1);
    expect(
      s.gruppen.size + [...s.ausgaenge.values()].filter((a) => a.art === 'vorschlag').length,
    ).toBeGreaterThan(0);
    expect(s.eindeutig.get('mitgliedsnummer:1')).toBe('A:3');
    expect(eingaenge).toHaveLength(20);

    const sek = json(sektionenAus(zusatzAus(s)));
    const z = zusatzLesen(sek);
    const zurueck = anwendStandAus(s.bestand, z);
    expect(standPruefwert(zurueck)).toBe(standPruefwert(s));
    expect(zurueck.eingang).toBe(s.eingang);
    expect(zurueck.kette).toBe(s.kette);
    expect(zurueck.ketten).toEqual(s.ketten);
    expect(zurueck.zurueck.size).toBe(1);
  });

  it('refuses a damaged section: counts that do not fit, a wrong chain, bad check values', async () => {
    const { staende } = await kette(6);
    const ok = json(sektionenAus(zusatzAus(staende.at(-1) as AnwendStand)));
    expect(() => zusatzLesen(json(ok))).not.toThrow();
    const kaputt = (f: (s: AnwendSektionen) => void) => {
      const k = json(ok) as { -readonly [K in keyof AnwendSektionen]: AnwendSektionen[K] };
      f(k as AnwendSektionen);
      return () => zusatzLesen(k as AnwendSektionen);
    };
    expect(kaputt((k) => ((k.meta as { eingang: number }).eingang = 99))).toThrow(StandFehler);
    expect(kaputt((k) => ((k.ketten as string[])[3] = 'x'))).toThrow(StandFehler);
    expect(kaputt((k) => (k.koepfe as [string, number, string][]).pop())).toThrow(StandFehler);
    expect(
      kaputt(
        (k) =>
          (((k.koepfe as [string, number, string][])[0] as [string, number, string])[2] = 'zz'),
      ),
    ).toThrow(StandFehler);
    expect(kaputt((k) => (k.ausgaenge as unknown[]).push(['A:1', { art: 'unbekannt' }]))).toThrow(
      StandFehler,
    );
    expect(kaputt((k) => (k.eindeutig as unknown[]).push(['a', 'b'], ['a', 'c']))).toThrow(
      StandFehler,
    );
    expect(kaputt((k) => ((k.meta as { format: string }).format = 'bv-anwend:9'))).toThrow(
      StandFehler,
    );
    expect(kaputt((k) => ((k.meta as unknown as Record<string, unknown>)['fremd'] = 1))).toThrow(
      StandFehler,
    );
  });
});

describe('chain values cut', () => {
  it('does not change the check value; a basis below the cut is not checked, one above is', async () => {
    const { staende } = await kette(30);
    const s = staende.at(-1) as AnwendStand;
    const kurz = kettenKuerzen(s, 5);
    expect(kurz.kettenAb).toBe(26);
    expect(standPruefwert(kurz)).toBe(standPruefwert(s));
    expect(kurz.ketten[30]).toBe(s.kette);
    expect(kurz.ketten[10]).toBe('');
    // stored form carries only the last ones
    expect(zusatzAus(kurz).ketten).toHaveLength(5);
    // old basis with a wrong chain value: no fork note below the cut …
    const alt = await vorgang('A', 40, [nachname('n29', 'n30')], {
      basis: 10,
      basisKette: 'f'.repeat(64),
    });
    expect(vorgangAnwenden(kurz, alt, 31, KT).stand.meldungen.join()).not.toContain('Gabelung');
    // … but still checked when it is within the kept ones
    const neu = await vorgang('A', 40, [nachname('n29', 'n30')], {
      basis: 28,
      basisKette: 'f'.repeat(64),
    });
    expect(vorgangAnwenden(kurz, neu, 31, KT).stand.meldungen.join()).toContain('Gabelung');
    expect(vorgangAnwenden(s, alt, 31, KT).stand.meldungen.join()).toContain('Gabelung'); // not cut: checked
    expect(KETTEN_BEHALTEN).toBe(1000);
  });
});

describe('large transactions (#19) in the stored state', () => {
  it('a pending and a held-back transaction with content blocks come back the same (strict reading)', async () => {
    const { staende } = await kette(4);
    const s0 = staende[4] as AnwendStand;
    // 1 300 parts of 2 fields of one object: over 500, so the content lies in blocks
    const viele = Array.from({ length: 1300 }, (_, i) => nachname(`a${i}`, `b${i}`));
    const gross = await vorgang('C', 1, viele, { eindeutig: ['soll:z1:2027-J'] });
    expect(gross.kopf.blocks?.length).toBeGreaterThan(1);
    // a later one of the same device waits for its predecessor: held back WITH its blocks
    const frueh = await vorgang('D', 2, viele);
    const s = vorgangAnwenden(s0, frueh, s0.eingang + 1, KT).stand;
    expect(s.zurueck.size).toBe(1);
    const sek = json(sektionenAus(zusatzAus(s, [gross])));
    const z = zusatzLesen(sek);
    expect(z.ausstehend).toEqual([gross]);
    const zurueck = anwendStandAus(s.bestand, z);
    expect(standPruefwert(zurueck)).toBe(standPruefwert(s));
    expect([...zurueck.zurueck.values()][0]?.vorgang).toEqual(frueh);
    // a changed block in the stored text is refused when reading
    const kaputt = {
      ...sek,
      ausstehend: sek.ausstehend.map((t, i) => (i === 0 ? t.replace('"b3"', '"b3x"') : t)),
    };
    expect(() => zusatzLesen(kaputt)).toThrow(StandFehler);
  });
});

describe('migration', () => {
  it('a stock without application state starts at receipt 0 with its numbers and references taken', () => {
    const s = beispielstand();
    expect(s.anwend).toBeUndefined();
    const a = anwendStandVon(s);
    expect(a.eingang).toBe(0);
    expect(a.kette).toBe('');
    expect(a.bestand).toBe(s.abbildung.bestand);
    expect(a.eindeutig.size).toBeGreaterThan(0);
    for (const k of a.eindeutig.keys()) expect(k).toMatch(/^(mitgliedsnummer|mandatsreferenz):/);
    expect(eindeutigAusBestand(s.abbildung.bestand).length).toBe(a.eindeutig.size);
  });
});

describe('view: confirmed state + pending own transactions', () => {
  it('shows the pending change, does not touch the confirmed state, never counts one twice', async () => {
    const { staende } = await kette(4);
    const bestaetigt = staende[4] as AnwendStand;
    const v1 = await vorgang('C', 1, [nachname('n3', 'neu1')]);
    const v2 = await vorgang('C', 2, [nachname('neu1', 'neu2')]);
    let rec = stand(bestaetigt.bestand);
    rec = standMitAnwend(rec, bestaetigt, []);
    rec = ausstehendHinzufuegen(rec, v1);
    rec = ausstehendHinzufuegen(rec, v2);
    expect(() => ausstehendHinzufuegen(rec, v2)).toThrow();
    const a = anwendStandVon(rec);
    const sicht = sichtBerechnen(a, rec.anwend?.ausstehend ?? [], TAG);
    expect(sicht.bestand.objekte.get('p1')?.felder.nachname?.at(-1)?.wert).toBe('neu2');
    expect(a.bestand.objekte.get('p1')?.felder.nachname?.at(-1)?.wert).toBe('n3'); // unchanged
    expect([...sicht.voraussichtlich.values()].map((x) => x.art)).toEqual([
      'uebernommen',
      'uebernommen',
    ]);

    // the server confirms the first: it arrives as receipt 5; the pending list shrinks, the view is the same
    const r = eingaengeAnwenden(bestaetigt, [{ eingang: 5, vorgang: v1 }], () => KT);
    const rec2 = standMitAnwend(rec, r.stand);
    expect(rec2.anwend?.ausstehend.map((v) => vorgangKennung(v.kopf))).toEqual(['C:2']);
    const sicht2 = sichtBerechnen(anwendStandVon(rec2), rec2.anwend?.ausstehend ?? [], TAG);
    expect(sicht2.bestand.objekte.get('p1')?.felder.nachname?.at(-1)?.wert).toBe('neu2');
    // handing the same pending list again does not apply the confirmed one a second time
    const doppelt = sichtBerechnen(r.stand, [v1, v2], TAG);
    expect(doppelt.bestaetigt).toEqual(['C:1']);
    expect(doppelt.bestand.objekte.get('p1')?.felder.nachname?.at(-1)?.wert).toBe('neu2');
    expect(doppelt.bestand.protokoll.filter((x) => x.vorgang === 'C:1')).toHaveLength(1);
  });

  it('a pending change that is no longer valid is predicted as a proposal; the number the server holds with another content is reported', async () => {
    const { staende } = await kette(4);
    const s = staende[4] as AnwendStand;
    const alt = await vorgang('C', 1, [nachname('xx', 'zz')]);
    const sicht = sichtBerechnen(s, [alt], TAG);
    expect(sicht.voraussichtlich.get('C:1')?.art).toBe('vorschlag');
    const andere = await vorgang('C', 1, [nachname('n3', 'eins')]);
    const r = eingaengeAnwenden(s, [{ eingang: 5, vorgang: andere }], () => KT);
    const b = ausstehendBereinigen(r.stand, [alt]);
    expect(b.abweichend).toEqual(['C:1']);
    expect(b.ausstehend).toHaveLength(0);
  });
});
