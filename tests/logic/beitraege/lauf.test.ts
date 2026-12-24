import { describe, expect, it } from 'vitest';
import { beitragsarten } from '../../../src/logic/ansichten/beitragsarten';
import { mitgliedDetail } from '../../../src/logic/ansichten/mitgliedDetail';
import {
  centTeilen,
  laeufe,
  laufBuchen,
  laufRueckgaengig,
  laufVorschau,
  monateVon,
} from '../../../src/logic/beitraege/lauf';
import {
  beitragsartAnlegen,
  beitragsartBeenden,
  beitragszuordnungAnlegen,
  beitragszuordnungBeenden,
} from '../../../src/logic/modell/beitraege';
import { aendern, BestandFehler, objektAnlegen } from '../../../src/logic/modell/bestand';
import { wertAm } from '../../../src/logic/modell/eintraege';
import { LEERER_BESTAND, type Bestand, type Eintrag } from '../../../src/logic/modell/typen';
import { beispielAbbildung } from '../speicher/beispielstand';

const wer = { am: '2027-01-02T10:00:00', von: 'anna', geraet: 'pc' };
const def = <T>(x: T | undefined): T => {
  if (x === undefined) throw new Error('missing');
  return x;
};
let n = 0;
const zaehler = () => () => `t${++n}`;
const e = (wert: Eintrag['wert']): Eintrag => ({ wert, erfasstAm: wer.am, quelle: 'app' });
const stichtag = '2027-01-01';

/** A small stock: one active membership per row of `zuordnungen` with the yearly amount and mode. */
function klein(zeilen: { euro: number; zahlweise: string }[], extra?: (b: Bestand) => Bestand) {
  const neu = zaehler();
  let b: Bestand = LEERER_BESTAND;
  zeilen.forEach((z, i) => {
    const mid = `mitgliedschaft:${i}`;
    b = objektAnlegen(b, mid, 'mitgliedschaft');
    b = aendern(b, `c${neu()}`, mid, 'mitgliedsnummer', [e(String(100 + i))], wer);
    b = aendern(b, `c${neu()}`, mid, 'eintritt', [e('2020-01-01')], wer);
    const r = beitragsartAnlegen(
      b,
      neu,
      {
        code: `E${i}`,
        bezeichnung: 'Einzel',
        familie: false,
        betrag: z.euro,
        ab: '2020-01-01',
      },
      wer,
    );
    const zu = beitragszuordnungAnlegen(
      r.bestand,
      neu,
      {
        mitgliedschaftId: mid,
        beitragsartId: r.id,
        zahlweise: 'j',
        status: 'a',
        seit: '2020-01-01',
      },
      wer,
    );
    b = zu.bestand;
    // v, m and old values (from the SPG import) are written straight in
    if (z.zahlweise !== 'j')
      b = aendern(b, `alt${neu()}`, zu.id, 'zahlweise', [e(z.zahlweise)], wer);
  });
  return { b: extra ? extra(b) : b, neu };
}

describe('Beitragslauf: Rundung', () => {
  it('splits cents with the remainder on the first parts, sum exact', () => {
    expect(centTeilen(1000, 12)).toEqual([84, 84, 84, 84, 83, 83, 83, 83, 83, 83, 83, 83]);
    expect(centTeilen(1000, 12).reduce((s, x) => s + x, 0)).toBe(1000);
    expect(centTeilen(10000, 4)).toEqual([2500, 2500, 2500, 2500]);
    expect(centTeilen(1, 4)).toEqual([1, 0, 0, 0]);
  });

  it('monthly 10 € over the year: 12 positions, 0,83 / 0,84, sum 10 €', () => {
    const { b } = klein([{ euro: 10, zahlweise: 'm' }]);
    const v = laufVorschau(b, { jahr: 2027, zeitraum: 'jahr', stichtag });
    const p = def(v.zeilen[0]).positionen;
    expect(p).toHaveLength(12);
    expect(p.map((x) => x.betragCent).reduce((s, x) => s + x, 0)).toBe(1000);
    expect(new Set(p.map((x) => x.betragCent))).toEqual(new Set([83, 84]));
    expect(def(p[2]).periode).toBe('2027-M03');
    expect(def(p[2]).datum).toBe('2027-03-01');
  });

  it('quarterly 100 € in one quarter: one position of 25 €', () => {
    const { b } = klein([{ euro: 100, zahlweise: 'v' }]);
    const v = laufVorschau(b, { jahr: 2027, zeitraum: 'quartal3', stichtag });
    expect(def(v.zeilen[0]).positionen).toHaveLength(1);
    expect(def(v.zeilen[0]).positionen[0]).toMatchObject({
      betragCent: 2500,
      periode: '2027-Q3',
      datum: '2027-07-01',
    });
    expect(v.summeCent).toBe(2500);
  });
});

describe('Beitragslauf: Zeiträume und Zahlweisen', () => {
  it('yearly falls only into January, half-yearly into both halves, q is read as v', () => {
    const { b } = klein([
      { euro: 30, zahlweise: 'j' },
      { euro: 30, zahlweise: 'h' },
      { euro: 40, zahlweise: 'q' },
    ]);
    const h2 = laufVorschau(b, { jahr: 2027, zeitraum: 'halbjahr2', stichtag });
    expect(h2.zeilen.map((z) => z.positionen.length)).toEqual([1, 2]); // yearly has none, half-yearly 1, quarterly 2
    const jan = laufVorschau(b, { jahr: 2027, zeitraum: 'monat:1', stichtag });
    expect(jan.zeilen.map((z) => z.positionen.length)).toEqual([1, 1, 1]);
    expect(def(def(jan.zeilen[2]).positionen[0]).zahlweise).toBe('v');
  });

  it('unknown or missing modes are „nicht zuordenbar“, not guessed; „-“ with 0 € is silent', () => {
    const { b } = klein([
      { euro: 30, zahlweise: 'x' },
      { euro: 30, zahlweise: 's' },
      { euro: 0, zahlweise: '-' },
      { euro: 30, zahlweise: '-' },
    ]);
    const v = laufVorschau(b, { jahr: 2027, zeitraum: 'jahr', stichtag });
    expect(v.zeilen).toHaveLength(0);
    expect(v.nichtZuordenbar.map((n) => n.grund).sort()).toEqual([
      'Zahlweise „-“ (keine) trotz Beitrag',
      'Zahlweise „s“ nicht zuordenbar',
      'Zahlweise „x“ nicht zuordenbar',
    ]);
  });

  it('rejects a bad period, year or day', () => {
    const { b } = klein([{ euro: 30, zahlweise: 'j' }]);
    expect(() => laufVorschau(b, { jahr: 2027, zeitraum: 'monat:13' as never, stichtag })).toThrow(
      BestandFehler,
    );
    expect(() => laufVorschau(b, { jahr: 27, zeitraum: 'jahr', stichtag })).toThrow(BestandFehler);
    expect(() => laufVorschau(b, { jahr: 2027, zeitraum: 'jahr', stichtag: '2027-02-30' })).toThrow(
      BestandFehler,
    );
    expect(monateVon('monat:0')).toBeUndefined();
  });

  it('a membership that has left on the cut-off day counts nothing', () => {
    const { b } = klein([{ euro: 30, zahlweise: 'j' }], (x) =>
      aendern(x, 'austr', 'mitgliedschaft:0', 'austritt', [e('2026-12-31')], wer),
    );
    expect(laufVorschau(b, { jahr: 2027, zeitraum: 'jahr', stichtag }).zeilen).toHaveLength(0);
  });
});

describe('Beitragslauf: Familie', () => {
  it('a family fee counts once; a dependant with a 0 € assignment adds nothing', () => {
    const neu = zaehler();
    let b: Bestand = LEERER_BESTAND;
    b = objektAnlegen(b, 'mitgliedschaft:f', 'mitgliedschaft');
    b = aendern(b, 'c1', 'mitgliedschaft:f', 'eintritt', [e('2020-01-01')], wer);
    b = objektAnlegen(b, 'person:kind', 'person');
    const fam = beitragsartAnlegen(
      b,
      neu,
      {
        code: 'F1',
        bezeichnung: 'Familie',
        familie: true,
        betrag: 48,
        ab: '2020-01-01',
      },
      wer,
    );
    const kind = beitragsartAnlegen(
      fam.bestand,
      neu,
      {
        code: 'F0',
        bezeichnung: 'Kind',
        familie: false,
        betrag: 0,
        ab: '2020-01-01',
      },
      wer,
    );
    const z1 = beitragszuordnungAnlegen(
      kind.bestand,
      neu,
      {
        mitgliedschaftId: 'mitgliedschaft:f',
        beitragsartId: fam.id,
        zahlweise: 'j',
        status: 'a',
        seit: '2020-01-01',
      },
      wer,
    );
    const z2 = beitragszuordnungAnlegen(
      z1.bestand,
      neu,
      {
        mitgliedschaftId: 'mitgliedschaft:f',
        beitragsartId: kind.id,
        personId: 'person:kind',
        zahlweise: 'j',
        status: 'a',
        seit: '2020-01-01',
      },
      wer,
    );
    // old value „h“ (from the SPG import) written straight in
    const alt = [z1.id, z2.id].reduce(
      (x, id) => aendern(x, `alt-${id}`, id, 'zahlweise', [e('h')], wer),
      z2.bestand,
    );
    const v = laufVorschau(alt, { jahr: 2027, zeitraum: 'jahr', stichtag });
    expect(v.zeilen).toHaveLength(1);
    expect(def(v.zeilen[0]).positionen.map((p) => p.betragCent)).toEqual([2400, 2400]);
    expect(v.summeCent).toBe(4800);
  });
});

describe('Beitragslauf: Buchen, Doppelbuchung, Rückgängig', () => {
  const { b: start } = klein([
    { euro: 100, zahlweise: 'v' },
    { euro: 10, zahlweise: 'm' },
  ]);
  const einst = { jahr: 2027, zeitraum: 'quartal1' as const, stichtag };

  it('books each position as a debit with its marker', () => {
    const v = laufVorschau(start, einst);
    const r = laufBuchen(start, zaehler(), v, wer);
    expect(r.gebucht).toBe(4); // 1 quarterly + 3 monthly
    const buchungen = [...r.bestand.objekte.values()].filter((o) => o.art === 'kontobuchung');
    expect(buchungen).toHaveLength(4);
    const q = def(buchungen.find((o) => o.bezug.periode === '2027-Q1'));
    expect(q.bezug).toMatchObject({ mitgliedschaftId: 'mitgliedschaft:0', laufId: r.laufId });
    expect(wertAm(q.felder.art, '2027-02-01')).toBe('soll');
    expect(wertAm(q.felder.betragCent, '2027-02-01')).toBe(2500);
    expect(wertAm(q.felder.datum, '2027-02-01')).toBe('2027-01-01');
    expect(wertAm(q.felder.text, '2027-02-01')).toBe(
      'Beitrag 2027 E0 (vierteljährlich, 1. Quartal)',
    );
    expect(laufVorschau(r.bestand, einst).anzahlNeu).toBe(0);
  });

  it('booking the same preview twice books nothing twice', () => {
    const v = laufVorschau(start, einst);
    const neu = zaehler();
    const r1 = laufBuchen(start, neu, v, wer);
    expect(() => laufBuchen(r1.bestand, neu, v, wer)).toThrow(/Schon gebucht/);
    const n = [...r1.bestand.objekte.values()].filter((o) => o.art === 'kontobuchung').length;
    expect(n).toBe(4);
  });

  it('a later run books only the instalments not booked yet', () => {
    const neu = zaehler();
    const r1 = laufBuchen(start, neu, laufVorschau(start, einst), wer);
    const jahr = laufVorschau(r1.bestand, { jahr: 2027, zeitraum: 'jahr', stichtag });
    expect(jahr.anzahlSchonGebucht).toBe(4);
    expect(jahr.anzahlNeu).toBe(3 + 9);
    const r2 = laufBuchen(r1.bestand, neu, jahr, wer);
    expect(r2.gebucht).toBe(12);
    expect(r2.schonGebucht).toBe(4);
  });

  it('reverse: counter bookings, the balance is back, rebooking is possible', () => {
    const neu = zaehler();
    const r = laufBuchen(start, neu, laufVorschau(start, einst), wer);
    const zurueck = laufRueckgaengig(r.bestand, neu, r.laufId, wer);
    const buchungen = [...zurueck.objekte.values()].filter((o) => o.art === 'kontobuchung');
    expect(buchungen).toHaveLength(8); // nothing deleted
    expect(
      buchungen.filter((o) => wertAm(o.felder.art, '2027-02-01') === 'stornoSoll'),
    ).toHaveLength(4);
    const l = laeufe(zurueck);
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({
      rueckgaengig: true,
      offenCent: 0,
      anzahl: 4,
      summeCent: 2500 + 3 * 84,
    });
    expect(() => laufRueckgaengig(zurueck, neu, r.laufId, wer)).toThrow(/schon rückgängig/);
    expect(() => laufRueckgaengig(zurueck, neu, 'lauf-x', wer)).toThrow(/unbekannt/);
    const nochmal = laufVorschau(zurueck, einst);
    expect(nochmal.anzahlNeu).toBe(4);
    expect(laufBuchen(zurueck, neu, nochmal, wer).gebucht).toBe(4);
  });

  it('the member balance is neutral after the reversal (detail view)', () => {
    const neu = zaehler();
    let b = objektAnlegen(start, 'person:p0', 'person');
    b = objektAnlegen(b, 'teilnahme:t0', 'teilnahme', {
      mitgliedschaftId: 'mitgliedschaft:0',
      personId: 'person:p0',
    });
    const r = laufBuchen(b, neu, laufVorschau(b, einst), wer);
    const saldo = (x: Bestand) =>
      def(def(mitgliedDetail(x, 'person:p0', '2027-12-31')).mitgliedschaften[0]).saldoCent;
    expect(saldo(r.bestand)).toBe(2500);
    expect(saldo(laufRueckgaengig(r.bestand, neu, r.laufId, wer))).toBe(0);
  });
});

describe('Beitragslauf: Beispielsicherung', () => {
  const { bestand } = beispielAbbildung();
  const tag = '2026-11-19';

  it('the sum of the preview for a year equals the yearly sum of the active assignments', () => {
    const v = laufVorschau(bestand, { jahr: 2027, zeitraum: 'jahr', stichtag: tag });
    const soll = beitragsarten(bestand, tag).gesamtJahressummeCent;
    const nichtZu = v.nichtZuordenbar.length;
    expect(v.summeCent + v.schonGebuchtCent).toBe(soll);
    expect(nichtZu).toBe(0);
    expect(v.summeCent).toBeGreaterThan(0);
  });

  it('books and reverses on the example club without a trace on the balances', () => {
    const neu = zaehler();
    const v = laufVorschau(bestand, { jahr: 2027, zeitraum: 'jahr', stichtag: tag });
    const r = laufBuchen(bestand, neu, v, wer);
    expect(r.gebucht).toBe(v.anzahlNeu);
    const z = laufRueckgaengig(r.bestand, neu, r.laufId, wer);
    expect(laufVorschau(z, { jahr: 2027, zeitraum: 'jahr', stichtag: tag }).summeCent).toBe(
      v.summeCent,
    );
  });
});

describe('Beitragslauf: kein zweites Buchen bei Umbau der Zuordnung (Prüfung)', () => {
  const jahr = { jahr: 2027, zeitraum: 'jahr' as const, stichtag };
  const gesamt = (b: Bestand) =>
    [...b.objekte.values()]
      .filter((o) => o.art === 'kontobuchung')
      .reduce((s, o) => s + Number(wertAm(o.felder.betragCent, '2027-12-31') ?? 0), 0);

  it('ending and re-creating an assignment books the year only once', () => {
    const { b, neu } = klein([{ euro: 120, zahlweise: 'j' }]);
    const r1 = laufBuchen(b, neu, laufVorschau(b, jahr), wer);
    const alt = def([...r1.bestand.objekte.values()].find((o) => o.art === 'beitragszuordnung'));
    const art = def(alt.bezug.beitragsartId);
    let b2 = beitragszuordnungBeenden(r1.bestand, neu, alt.id, '2027-01-31', wer);
    b2 = beitragszuordnungAnlegen(
      b2,
      neu,
      {
        mitgliedschaftId: 'mitgliedschaft:0',
        beitragsartId: art,
        zahlweise: 'j',
        status: 'a',
        seit: '2027-02-01',
      },
      wer,
    ).bestand;
    const v = laufVorschau(b2, { ...jahr, stichtag: '2027-02-01' });
    expect(v.anzahlNeu).toBe(0);
    expect(v.anzahlSchonGebucht).toBeGreaterThan(0);
    expect(gesamt(b2)).toBe(12000);
  });

  it('a monthly run already booked is not booked again as yearly', () => {
    const { b, neu } = klein([{ euro: 120, zahlweise: 'm' }]);
    const r1 = laufBuchen(b, neu, laufVorschau(b, jahr), wer);
    const zu = def([...r1.bestand.objekte.values()].find((o) => o.art === 'beitragszuordnung'));
    const b2 = aendern(
      r1.bestand,
      'zw-wechsel',
      zu.id,
      'zahlweise',
      [...(zu.felder.zahlweise ?? []), { ...e('j'), gueltigAb: '2027-03-01' }],
      wer,
    );
    const v = laufVorschau(b2, { ...jahr, stichtag: '2027-03-01' });
    expect(v.anzahlNeu).toBe(0);
  });

  it('GLD-16: January to March booked monthly, then yearly: the months without an instalment are reported', () => {
    const { b, neu } = klein([{ euro: 120, zahlweise: 'm' }]);
    const q1 = { jahr: 2027, zeitraum: 'quartal1' as const, stichtag };
    const r1 = laufBuchen(b, neu, laufVorschau(b, q1), wer);
    const zu = def([...r1.bestand.objekte.values()].find((o) => o.art === 'beitragszuordnung'));
    const b2 = aendern(
      r1.bestand,
      'zw-jahr',
      zu.id,
      'zahlweise',
      [...(zu.felder.zahlweise ?? []), { ...e('j'), gueltigAb: '2027-04-01' }],
      wer,
    );
    // GLD-6: every instalment on its due day — January to March were monthly (booked), from April the
    // mode is yearly, whose only instalment is due in January: April to December have none (decision 12:
    // reported, never charged pro rata)
    const v = laufVorschau(b2, { ...jahr, stichtag: '2027-04-01' });
    expect(v.anzahlNeu).toBe(0);
    expect(v.anzahlSchonGebucht).toBe(3);
    expect(v.nichtZuordenbar.map((x) => x.grund)).toEqual([
      expect.stringMatching(
        /^Beitragsart \S* ?2027: 9 Monate ohne Rate \(April, Mai, .*Dezember\), nicht anteilig berechnet/,
      ),
    ]);
  });
});

describe('Beitragslauf: Warnung bei Sollbuchungen aus anderer Quelle (SPG-Import)', () => {
  it('counts memberships that already carry a debit dated in the year', () => {
    const neu = zaehler();
    const { b } = klein([{ euro: 120, zahlweise: 'j' }]);
    let r = objektAnlegen(b, 'kontobuchung:spg-1', 'kontobuchung', {
      mitgliedschaftId: 'mitgliedschaft:0',
    });
    for (const [feld, wert] of [
      ['art', 'soll'],
      ['datum', '2027-01-01'],
      ['betragCent', 12000],
    ] as const)
      r = aendern(r, `c${neu()}`, 'kontobuchung:spg-1', feld, [e(wert)], wer);
    const einst = { jahr: 2027, zeitraum: 'jahr' as const, stichtag };
    expect(laufVorschau(r, einst).mitFremdenSollbuchungen).toBe(1);
    expect(laufVorschau(r, { ...einst, jahr: 2028 }).mitFremdenSollbuchungen).toBe(0);
    expect(laufVorschau(b, einst).mitFremdenSollbuchungen).toBe(0);
  });
});

describe('Beitragslauf: beendete Beitragsart', () => {
  it('charges nothing after the last day, says why once, and counts it no more', () => {
    const neu = zaehler();
    const { b } = klein([{ euro: 30, zahlweise: 'm' }]);
    const art = def([...b.objekte.values()].find((o) => o.art === 'beitragsart')).id;
    const beendet = beitragsartBeenden(b, neu, art, '2026-12-31', wer);
    const einst = { jahr: 2027, zeitraum: 'jahr' as const, stichtag };
    const v = laufVorschau(beendet, einst);
    expect(v.anzahlNeu).toBe(0);
    expect(v.nichtZuordenbar.map((x) => x.grund)).toEqual([
      'Beitragsart E0 ist am Fälligkeitstag beendet: nicht berechnet, bitte Zuordnung prüfen',
    ]);
    // the months up to the last day are charged as before
    expect(laufVorschau(beendet, { ...einst, jahr: 2026 }).anzahlNeu).toBe(12);
    expect(beitragsarten(beendet, '2026-12-31').gesamtAnzahl).toBe(1);
    expect(beitragsarten(beendet, '2027-01-01')).toMatchObject({
      gesamtAnzahl: 0,
      gesamtJahressummeCent: 0,
    });
  });
});
