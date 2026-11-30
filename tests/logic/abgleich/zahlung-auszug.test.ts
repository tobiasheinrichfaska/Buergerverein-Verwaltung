// A statement row can be booked once club-wide: two devices book the same row, in every delivery order
// exactly one booking stands and the other is rejected with a plain reason.
import { describe, expect, it } from 'vitest';
import {
  anwendStandNeu,
  eingaengeAnwenden,
  standPruefwert,
  vorgangAnwenden,
  type AnwendKontext,
} from '../../../src/logic/abgleich/anwenden';
import {
  zahlungErfassenVorgang,
  zahlungStornierenVorgang,
  type VorgangKontext,
} from '../../../src/logic/abgleich/fachvorgang';
import { ausgangText } from '../../../src/logic/abgleich/vorgang';
import { auszugLesen } from '../../../src/logic/beitraege/kontoauszug';
import { zahlungenZuordnen } from '../../../src/logic/beitraege/zahlungen';
import { mitgliedAnlegen } from '../../../src/logic/modell/mitglied';
import { LEERER_BESTAND } from '../../../src/logic/modell/typen';

const AM = '2026-11-20T10:00:00';
const KT: AnwendKontext = { tag: '2026-11-20' };
const wer = { am: AM, von: 'anna', geraet: 'A' };
const ctx = (geraet: string, nr = 1, benutzer = 'anna'): VorgangKontext => ({
  verein: 'v-1',
  geraet,
  nr,
  basis: 0,
  basisKette: '',
  benutzer,
  geraetezeit: AM,
  zufall: (n: number) => new Uint8Array(n).fill(7),
});
const zaehler = (p: string) => {
  let n = 0;
  return () => `${p}${++n}`;
};

async function aufbau() {
  const m = mitgliedAnlegen(
    LEERER_BESTAND,
    zaehler('k'),
    { nachname: 'Eins', vorname: 'Anna', eintritt: '2020-01-01' },
    wer,
  );
  const auszug = auszugLesen(
    'a.csv',
    'Buchungstag;Betrag;Verwendungszweck;Name;IBAN\n02.11.2026;24,00;Beitrag;Anna Eins;',
  );
  const schluessel = zahlungenZuordnen(m.bestand, auszug, '2026-11-21')[0]?.schluessel as string;
  const z = {
    mitgliedschaftId: m.mitgliedschaftId,
    datum: '2026-11-02',
    betragCent: 2400,
    text: 'Beitrag',
    auszug: schluessel,
  };
  const a = await zahlungErfassenVorgang(ctx('A'), m.bestand, zaehler('a'), z);
  const b = await zahlungErfassenVorgang(ctx('B', 1, 'bert'), m.bestand, zaehler('b'), z);
  return { start: m.bestand, schluessel, z, a, b };
}

const buchungen = (s: {
  bestand: { objekte: ReadonlyMap<string, { art: string; bezug: Record<string, string> }> };
}) =>
  [...s.bestand.objekte.values()].filter(
    (o) => o.art === 'kontobuchung' && o.bezug.stornoVon === undefined,
  );

describe('Zahlung aus Kontoauszug: ein Schlüssel für den ganzen Verein', () => {
  it('the transaction registers the row key; by hand registers none', async () => {
    const { a, schluessel, start, z } = await aufbau();
    expect(a.vorgang.kopf.eindeutig).toEqual([schluessel]);
    const hand = await zahlungErfassenVorgang(ctx('A'), start, zaehler('h'), {
      ...z,
      auszug: undefined,
    } as never);
    expect(hand.vorgang.kopf.eindeutig).toEqual([]);
  });

  it('two devices, both delivery orders: exactly one booking, the later rejected with the reason', async () => {
    const { start, a, b } = await aufbau();
    for (const [erst, zweit] of [
      [a, b],
      [b, a],
    ] as const) {
      const r1 = vorgangAnwenden(anwendStandNeu(start), erst.vorgang, 1, KT);
      expect(r1.ergebnisse[0]?.ausgang.art).toBe('uebernommen');
      const r2 = vorgangAnwenden(r1.stand, zweit.vorgang, 2, KT);
      const ausgang = r2.ergebnisse[0]?.ausgang;
      expect(ausgang?.art).toBe('abgelehnt');
      expect(ausgangText(ausgang as never)).toMatch(
        /Diese Auszugszeile wurde bereits gebucht von (anna|bert) am 20\.11\.2026/,
      );
      expect(buchungen(r2.stand)).toHaveLength(1);
    }
  });

  it('every device reaches the same state whatever the arrival order', async () => {
    const { start, a, b } = await aufbau();
    const p1 = { eingang: 1, vorgang: a.vorgang };
    const p2 = { eingang: 2, vorgang: b.vorgang };
    const s0 = anwendStandNeu(start);
    const x = eingaengeAnwenden(s0, [p1, p2], () => KT).stand;
    const y = eingaengeAnwenden(s0, [p2, p2, p1, p1, p2], () => KT).stand;
    expect(standPruefwert(x)).toBe(standPruefwert(y));
    expect(buchungen(x)).toHaveLength(1);
  });

  it('after a reversal the row is free again; two devices rebooking it collide once more', async () => {
    const { start, a, z } = await aufbau();
    let s = vorgangAnwenden(anwendStandNeu(start), a.vorgang, 1, KT).stand;
    const buchungId = [...s.bestand.objekte.values()].find((o) => o.art === 'kontobuchung')
      ?.id as string;
    const st = await zahlungStornierenVorgang(
      ctx('A', 2),
      a.bestand,
      zaehler('s'),
      buchungId,
      '2026-11-22',
    );
    s = vorgangAnwenden(s, st.vorgang, 2, KT).stand;
    // C and D know booking and reversal and book the row again
    const c = await zahlungErfassenVorgang(ctx('C'), s.bestand, zaehler('c'), z);
    const d = await zahlungErfassenVorgang(ctx('D'), s.bestand, zaehler('d'), z);
    expect(c.vorgang.kopf.eindeutig[0]).toMatch(/#1$/);
    const r1 = vorgangAnwenden(s, c.vorgang, 3, KT);
    expect(r1.ergebnisse[0]?.ausgang.art).toBe('uebernommen');
    const r2 = vorgangAnwenden(r1.stand, d.vorgang, 4, KT);
    expect(r2.ergebnisse[0]?.ausgang.art).toBe('abgelehnt');
    // a device that did not know the reversal still collides with the first booking
    const e = await zahlungErfassenVorgang(ctx('E'), a.bestand, zaehler('e'), z).catch(
      (x: Error) => x,
    );
    expect(e).toBeInstanceOf(Error);
    expect(String((e as Error).message)).toMatch(/bereits gebucht/);
  });
});
