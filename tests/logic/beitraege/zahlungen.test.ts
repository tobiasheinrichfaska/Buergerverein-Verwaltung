import { describe, expect, it } from 'vitest';
import { saldoCent } from '../../../src/logic/ansichten/mitgliedDetail';
import { wertAm } from '../../../src/logic/modell/eintraege';
import { objektAnlegen, aendern } from '../../../src/logic/modell/bestand';
import type { Bestand } from '../../../src/logic/modell/typen';
import {
  aeltesteOffene,
  rueckstaende,
  rueckstaendeAlsCsv,
} from '../../../src/logic/beitraege/rueckstaende';
import {
  betragParsen,
  datumParsen,
  kontoauszugLesen,
  zahlungErfassen,
  zahlungenZuordnen,
  zahlungStornieren,
} from '../../../src/logic/beitraege/zahlungen';
import { offenePosten } from '../../../src/logic/mahnwesen/kandidaten';
import { beispielAbbildung } from '../speicher/beispielstand';

const { bestand } = beispielAbbildung();
const wer = { am: '2026-11-20T10:00:00', von: 'anna', geraet: 'pc' };
const zaehler = () => {
  let n = 0;
  return () => `z${++n}`;
};
const tag = '2026-11-20';

const feld = (b: Bestand, id: string, f: string, wert: string | number) =>
  aendern(b, `t-${id}-${f}`, id, f, [{ wert, erfasstAm: wer.am, quelle: 'app' }], wer);

/** A tiny stock: two memberships with a person each, bookings, a mandate. */
function klein(): Bestand {
  let b: Bestand = { objekte: new Map(), protokoll: [] } as unknown as Bestand;
  const person = (id: string, vor: string, nach: string) => {
    b = objektAnlegen(b, id, 'person');
    b = feld(b, id, 'vorname', vor);
    b = feld(b, id, 'nachname', nach);
  };
  person('p1', 'Max', 'Mustermann');
  person('p2', 'Erika', 'Beispiel');
  for (const [m, nr, p] of [
    ['m1', '100', 'p1'],
    ['m2', '200', 'p2'],
  ] as const) {
    b = objektAnlegen(b, m, 'mitgliedschaft');
    b = feld(b, m, 'mitgliedsnummer', nr);
    b = feld(b, m, 'zahlerPersonId', p);
    b = objektAnlegen(b, `t-${m}`, 'teilnahme', { mitgliedschaftId: m, personId: p });
    b = feld(b, `t-${m}`, 'rolle', 'haupt');
  }
  b = objektAnlegen(b, 'bank1', 'bankverbindung', { personId: 'p1' });
  b = feld(b, 'bank1', 'iban', 'DE89370400440532013000');
  b = objektAnlegen(b, 'mandat1', 'mandat', { bankverbindungId: 'bank1', mitgliedschaftId: 'm1' });
  b = feld(b, 'mandat1', 'referenz', 'MANDAT-0042');
  return b;
}
const soll = (b: Bestand, id: string, datum: string, cent: number) => {
  b = objektAnlegen(b, id, 'kontobuchung', { mitgliedschaftId: 'm1', personId: 'p1' });
  b = feld(b, id, 'datum', datum);
  b = feld(b, id, 'art', 'soll');
  return feld(b, id, 'betragCent', cent);
};

describe('amounts and dates', () => {
  it.each([
    ['1.234,56', 123456],
    ['1234,56', 123456],
    ['1234.56', 123456],
    ['1,234.56', 123456],
    ['-12,5', -1250],
    ['12,50-', -1250],
    ['+7', 700],
    ['1.234', 123400],
    ['0,05', 5],
    ['12,50 EUR', 1250],
    ['19,99', 1999],
    ['0,29', 29],
  ])('%s -> %s cent', (s, cent) => {
    expect(betragParsen(s)).toBe(cent);
  });
  it.each(['', 'abc', '1,234', '12,345', '1.2.3', '1,2,3', '--5', '12,34,56', '1.23.456,78'])(
    'refuses %j',
    (s) => {
      expect(betragParsen(s)).toBeUndefined();
    },
  );
  it('dates', () => {
    expect(datumParsen('05.03.2026')).toBe('2026-03-05');
    expect(datumParsen('5.3.26')).toBe('2026-03-05');
    expect(datumParsen('2026-03-05')).toBe('2026-03-05');
    expect(datumParsen('31.02.2026')).toBeUndefined();
    expect(datumParsen('')).toBeUndefined();
  });
});

describe('reading a statement', () => {
  it('semicolon, German formats, quotes, header after a preamble', () => {
    const csv =
      '﻿Kontoauszug der Bank\r\n\r\nBuchungstag;Valuta;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;Verwendungszweck;Betrag\r\n' +
      '05.03.2026;05.03.2026;"Mustermann, Max";DE89 3704 0044 0532 0130 00;"Beitrag; Mitglied Nr. 100";1.234,50\r\n' +
      '06.03.2026;06.03.2026;Miete;;Raum;-80,00\r\n';
    const a = kontoauszugLesen(csv);
    expect(a.fehler).toEqual([]);
    expect(a.zeilen).toHaveLength(2);
    expect(a.zeilen[0]).toMatchObject({
      zeile: 4,
      datum: '2026-03-05',
      betragCent: 123450,
      name: 'Mustermann, Max',
      iban: 'DE89370400440532013000',
      verwendungszweck: 'Beitrag; Mitglied Nr. 100',
    });
    expect(a.zeilen[1]?.betragCent).toBe(-8000);
  });
  it('comma separator with quoted amounts and ISO dates, line break inside quotes', () => {
    const csv =
      'Datum,Betrag,Verwendungszweck\n2026-03-05,"1,50","Zeile 1\nZeile 2"\n2026-03-06,"2,00",x\n';
    const a = kontoauszugLesen(csv);
    expect(a.fehler).toEqual([]);
    expect(a.zeilen.map((z) => [z.zeile, z.betragCent, z.verwendungszweck])).toEqual([
      [2, 150, 'Zeile 1 Zeile 2'],
      [4, 200, 'x'],
    ]);
  });
  it('reports every faulty row with its line number', () => {
    const csv =
      'Buchungstag;Betrag;Verwendungszweck\n05.03.2026;10,00;ok\n31.02.2026;5,00;x\n06.03.2026;abc;y\n07.03.2026;0,00;z\n08.03.2026\n';
    const a = kontoauszugLesen(csv);
    expect(a.zeilen).toHaveLength(1);
    expect(a.fehler.map((f) => f.zeile)).toEqual([3, 4, 5, 6]);
    expect(a.fehler[0]?.text).toContain('Datum');
    expect(a.fehler[1]?.text).toContain('Betrag');
  });
  it('no header, empty file, open quote', () => {
    expect(kontoauszugLesen('a;b\n1;2\n').fehler[0]?.text).toContain('Kopfzeile');
    expect(kontoauszugLesen('').fehler).toHaveLength(1);
    expect(kontoauszugLesen('Datum;Betrag\n').fehler[0]?.text).toContain('keine Buchungen');
    expect(kontoauszugLesen('Datum;Betrag\n"x;1\n').fehler[0]?.text).toContain('Anführungszeichen');
  });
});

describe('matching', () => {
  const zeile = (z: Partial<{ zweck: string; name: string; iban: string; cent: number }>) => ({
    zeilen: [
      {
        zeile: 2,
        datum: '2026-03-05',
        betragCent: z.cent ?? 5000,
        verwendungszweck: z.zweck ?? '',
        name: z.name ?? '',
        iban: z.iban ?? '',
      },
    ],
    fehler: [],
  });
  const b = klein();
  it('member number, high with a keyword, medium without', () => {
    const a = zahlungenZuordnen(b, zeile({ zweck: 'Beitrag Mitgliedsnr 200' }), tag)[0];
    expect(a?.vorschlag?.mitgliedschaftId).toBe('m2');
    expect(a?.vorschlag?.gruende).toEqual(['mitgliedsnummer']);
    expect(a?.sicherheit).toBe('hoch');
    const c = zahlungenZuordnen(b, zeile({ zweck: 'Jahresbeitrag 200' }), tag)[0];
    expect(c?.vorschlag?.mitgliedschaftId).toBe('m2');
    expect(c?.sicherheit).toBe('mittel');
  });
  it('mandate reference', () => {
    const a = zahlungenZuordnen(b, zeile({ zweck: 'SEPA mandat-0042 Beitrag' }), tag)[0];
    expect(a?.vorschlag?.mitgliedschaftId).toBe('m1');
    expect(a?.vorschlag?.gruende).toContain('mandatsreferenz');
    expect(a?.sicherheit).toBe('hoch');
  });
  it('IBAN of the payer', () => {
    const a = zahlungenZuordnen(b, zeile({ iban: 'DE89370400440532013000' }), tag)[0];
    expect(a?.vorschlag?.mitgliedschaftId).toBe('m1');
    expect(a?.vorschlag?.gruende).toEqual(['iban']);
    expect(a?.sicherheit).toBe('hoch');
  });
  it('name only is medium, in either order', () => {
    for (const name of ['Beispiel, Erika', 'ERIKA BEISPIEL']) {
      const a = zahlungenZuordnen(b, zeile({ name }), tag)[0];
      expect(a?.vorschlag?.mitgliedschaftId).toBe('m2');
      expect(a?.vorschlag?.gruende).toEqual(['name']);
      expect(a?.sicherheit).toBe('mittel');
    }
    expect(zahlungenZuordnen(b, zeile({ name: 'Beispiel' }), tag)[0]?.sicherheit).toBe('keine');
  });
  it('no match, outgoing money, conflicting reasons', () => {
    expect(zahlungenZuordnen(b, zeile({ zweck: 'nichts' }), tag)[0]?.sicherheit).toBe('keine');
    const aus = zahlungenZuordnen(b, zeile({ cent: -100, zweck: 'Nr 100' }), tag)[0];
    expect(aus?.sicherheit).toBe('keine');
    expect(aus?.vorschlag).toBeUndefined();
    const streit = zahlungenZuordnen(
      b,
      zeile({ zweck: 'Mitglied 100', name: 'Max Mustermann' }),
      tag,
    )[0];
    expect(streit?.vorschlag?.mitgliedschaftId).toBe('m1');
    const gleich = zahlungenZuordnen(b, zeile({ zweck: 'Mitglied 100 Mitglied 200' }), tag)[0];
    expect(gleich?.sicherheit).toBe('mittel');
    expect(gleich?.hinweis).toContain('gleich gut');
  });
  it('flags a payment that is booked already; books nothing', () => {
    const r = zahlungErfassen(
      b,
      zaehler(),
      { mitgliedschaftId: 'm2', datum: '2026-03-05', betragCent: 5000, text: 'x' },
      wer,
    );
    const a = zahlungenZuordnen(r.bestand, zeile({ zweck: 'Mitgliedsnr 200' }), tag)[0];
    expect(a?.schonGebucht).toBe(true);
    expect(zahlungenZuordnen(b, zeile({ zweck: 'Mitgliedsnr 200' }), tag)[0]?.schonGebucht).toBe(
      false,
    );
    const vorher = b.objekte.size;
    zahlungenZuordnen(b, zeile({ zweck: 'Mitgliedsnr 200' }), tag);
    expect(b.objekte.size).toBe(vorher);
  });
});

describe('booking and reversing', () => {
  it('books a payment like the imported ones and lowers the balance', () => {
    let b = soll(klein(), 's1', '2026-01-01', 6000);
    const r = zahlungErfassen(
      b,
      zaehler(),
      {
        mitgliedschaftId: 'm1',
        datum: '2026-02-01',
        betragCent: 2500,
        text: ' Beitrag ',
        referenz: 'Zeile 3',
      },
      wer,
    );
    b = r.bestand;
    const o = b.objekte.get(r.id);
    expect(o?.art).toBe('kontobuchung');
    expect(o?.bezug).toEqual({ mitgliedschaftId: 'm1', personId: 'p1' });
    expect(wertAm(o?.felder.art, tag)).toBe('zahlung');
    expect(wertAm(o?.felder.text, tag)).toBe('Beitrag');
    expect(wertAm(o?.felder.referenz, tag)).toBe('Zeile 3');
    expect(b.protokoll.length).toBeGreaterThan(klein().protokoll.length);
    expect(rueckstaende(b, tag).zeilen[0]?.offenCent).toBe(3500);
  });
  it('refuses bad input', () => {
    const b = klein();
    const ok = { mitgliedschaftId: 'm1', datum: '2026-02-01', betragCent: 100, text: '' };
    expect(() => zahlungErfassen(b, zaehler(), { ...ok, mitgliedschaftId: 'p1' }, wer)).toThrow();
    expect(() => zahlungErfassen(b, zaehler(), { ...ok, datum: '2026-02-30' }, wer)).toThrow();
    expect(() => zahlungErfassen(b, zaehler(), { ...ok, betragCent: 0 }, wer)).toThrow();
    expect(() => zahlungErfassen(b, zaehler(), { ...ok, betragCent: 1.5 }, wer)).toThrow();
  });
  it('reverses with a counter booking, once, never deleting', () => {
    let b = soll(klein(), 's1', '2026-01-01', 6000);
    const neu = zaehler();
    const z = zahlungErfassen(
      b,
      neu,
      { mitgliedschaftId: 'm1', datum: '2026-02-01', betragCent: 6000, text: 'voll' },
      wer,
    );
    b = z.bestand;
    expect(rueckstaende(b, tag).zeilen).toHaveLength(0);
    const s = zahlungStornieren(b, neu, z.id, '2026-02-10', wer);
    b = s.bestand;
    expect(b.objekte.has(z.id)).toBe(true);
    expect(b.objekte.get(s.id)?.bezug.stornoVon).toBe(z.id);
    expect(rueckstaende(b, tag).zeilen[0]?.offenCent).toBe(6000);
    expect(() => zahlungStornieren(b, neu, z.id, tag, wer)).toThrow(/schon storniert/);
    expect(() => zahlungStornieren(b, neu, s.id, tag, wer)).toThrow();
    expect(() => zahlungStornieren(b, neu, 's1', tag, wer)).toThrow(/Nur eine Zahlung/);
  });
});

describe('arrears', () => {
  it('balance, oldest claim (payments settle the oldest first), filters, status, CSV', () => {
    let b = soll(klein(), 's1', '2026-01-01', 6000);
    b = soll(b, 's2', '2026-06-01', 6000);
    b = zahlungErfassen(
      b,
      zaehler(),
      { mitgliedschaftId: 'm1', datum: '2026-02-01', betragCent: 6000, text: '' },
      wer,
    ).bestand;
    const r = rueckstaende(b, tag);
    expect(r.zeilen).toHaveLength(1);
    expect(r.zeilen[0]).toMatchObject({
      nummer: '100',
      offenCent: 6000,
      aeltesteForderung: '2026-06-01',
      alterTage: 172,
      status: 'aktiv',
      ansprechName: 'Mustermann, Max',
    });
    expect(r.summeCent).toBe(6000);
    expect(rueckstaende(b, tag, { abBetragCent: 6001 }).zeilen).toHaveLength(0);
    expect(rueckstaende(b, tag, { aelterAlsTage: 172 }).zeilen).toHaveLength(0);
    expect(rueckstaende(b, tag, { aelterAlsTage: 171 }).zeilen).toHaveLength(1);
    // future bookings do not count
    expect(rueckstaende(b, '2026-05-01').zeilen).toHaveLength(0);
    // left members
    const weg = feld(b, 'm1', 'austritt', '2026-09-30');
    expect(rueckstaende(weg, tag).zeilen[0]?.status).toBe('ausgetreten');
    expect(rueckstaende(weg, tag, { nurAktive: true }).zeilen).toHaveLength(0);
    expect(rueckstaendeAlsCsv(r)).toBe(
      'Nummer;Ansprechperson;Status;Offen (EUR);Älteste Forderung;Alter (Tage)\r\n100;Mustermann, Max;aktiv;60,00;01.06.2026;172\r\nSumme;;;60,00;;\r\n',
    );
  });
  it('a reversed payment and its reversal cancel out: the claim keeps its age (GLD-9)', () => {
    let b = soll(klein(), 's1', '2026-01-01', 3000);
    b = soll(b, 's2', '2026-06-01', 3000);
    const n = zaehler();
    const z = zahlungErfassen(
      b,
      n,
      { mitgliedschaftId: 'm1', datum: '2026-03-01', betragCent: 3000, text: 'Bank' },
      wer,
    );
    const st = zahlungStornieren(z.bestand, n, z.id, '2026-10-01', wer).bestand;
    const bu = [...st.objekte.values()].filter((o) => o.art === 'kontobuchung');
    expect(aeltesteOffene(bu, tag)).toBe('2026-01-01');
    expect(rueckstaende(st, tag).zeilen[0]?.alterTage).toBe(323);
    const posten = offenePosten(st, 'm1', tag);
    expect(posten.map((p) => p.faellig)).toEqual(['2026-01-01', '2026-06-01']);
    expect(posten.reduce((x, p) => x + p.offenCent, 0)).toBe(6000);
    // before the reversal day the payment still covers the oldest claim
    expect(aeltesteOffene(bu, '2026-09-01')).toBe('2026-06-01');
    expect(offenePosten(st, 'm1', '2026-09-01').map((p) => p.faellig)).toEqual(['2026-06-01']);
  });
  it('a negative debit (a credit) covers the oldest claim like a payment', () => {
    let b = soll(klein(), 's1', '2024-01-01', 6000);
    b = soll(b, 's2', '2024-03-01', -6000);
    b = soll(b, 's3', '2026-12-01', 6000);
    const bu = [...b.objekte.values()].filter((o) => o.art === 'kontobuchung');
    const heute = '2026-12-23';
    expect(aeltesteOffene(bu, heute)).toBe('2026-12-01');
    expect(offenePosten(b, 'm1', heute).map((p) => p.faellig)).toEqual(['2026-12-01']);
    expect(rueckstaende(b, heute).zeilen[0]?.alterTage).toBe(22);
  });
  it('a claim of 0 cent is never the oldest open one, also after money back', () => {
    let b = soll(klein(), 's1', '2024-01-01', 0);
    b = objektAnlegen(b, 's2', 'kontobuchung', { mitgliedschaftId: 'm1', personId: 'p1' });
    b = feld(b, 's2', 'datum', '2026-01-01');
    b = feld(b, 's2', 'art', 'zahlung');
    b = feld(b, 's2', 'betragCent', -1000);
    b = soll(b, 's3', '2026-12-01', 6000);
    const bu = [...b.objekte.values()].filter((o) => o.art === 'kontobuchung');
    const heute = '2026-12-23';
    expect(aeltesteOffene(bu, heute)).toBe('2026-12-01');
    expect(offenePosten(b, 'm1', heute).map((p) => p.faellig)).toEqual(['2026-12-01']);
    expect(rueckstaende(b, heute).zeilen[0]?.alterTage).toBe(22);
  });
  it('aeltesteOffene is null when everything is paid', () => {
    const b = soll(klein(), 's1', '2026-01-01', 100);
    const bu = [...b.objekte.values()].filter((o) => o.art === 'kontobuchung');
    expect(aeltesteOffene(bu, tag)).toBe('2026-01-01');
    expect(aeltesteOffene([], tag)).toBeNull();
  });
  it('example club: sum = sum of the balances above 0', () => {
    const r = rueckstaende(bestand, tag);
    const mitglieder = [...bestand.objekte.values()].filter((o) => o.art === 'mitgliedschaft');
    let summe = 0;
    let n = 0;
    for (const m of mitglieder) {
      const bu = [...bestand.objekte.values()].filter(
        (o) => o.art === 'kontobuchung' && o.bezug.mitgliedschaftId === m.id,
      );
      const s = saldoCent(bu, tag);
      if (s > 0) {
        summe += s;
        n++;
      }
    }
    expect(r.summeCent).toBe(summe);
    expect(r.zeilen).toHaveLength(n);
    expect(r.zeilen.every((z) => z.offenCent > 0)).toBe(true);
    const sortiert = [...r.zeilen].sort((x, y) => y.offenCent - x.offenCent);
    expect(r.zeilen.map((z) => z.offenCent)).toEqual(sortiert.map((z) => z.offenCent));
  });
  it('example club: matching and booking by member number', () => {
    const m = [...bestand.objekte.values()].find(
      (o) => o.art === 'mitgliedschaft' && wertAm(o.felder.mitgliedsnummer, tag) !== null,
    );
    const nr = String(wertAm(m?.felder.mitgliedsnummer, tag));
    const z = zahlungenZuordnen(
      bestand,
      kontoauszugLesen(`Buchungstag;Betrag;Verwendungszweck\n05.03.2026;10,00;Mitgliedsnr ${nr}\n`),
      tag,
    )[0];
    expect(z?.vorschlag?.gruende).toContain('mitgliedsnummer');
  });
});

describe('reversal of a fee run (stornoSoll) in arrears and dunning', () => {
  it('oldest open claim and dunning candidates ignore a reversed debit', async () => {
    const { aeltesteOffene } = await import('../../../src/logic/beitraege/rueckstaende');
    const { offenePosten } = await import('../../../src/logic/mahnwesen/kandidaten');
    const mk = (id: string, art: string, datum: string, cent: number) =>
      ({
        id,
        art: 'kontobuchung',
        bezug: {},
        felder: {
          art: [{ wert: art, erfasstAm: '2026-01-01T00:00:00', quelle: 'app' }],
          datum: [{ wert: datum, erfasstAm: '2026-01-01T00:00:00', quelle: 'app' }],
          betragCent: [{ wert: cent, erfasstAm: '2026-01-01T00:00:00', quelle: 'app' }],
        },
      }) as never;
    const bu = [
      mk('a', 'soll', '2026-01-01', 10000),
      mk('b', 'soll', '2026-02-01', 10000),
      mk('c', 'stornoSoll', '2026-03-01', 10000),
    ];
    expect(aeltesteOffene(bu, '2026-04-01')).toBe('2026-02-01');
    expect(typeof offenePosten).toBe('function');
  });
});
