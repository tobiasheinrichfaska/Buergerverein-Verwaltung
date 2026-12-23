import { describe, expect, it } from 'vitest';
import { anwendStandNeu, vorgangAnwenden } from '../../../src/logic/abgleich/anwenden';
import { gruendungsTeile } from '../../../src/logic/abgleich/gruendung';
import { gruendungBauen } from '../../../src/logic/abgleich/rechnen';
import { vorgangErzeugen } from '../../../src/logic/abgleich/vorgang';
import { dublettenFinden } from '../../../src/logic/ansichten/dubletten';
import { mitgliedDetail } from '../../../src/logic/ansichten/mitgliedDetail';
import { mitgliederliste } from '../../../src/logic/ansichten/mitgliederliste';
import { eintragErsetzen, neuerWertAb } from '../../../src/logic/modell/bearbeiten';
import { aendern, BestandFehler, objektAnlegen } from '../../../src/logic/modell/bestand';
import { wertAm } from '../../../src/logic/modell/eintraege';
import {
  abtrennen,
  angehoerigenAufnehmen,
  angehoerigenEntfernen,
  hauptmitgliedAustreten,
  hauptmitgliedWechseln,
  umhaengen,
} from '../../../src/logic/modell/familie';
import {
  anschriftAnlegen,
  austrittErfassen,
  austrittNachziehen,
  austrittZuruecknehmen,
  eintrittNachziehen,
  kontaktAnlegen,
  mitgliedAnlegen,
  naechsteMitgliedsnummer,
} from '../../../src/logic/modell/mitglied';
import { kanonisch } from '../../../src/logic/modell/kanonisch';
import { LEERER_BESTAND, type Bestand } from '../../../src/logic/modell/typen';
import { personenZusammenfuehren } from '../../../src/logic/modell/zusammenfuehren';
import { zlibPacker } from '../abgleich/vollstandHilfen';
import { beispielAbbildung } from '../speicher/beispielstand';

const { bestand } = beispielAbbildung();
const wer = { am: '2026-11-19T10:00:00', von: 'anna', geraet: 'pc' };
// one shared counter: ids must stay unique across the stocks a test builds on each other
let n = 0;
const zaehler = () => () => `t${++n}`;
const tag = '2026-11-19';

/** A stock with only memberships that have the given numbers. */
function mitNummern(...nummern: string[]): Bestand {
  let b: Bestand = LEERER_BESTAND;
  nummern.forEach((n, i) => {
    b = objektAnlegen(b, `mitgliedschaft:${i}`, 'mitgliedschaft');
    b = aendern(
      b,
      `c${i}`,
      `mitgliedschaft:${i}`,
      'mitgliedsnummer',
      [{ wert: n, erfasstAm: wer.am, quelle: 'app' }],
      wer,
    );
  });
  return b;
}

describe('next membership number', () => {
  it('is 1 in an empty stock', () => {
    expect(naechsteMitgliedsnummer(LEERER_BESTAND)).toBe('1');
  });
  it('is highest numeric + 1 and ignores other numbers', () => {
    expect(naechsteMitgliedsnummer(mitNummern('5', '12', 'A7', '9'))).toBe('13');
  });
  it('keeps leading zeros of the existing format', () => {
    expect(naechsteMitgliedsnummer(mitNummern('0007', '0099'))).toBe('0100');
    expect(naechsteMitgliedsnummer(mitNummern('0999'))).toBe('1000');
  });
  it('counts a person’s SPG number, too', () => {
    const b = objektAnlegen(LEERER_BESTAND, 'person:50', 'person', { spgMitgliedId: '50' });
    expect(naechsteMitgliedsnummer(b)).toBe('51');
  });
  it('is above every number of the example club', () => {
    const n = Number(naechsteMitgliedsnummer(bestand));
    const nummern = mitgliederliste(bestand, tag).map((z) => Number(z.nummer));
    expect(n).toBeGreaterThan(Math.max(...nummern.filter((x) => !Number.isNaN(x))));
  });
});

describe('creating a member', () => {
  const daten = {
    anrede: 'Frau',
    vorname: 'Erika',
    nachname: 'Neumann',
    geburtsdatum: '1980-05-17',
    geschlecht: 'w',
    anschrift: { strasse: 'Lindenweg', hausnummer: '3', plz: '12345', ort: 'Beispielstadt' },
    kontakte: [{ art: 'email' as const, wert: 'erika@example.org' }],
    eintritt: '2026-12-01',
  };

  it('creates person, address, contact, membership, participation and payer', () => {
    const r = mitgliedAnlegen(bestand, zaehler(), daten, wer);
    const b = r.bestand;
    expect(r.mitgliedsnummer).toBe(naechsteMitgliedsnummer(bestand));
    const m = b.objekte.get(r.mitgliedschaftId);
    expect(wertAm(m?.felder.mitgliedsnummer, '2027-01-01')).toBe(r.mitgliedsnummer);
    expect(wertAm(m?.felder.art, '2026-12-01')).toBe('einzel');
    expect(wertAm(m?.felder.eintritt, '2026-12-01')).toBe('2026-12-01');
    expect(wertAm(m?.felder.zahlerPersonId, '2026-12-01')).toBe(r.personId);
    expect(wertAm(b.objekte.get(r.teilnahmeId)?.felder.rolle, '2026-12-01')).toBe('haupt');
    expect(wertAm(b.objekte.get(r.teilnahmeId)?.felder.rolle, '2026-11-30')).toBeNull();
    const p = b.objekte.get(r.personId);
    expect(wertAm(p?.felder.art, tag)).toBe('natuerlich');
    expect(wertAm(p?.felder.nachname, tag)).toBe('Neumann');
    const d = mitgliedDetail(b, r.personId, '2026-12-02');
    expect(d?.anschriften).toHaveLength(1);
    expect(d?.anschriften[0]?.id).toMatch(/^anschrift:haupt:/);
    expect(d?.kontakte[0]?.felder.find((f) => f.feld === 'wert')?.wert).toBe('erika@example.org');
    expect(d?.mitgliedschaften[0]?.gilt).toBe(true);
    // the new member is in the list with the place of the new address, active from the entry day
    const z = mitgliederliste(b, '2026-12-02').find((x) => x.personId === r.personId);
    expect(z).toMatchObject({ nachname: 'Neumann', ort: 'Beispielstadt', aktiv: true });
    expect(z?.nummer).toBe(r.mitgliedsnummer);
    expect(mitgliederliste(b, '2026-11-30').find((x) => x.personId === r.personId)?.aktiv).toBe(
      false,
    );
    // everything is in the log with before (empty) and after
    expect(b.protokoll.length).toBeGreaterThan(bestand.protokoll.length + 10);
    expect(b.protokoll.at(-1)?.erfasstVon).toBe('anna');
  });

  it('the second member gets the following number', () => {
    const k = zaehler();
    const a = mitgliedAnlegen(bestand, k, daten, wer);
    const c = mitgliedAnlegen(a.bestand, k, { ...daten, nachname: 'Zweiter' }, wer);
    expect(Number(c.mitgliedsnummer)).toBe(Number(a.mitgliedsnummer) + 1);
  });

  it('an organisation needs only a name and an entry day', () => {
    const r = mitgliedAnlegen(
      LEERER_BESTAND,
      zaehler(),
      { art: 'organisation', nachname: 'Muster GmbH', eintritt: '2026-01-01' },
      wer,
    );
    expect(r.mitgliedsnummer).toBe('1');
    expect(wertAm(r.bestand.objekte.get(r.personId)?.felder.art, tag)).toBe('organisation');
    expect(mitgliedDetail(r.bestand, r.personId, tag)?.anschriften).toHaveLength(0);
  });

  it('uses a given number and refuses a taken one', () => {
    const k = zaehler();
    const r = mitgliedAnlegen(LEERER_BESTAND, k, { ...daten, mitgliedsnummer: '0042' }, wer);
    expect(r.mitgliedsnummer).toBe('0042');
    expect(() => mitgliedAnlegen(r.bestand, k, { ...daten, mitgliedsnummer: '0042' }, wer)).toThrow(
      /schon vergeben/,
    );
    const eine = mitgliederliste(bestand, tag)[0]?.nummer ?? '';
    expect(() => mitgliedAnlegen(bestand, k, { ...daten, mitgliedsnummer: eine }, wer)).toThrow(
      BestandFehler,
    );
  });

  it('refuses a missing name, a missing or false entry day, a false birthday', () => {
    const k = zaehler();
    expect(() => mitgliedAnlegen(bestand, k, { ...daten, nachname: '  ' }, wer)).toThrow(
      /Nachname/,
    );
    expect(() =>
      mitgliedAnlegen(bestand, k, { ...daten, art: 'organisation', nachname: '' }, wer),
    ).toThrow(/Name fehlt/);
    expect(() => mitgliedAnlegen(bestand, k, { ...daten, eintritt: '' }, wer)).toThrow(/Eintritt/);
    expect(() => mitgliedAnlegen(bestand, k, { ...daten, eintritt: '2026-02-30' }, wer)).toThrow(
      /Eintritt/,
    );
    expect(() =>
      mitgliedAnlegen(bestand, k, { ...daten, geburtsdatum: '1980-13-01' }, wer),
    ).toThrow(/Geburtsdatum/);
  });

  it('leaves the stock untouched when it refuses', () => {
    const vorher = bestand.protokoll.length;
    expect(() =>
      mitgliedAnlegen(bestand, zaehler(), { ...daten, eintritt: 'gestern' }, wer),
    ).toThrow();
    expect(bestand.protokoll).toHaveLength(vorher);
  });
});

describe('address and contact of an existing person', () => {
  const r = mitgliedAnlegen(
    LEERER_BESTAND,
    zaehler(),
    { nachname: 'Test', eintritt: '2026-01-01' },
    wer,
  );
  it('adds an address and a contact as new objects', () => {
    const k = zaehler();
    const a = anschriftAnlegen(r.bestand, k, r.personId, 'post', { ort: 'Ort', plz: ' ' }, wer);
    const c = kontaktAnlegen(a.bestand, k, r.personId, 'mobil', ' 0170 1 ', wer);
    const d = mitgliedDetail(c.bestand, r.personId, tag);
    expect(d?.anschriften[0]?.titel).toBe('Postanschrift');
    expect(d?.anschriften[0]?.felder.find((f) => f.feld === 'plz')?.eintraege).toEqual([]);
    expect(d?.kontakte[0]?.titel).toBe('Mobil');
    expect(d?.kontakte[0]?.felder.find((f) => f.feld === 'wert')?.wert).toBe('0170 1');
  });
  it('refuses empty ones, unknown kinds and non-persons', () => {
    expect(() =>
      anschriftAnlegen(r.bestand, zaehler(), r.personId, 'haupt', { ort: ' ' }, wer),
    ).toThrow(/leer/);
    expect(() => kontaktAnlegen(r.bestand, zaehler(), r.personId, 'email', '', wer)).toThrow(
      /leer/,
    );
    expect(() =>
      kontaktAnlegen(r.bestand, zaehler(), r.personId, 'brieftaube' as 'email', 'x', wer),
    ).toThrow(/Unbekannte/);
    expect(() =>
      kontaktAnlegen(r.bestand, zaehler(), r.mitgliedschaftId, 'email', 'x', wer),
    ).toThrow(/Keine Person/);
    expect(() => kontaktAnlegen(r.bestand, zaehler(), 'nix', 'email', 'x', wer)).toThrow(
      /unbekannt/,
    );
  });
});

describe('recording a leaving', () => {
  const k = zaehler();
  const einzel = mitgliedAnlegen(bestand, k, { nachname: 'Einzel', eintritt: '2026-01-01' }, wer);

  it('sets cancellation, reason and leaving as new entries with before/after', () => {
    const b = austrittErfassen(
      einzel.bestand,
      k,
      einzel.mitgliedschaftId,
      { kuendigungAm: '2026-10-01', austritt: '2026-12-31', grund: 'Umzug' },
      wer,
    );
    const m = b.objekte.get(einzel.mitgliedschaftId);
    expect(wertAm(m?.felder.austritt, tag)).toBe('2026-12-31');
    expect(wertAm(m?.felder.kuendigungAm, tag)).toBe('2026-10-01');
    expect(wertAm(m?.felder.kuendigungsgrund, tag)).toBe('Umzug');
    const aenderung = b.protokoll.filter((a) => a.feld === 'austritt').at(-1);
    expect(aenderung?.vorher).toEqual([]);
    expect(aenderung?.nachher).toHaveLength(1);
    const z = (t: string) =>
      mitgliederliste(b, t).find((x) => x.personId === einzel.personId)?.aktiv;
    expect(z('2026-12-31')).toBe(true);
    expect(z('2027-01-01')).toBe(false);
  });

  it('a changed leaving keeps the old entry, ended the day before', () => {
    const k2 = zaehler();
    const a = austrittErfassen(
      einzel.bestand,
      k2,
      einzel.mitgliedschaftId,
      { austritt: '2026-12-31' },
      wer,
    );
    const b = austrittErfassen(a, k2, einzel.mitgliedschaftId, { austritt: '2027-03-31' }, wer);
    const feld = b.objekte.get(einzel.mitgliedschaftId)?.felder.austritt ?? [];
    expect(feld).toHaveLength(2);
    expect(feld[0]?.wert).toBe('2026-12-31');
    expect(feld[0]?.gueltigBis).toBe('2026-11-18');
    expect(wertAm(feld, tag)).toBe('2027-03-31');
    expect(b.protokoll.at(-1)?.vorher).toHaveLength(1);
  });

  it('refuses false days, a leaving before the entry and non-memberships', () => {
    const id = einzel.mitgliedschaftId;
    expect(() => austrittErfassen(einzel.bestand, k, id, { austritt: 'x' }, wer)).toThrow(
      /Austritt/,
    );
    expect(() =>
      austrittErfassen(
        einzel.bestand,
        k,
        id,
        { austritt: '2026-12-01', kuendigungAm: '2026-02-30' },
        wer,
      ),
    ).toThrow(/Kündigung/);
    expect(() => austrittErfassen(einzel.bestand, k, id, { austritt: '2025-12-31' }, wer)).toThrow(
      /vor dem Eintritt/,
    );
    expect(() =>
      austrittErfassen(einzel.bestand, k, einzel.personId, { austritt: '2026-12-31' }, wer),
    ).toThrow(/Keine Mitgliedschaft/);
  });

  it('a family leaving ends every participation on the leaving day', () => {
    const liste = mitgliederliste(bestand, tag);
    const partner = liste.find((z) => z.rolle === 'partner' && z.aktiv);
    if (!partner) throw new Error('no active partner');
    const mid = partner.mitgliedschaftId;
    const b = austrittErfassen(bestand, zaehler(), mid, { austritt: '2027-06-30' }, wer);
    const zeilen = (t: string) => mitgliederliste(b, t).filter((z) => z.mitgliedschaftId === mid);
    const vorher = zeilen('2027-06-30').filter((z) => z.aktiv);
    expect(vorher.length).toBeGreaterThan(1);
    expect(zeilen('2027-07-01').filter((z) => z.aktiv)).toHaveLength(0);
    for (const t of [...b.objekte.values()].filter(
      (o) => o.art === 'teilnahme' && o.bezug.mitgliedschaftId === mid,
    )) {
      expect(wertAm(t.felder.rolle, '2027-06-30')).not.toBeNull();
      expect(wertAm(t.felder.rolle, '2027-07-01')).toBeNull();
    }
  });

  it('an earlier leaving of a dependant is left alone', () => {
    const liste = mitgliederliste(bestand, tag);
    const partner = liste.find((z) => z.rolle === 'partner' && z.aktiv);
    if (!partner) throw new Error('no active partner');
    const t = [...bestand.objekte.values()].find(
      (o) => o.art === 'teilnahme' && o.bezug.personId === partner.personId,
    );
    const rolle = t?.felder.rolle ?? [];
    const frueh = aendern(
      bestand,
      'frueh',
      t?.id ?? '',
      'rolle',
      rolle.map((e) => ({ ...e, gueltigBis: '2027-01-31' })),
      wer,
    );
    const b = austrittErfassen(
      frueh,
      zaehler(),
      partner.mitgliedschaftId,
      { austritt: '2027-06-30' },
      wer,
    );
    expect(wertAm(b.objekte.get(t?.id ?? '')?.felder.rolle, '2027-02-01')).toBeNull();
    expect(b.objekte.get(t?.id ?? '')?.felder.rolle?.[0]?.gueltigBis).toBe('2027-01-31');
  });
});

describe('changing a recorded family leaving to a later day', () => {
  const partner = mitgliederliste(bestand, tag).find((z) => z.rolle === 'partner' && z.aktiv);
  if (!partner) throw new Error('no active partner');
  const mid = partner.mitgliedschaftId;
  const aktive = (b: Bestand, t: string) =>
    mitgliederliste(b, t).filter((z) => z.mitgliedschaftId === mid && z.aktiv).length;
  const alle = aktive(bestand, tag);

  it('keeps everybody until the new day, and taking it back reopens them', () => {
    const k = zaehler();
    const a = austrittErfassen(bestand, k, mid, { austritt: '2026-12-31' }, wer);
    const b = austrittErfassen(a, k, mid, { austritt: '2027-12-31' }, wer);
    expect(alle).toBeGreaterThan(1);
    expect(aktive(b, '2027-03-01')).toBe(alle);
    expect(aktive(b, '2027-12-31')).toBe(alle);
    expect(aktive(b, '2028-01-01')).toBe(0);
    expect(aktive(austrittZuruecknehmen(b, k, mid, wer), '2028-03-01')).toBe(alle);
  });

  const teilnahme =
    [...bestand.objekte.values()].find(
      (o) => o.art === 'teilnahme' && o.bezug.personId === partner.personId,
    )?.id ?? '';
  const rolleAm = (b: Bestand, t: string) => wertAm(b.objekte.get(teilnahme)?.felder.rolle, t);

  it('leaves out who was removed on their own for the same day', () => {
    const k = zaehler();
    const entfernt = angehoerigenEntfernen(bestand, k, teilnahme, '2026-12-31', wer);
    // also when an earlier leaving was taken back before the removal
    const frueher = austrittZuruecknehmen(
      austrittErfassen(bestand, k, mid, { austritt: '2026-12-31' }, wer),
      k,
      mid,
      wer,
    );
    for (const start of [
      entfernt,
      angehoerigenEntfernen(frueher, k, teilnahme, '2026-12-31', wer),
    ]) {
      const a = austrittErfassen(start, k, mid, { austritt: '2026-12-31' }, wer);
      const b = austrittErfassen(a, k, mid, { austritt: '2027-12-31' }, wer);
      for (const x of [b, austrittZuruecknehmen(a, k, mid, wer)]) {
        expect(rolleAm(x, '2027-03-01')).toBeNull();
        expect(aktive(x, '2027-03-01')).toBe(alle - 1);
      }
    }
  });

  it('is refused after a head was named since the leaving was recorded', () => {
    const k = zaehler();
    const a = austrittErfassen(bestand, k, mid, { austritt: '2026-12-31' }, wer);
    const b = hauptmitgliedWechseln(a, k, mid, partner.personId, '2026-12-01', wer).bestand;
    abgelehnt(b, mid, /Seit dem Erfassen geändert: .*gilt ab 01\.12\.2026/);
  });

  it('keeps everybody when the leaving came with the data, without a log', () => {
    const k = zaehler();
    const a = austrittErfassen(bestand, k, mid, { austritt: '2026-12-31' }, wer);
    const ohneProtokoll = { ...a, protokoll: [] };
    const b = austrittErfassen(ohneProtokoll, k, mid, { austritt: '2027-12-31' }, wer);
    expect(aktive(b, '2027-03-01')).toBe(alle);
  });

  it('leaves out who ended earlier or split off on the day after', () => {
    const t = [...bestand.objekte.values()].find(
      (o) => o.art === 'teilnahme' && o.bezug.personId === partner.personId,
    );
    const k = zaehler();
    const frueh = aendern(
      bestand,
      'frueh2',
      t?.id ?? '',
      'rolle',
      (t?.felder.rolle ?? []).map((e) => ({ ...e, gueltigBis: '2026-11-30' })),
      wer,
    );
    const getrennt = abtrennen(bestand, k, t?.id ?? '', '2027-01-01', wer).bestand;
    for (const start of [frueh, getrennt]) {
      const a = austrittErfassen(start, k, mid, { austritt: '2026-12-31' }, wer);
      const b = austrittErfassen(a, k, mid, { austritt: '2027-12-31' }, wer);
      expect(wertAm(b.objekte.get(t?.id ?? '')?.felder.rolle, '2027-03-01')).toBeNull();
      expect(aktive(b, '2027-03-01')).toBe(alle - 1);
    }
  });
});

/** Taking back or changing the leaving through the box or the field „Austritt“ (`''`: taken back). */
const wege: [string, (b: Bestand, mid: string, tagNeu: string) => Bestand][] = [
  [
    'box',
    (b, mid, t) =>
      t === ''
        ? austrittZuruecknehmen(b, zaehler(), mid, wer)
        : austrittErfassen(b, zaehler(), mid, { austritt: t }, wer),
  ],
  [
    'field, corrected',
    (b, mid, t) => {
      const feld = b.objekte.get(mid)?.felder.austritt ?? [];
      const neu = eintragErsetzen(feld, feld.length - 1, { wert: t }, wer);
      const r = aendern(b, `kor-${++n}`, mid, 'austritt', neu, wer);
      return austrittNachziehen(b, r, zaehler(), mid, wer);
    },
  ],
  [
    'field, new value',
    (b, mid, t) => {
      const feld = b.objekte.get(mid)?.felder.austritt ?? [];
      const r = aendern(b, `neu-${++n}`, mid, 'austritt', neuerWertAb(feld, t, tag, wer), wer);
      return austrittNachziehen(b, r, zaehler(), mid, wer);
    },
  ],
];

/** The refusal of every way (taken back, earlier, later), with the stock as it was. */
function abgelehnt(b: Bestand, mid: string, ...grund: RegExp[]) {
  const vorher = { objekte: kanonisch([...b.objekte]), protokoll: kanonisch(b.protokoll) };
  for (const [weg, aufTag] of wege)
    for (const t of ['', '2026-08-15', '2028-06-30']) {
      let fehler: unknown;
      try {
        aufTag(b, mid, t);
      } catch (e) {
        fehler = e;
      }
      expect(fehler, `${weg} ${t}`).toBeInstanceOf(BestandFehler);
      for (const g of grund) expect(String(fehler), `${weg} ${t}`).toMatch(g);
    }
  expect({ objekte: kanonisch([...b.objekte]), protokoll: kanonisch(b.protokoll) }).toEqual(vorher);
}

describe('taking back or moving the leaving of a family', () => {
  const k = zaehler();
  // head A, partner B, child C since 2020
  const a = mitgliedAnlegen(LEERER_BESTAND, k, { nachname: 'A', eintritt: '2020-01-01' }, wer);
  const mid = a.mitgliedschaftId;
  let familie = a.bestand;
  for (const [person, rolle] of [
    ['person:b', 'partner'],
    ['person:c', 'kind'],
  ] as const) {
    familie = objektAnlegen(familie, person, 'person');
    familie = angehoerigenAufnehmen(
      familie,
      k,
      { mitgliedschaftId: mid, personId: person, rolle, ab: '2020-01-01' },
      wer,
    );
  }
  const teilnahme = (b: Bestand, person: string) =>
    [...b.objekte.values()].find(
      (o) =>
        o.art === 'teilnahme' && o.bezug.personId === person && o.bezug.mitgliedschaftId === mid,
    )?.id ?? '';
  const ende = (b: Bestand, austritt: string) => austrittErfassen(b, k, mid, { austritt }, wer);
  const wechsel = (b: Bestand, person: string, ab: string) =>
    hauptmitgliedWechseln(b, k, mid, person, ab, wer).bestand;
  const tritt = (b: Bestand, person: string, ab: string) =>
    hauptmitgliedAustreten(b, k, mid, person, ab, wer).bestand;
  const entfernt = (b: Bestand, person: string, bis: string) =>
    angehoerigenEntfernen(b, k, teilnahme(b, person), bis, wer);
  const zahlt = (b: Bestand, person: string, ab: string) => {
    const liste = b.objekte.get(mid)?.felder.zahlerPersonId ?? [];
    const neu = neuerWertAb(liste, person, ab, wer);
    return aendern(b, `zahlt-${++n}`, mid, 'zahlerPersonId', neu, wer);
  };
  /** Everybody's role list and the payer, exactly as stored. */
  const stand = (b: Bestand) => ({
    rollen: [a.personId, 'person:b', 'person:c'].map(
      (p) => b.objekte.get(teilnahme(b, p))?.felder.rolle,
    ),
    zahler: b.objekte.get(mid)?.felder.zahlerPersonId,
  });
  const namenAm = (b: Bestand, t: string) =>
    mitgliederliste(b, t)
      .filter((z) => z.aktiv && z.mitgliedschaftId === mid)
      .map((z) => z.personId)
      .sort();
  const alle = [a.personId, 'person:b', 'person:c'].sort();
  const weg = ende(familie, '2026-12-31');

  describe.each(wege)('%s', (_, aufTag) => {
    it('taken back, everything is exactly as before', () => {
      expect(stand(weg)).not.toEqual(stand(familie));
      expect(stand(aufTag(weg, mid, ''))).toEqual(stand(familie));
    });

    it('moved later, earlier and back, everybody goes along; taken back it is as before', () => {
      let b = weg;
      for (const [t, danach] of [
        ['2027-06-30', '2027-07-01'],
        ['2026-09-30', '2026-10-01'],
        ['2027-12-31', '2028-01-01'],
      ] as const) {
        b = aufTag(b, mid, t);
        expect(namenAm(b, t)).toEqual(alle);
        expect(namenAm(b, danach)).toEqual([]);
        expect(stand(b)).toEqual(stand(ende(familie, t)));
      }
      expect(stand(aufTag(b, mid, ''))).toEqual(stand(familie));
    });

    it('keeps who had left, and who was removed for the leaving day itself', () => {
      for (const bis of ['2026-10-31', '2026-12-31']) {
        const ohne = entfernt(familie, 'person:c', bis);
        const b = ende(ohne, '2026-12-31');
        expect(stand(aufTag(b, mid, ''))).toEqual(stand(ohne));
        expect(namenAm(aufTag(b, mid, '2027-06-30'), '2027-03-01')).not.toContain('person:c');
      }
    });

    it('brings back a change planned for before the leaving day', () => {
      const geplant = wechsel(familie, 'person:b', '2026-12-01');
      const b = aufTag(ende(geplant, '2027-03-31'), mid, '2026-10-31');
      expect(stand(aufTag(b, mid, ''))).toEqual(stand(geplant));
    });
  });

  it('is possible again once a head change made since was undone', () => {
    const zuB = wechsel(weg, 'person:b', '2026-12-01');
    abgelehnt(
      zuB,
      mid,
      /Teilnahme von A \(eingetragen am 19\.11\.2026, gilt ab 01\.12\.2026\)/,
      /Zahler \(eingetragen am 19\.11\.2026, gilt ab 01\.12\.2026\)/,
      /zum selben Tag zurück/,
    );
    const zurueck = wechsel(zuB, a.personId, '2026-12-01');
    for (const [, aufTag] of wege) {
      expect(stand(aufTag(zurueck, mid, '')).rollen).toEqual(stand(familie).rollen);
      expect(namenAm(aufTag(zurueck, mid, '2027-06-30'), '2027-06-30')).toEqual(alle);
    }
  });

  it('is possible again once a payer entered since was set back; the entries stay', () => {
    const vonHand = zahlt(weg, 'person:c', '2027-02-01');
    abgelehnt(vonHand, mid, /geändert: Zahler \(.*gilt ab 01\.02\.2027\)/, /zum selben Tag zurück/);
    const zurueck = zahlt(vonHand, a.personId, '2027-02-01');
    for (const [, aufTag] of wege) {
      const offen = aufTag(zurueck, mid, '');
      expect(stand(offen).rollen).toEqual(stand(familie).rollen);
      expect(stand(offen).zahler).toEqual(stand(zurueck).zahler);
    }
  });

  it('does not promise a way back that is none', () => {
    // C was a child: „Hauptmitglied wechseln …“ back would make C a partner; A who left stays away
    for (const b of [wechsel(weg, 'person:c', '2026-12-01'), tritt(weg, 'person:b', '2026-12-01')])
      for (const [, aufTag] of wege) {
        expect(() => aufTag(b, mid, '')).toThrow(/ab dem 01\.01\.2027 als neue Mitgliedschaft/);
        expect(() => aufTag(b, mid, '2026-10-31')).toThrow(/Der erfasste Austrittstag bleibt/);
      }
    // after the leaving day the page does not offer the head change any more
    const spaeter = { ...wer, am: '2027-01-10T10:00:00' };
    expect(() =>
      austrittZuruecknehmen(wechsel(weg, 'person:b', '2026-12-01'), k, mid, spaeter),
    ).toThrow(/als neue Mitgliedschaft/);
  });

  // „x“ is a second entry of the same person; the one in the family is merged into it
  const zusammen = (b: Bestand, entfallend: string) =>
    personenZusammenfuehren(objektAnlegen(b, 'person:x', 'person'), k, 'person:x', entfallend, wer)
      .bestand;
  const andere = (b: Bestand) =>
    mitgliedAnlegen(b, k, { nachname: 'Andere', eintritt: '2026-01-01' }, wer);

  const seither: [string, (b: Bestand) => Bestand, RegExp][] = [
    ['a head change', (b) => wechsel(b, 'person:c', '2026-12-01'), /von person:c .*01\.12\.2026/],
    ['a leaving of the head', (b) => tritt(b, 'person:b', '2026-11-30'), /von A .*30\.11\.2026/],
    [
      'a removal',
      (b) => entfernt(b, 'person:c', '2026-11-30'),
      /geändert: Teilnahme von person:c \(.*gilt ab 01\.12\.2026\)/,
    ],
    [
      'a split-off',
      (b) => abtrennen(b, k, teilnahme(b, 'person:b'), '2026-12-01', wer).bestand,
      /Teilnahme von person:b \(.*gilt ab 01\.12\.2026\)/,
    ],
    [
      'a person taken in',
      (b) =>
        angehoerigenAufnehmen(
          objektAnlegen(b, 'person:d', 'person'),
          k,
          { mitgliedschaftId: mid, personId: 'person:d', rolle: 'kind', ab: '2026-12-01' },
          wer,
        ),
      /Aufnahme von person:d \(.*gilt ab 01\.12\.2026\)/,
    ],
    [
      'a person moved away',
      (b) => {
        const z = andere(b);
        const t = teilnahme(b, 'person:c');
        const ziel = z.mitgliedschaftId;
        return umhaengen(z.bestand, k, t, ziel, '2026-12-01', undefined, wer).bestand;
      },
      /Teilnahme von person:c \(.*gilt ab 01\.12\.2026\)/,
    ],
    [
      'a merge of the head',
      (b) => zusammen(b, a.personId),
      /zusammengeführte Person person:x \(eingetragen am 19\.11\.2026/,
    ],
    ['a merge of a dependant', (b) => zusammen(b, 'person:c'), /zusammengeführte Person person:x/],
    ['a payer entered by hand', (b) => zahlt(b, 'person:c', '2026-12-01'), /geändert: Zahler/],
    [
      'an earlier entry day, which moves the roles',
      (b) => {
        const feld = b.objekte.get(mid)?.felder.eintritt ?? [];
        const neu = eintragErsetzen(feld, 0, { wert: '2019-01-01', gueltigAb: '2019-01-01' }, wer);
        const r = aendern(b, `frueher-${++n}`, mid, 'eintritt', neu, wer);
        return eintrittNachziehen(b, r, k, mid, wer);
      },
      /Teilnahme von A \(.*gilt ab 01\.01\.2019\)/,
    ],
  ];
  it.each(seither)('is refused after %s since, nothing changes', (_, tun, grund) => {
    abgelehnt(tun(weg), mid, grund);
    // also when the leaving had been moved before, and when it came with the data, without a log
    abgelehnt(tun(ende(weg, '2027-03-31')), mid, grund);
    abgelehnt(tun({ ...weg, protokoll: [] }), mid, grund);
  });

  const geplant: [string, Bestand, RegExp][] = [
    [
      'a head change',
      wechsel(familie, 'person:b', '2027-01-01'),
      /vorgemerkt: Teilnahme von A \(ab 01\.01\.2027\); .*Zahler \(ab 01\.01\.2027\)/,
    ],
    [
      'a leaving of the head',
      tritt(familie, 'person:b', '2027-01-31'),
      /Teilnahme von person:b \(ab 31\.01\.2027\)/,
    ],
    [
      'a removal',
      entfernt(familie, 'person:c', '2027-03-31'),
      /vorgemerkt: Teilnahme von person:c \(letzter Tag 31\.03\.2027\)/,
    ],
    [
      'a split-off',
      abtrennen(familie, k, teilnahme(familie, 'person:c'), '2027-04-01', wer).bestand,
      /vorgemerkt: Teilnahme von person:c \(letzter Tag 31\.03\.2027\)/,
    ],
    [
      'a person to join',
      angehoerigenAufnehmen(
        objektAnlegen(familie, 'person:d', 'person'),
        k,
        { mitgliedschaftId: mid, personId: 'person:d', rolle: 'kind', ab: '2027-03-01' },
        wer,
      ),
      /vorgemerkt: Teilnahme von person:d \(ab 01\.03\.2027\)/,
    ],
    ['a payer', zahlt(familie, 'person:c', '2027-02-01'), /vorgemerkt: Zahler \(ab 01\.02\.2027\)/],
  ];
  it.each(geplant)(
    'is refused when %s was planned for after the leaving day, nothing changes',
    (_, start, grund) => {
      const b = ende(start, '2026-12-31');
      abgelehnt(b, mid, grund);
      expect(() => austrittZuruecknehmen(b, k, mid, wer)).toThrow(
        /ab dem 01\.01\.2027 als neue Mitgliedschaft/,
      );
    },
  );

  it('names both when a head was planned and another one chosen since', () => {
    const b = ende(wechsel(familie, 'person:b', '2027-01-01'), '2026-12-31');
    abgelehnt(wechsel(b, 'person:c', '2026-12-01'), mid, /geändert: .*person:c/, /vorgemerkt: .*b/);
  });

  it('is refused, but not for an earlier day, when somebody joined another membership', () => {
    const z = andere(weg);
    const dort = angehoerigenAufnehmen(
      z.bestand,
      k,
      {
        mitgliedschaftId: z.mitgliedschaftId,
        personId: 'person:b',
        rolle: 'partner',
        ab: '2027-01-01',
      },
      wer,
    );
    for (const [, aufTag] of wege) {
      for (const t of ['', '2027-06-30'])
        expect(() => aufTag(dort, mid, t)).toThrow(
          /person:b in einer anderen Mitgliedschaft \(ab 01\.01\.2027\)/,
        );
      expect(namenAm(aufTag(dort, mid, '2026-11-30'), '2026-12-01')).toEqual([]);
    }
  });

  it('a second leaving counts from its own recording', () => {
    const offen = wechsel(austrittZuruecknehmen(weg, k, mid, wer), 'person:b', '2026-12-01');
    const b = ende(offen, '2027-03-31');
    expect(stand(austrittZuruecknehmen(b, k, mid, wer))).toEqual(stand(offen));
  });

  it('cancellation date and reason can be added for the same day after a change', () => {
    const b = wechsel(weg, 'person:b', '2026-12-01');
    const p = { austritt: '2026-12-31', kuendigungAm: '2026-10-01', grund: 'Umzug' };
    const r = austrittErfassen(b, k, mid, p, wer);
    expect(stand(r)).toEqual(stand(b));
    expect(wertAm(r.objekte.get(mid)?.felder.kuendigungsgrund, tag)).toBe('Umzug');
  });

  it('names the day of the change, not the day the leaving was recorded', () => {
    const am = (t: string) => ({ ...wer, am: `${t}T10:00:00` });
    const erfasst = austrittErfassen(familie, k, mid, { austritt: '2026-12-31' }, am('2026-07-01'));
    const verschoben = austrittErfassen(
      erfasst,
      k,
      mid,
      { austritt: '2027-03-31' },
      am('2026-08-15'),
    );
    for (const start of [erfasst, verschoben]) {
      const spaet = am('2026-10-20');
      const nachher = [
        [
          hauptmitgliedWechseln(start, k, mid, 'person:b', '2026-11-01', spaet).bestand,
          [/von A \(/, /von person:b \(/, /Zahler \(/],
        ],
        [
          angehoerigenEntfernen(start, k, teilnahme(start, 'person:c'), '2026-10-31', spaet),
          [/von person:c \(/],
        ],
      ] as const;
      for (const [b, wen] of nachher)
        for (const name of wen)
          expect(() => austrittZuruecknehmen(b, k, mid, am('2026-11-05'))).toThrow(
            new RegExp(`${name.source}eingetragen am 20\\.10\\.2026, gilt ab 01\\.11\\.2026`),
          );
    }
  });

  it('saving the same day again keeps a person taken in since, and stays refused', () => {
    const mitD = angehoerigenAufnehmen(
      objektAnlegen(weg, 'person:d', 'person'),
      k,
      { mitgliedschaftId: mid, personId: 'person:d', rolle: 'kind', ab: '2027-01-01' },
      wer,
    );
    const p = { austritt: '2026-12-31', kuendigungAm: '2026-10-01', grund: 'Umzug' };
    const r = austrittErfassen(mitD, k, mid, p, wer);
    expect(wertAm(r.objekte.get(teilnahme(r, 'person:d'))?.felder.rolle, '2027-02-01')).toBe(
      'kind',
    );
    abgelehnt(r, mid, /Aufnahme von person:d \(.*gilt ab 01\.01\.2027\)/);
  });

  it('knows what was before also after the club moved to its server', async () => {
    // the founding hands the older log over grouped by object, after the stock itself
    const am = (t: string) => ({ ...wer, am: `${t}T09:00:00` });
    const spaeter = am('2026-11-18');
    const zuB = hauptmitgliedWechseln(familie, k, mid, 'person:b', '2027-02-01', wer).bestand;
    const danach = { ...wer, am: '2026-11-20T09:00:00' };
    for (const start of [familie, zuB]) {
      const alt = {
        ...start,
        protokoll: start.protokoll.map((x) => ({ ...x, erfasstAm: spaeter.am })),
      };
      const b = austrittErfassen(alt, k, mid, { austritt: '2026-12-31' }, wer);
      const teile = gruendungsTeile(b, {
        vereinskennung: 'verein-x',
        benutzer: { kennung: 'anna', name: 'Anna' },
        geraet: { kennung: 'A', name: 'A', signaturSchluessel: 'x' },
        wer: danach,
      });
      const kopf = {
        verein: 'verein-x',
        geraet: 'A',
        basis: 0,
        basisKette: '',
        benutzer: 'anna',
        seite: 'mitglieder',
        art: 'aendern' as const,
        geraetezeit: danach.am,
      };
      let s = anwendStandNeu(LEERER_BESTAND);
      for (const [i, t] of [teile.bestand, teile.verlauf].entries()) {
        const v = await vorgangErzeugen({ ...kopf, nr: i + 1, teile: t }, (z) =>
          new Uint8Array(z).fill(7),
        );
        s = vorgangAnwenden(s, v, i + 1, { tag: '2026-11-20' }).stand;
      }
      expect(stand(s.bestand)).toEqual(stand(b));
      const zurueck = () => austrittZuruecknehmen(s.bestand, k, mid, danach);
      if (start === familie) expect(stand(zurueck())).toEqual(stand(familie));
      else expect(zurueck).toThrow(/vorgemerkt: Teilnahme von A \(ab 01\.02\.2027\)/);
    }
  });

  it('takes a leaving that came without any history as such after the founding, too', async () => {
    const danach = { ...wer, am: '2026-11-20T09:00:00' };
    const b = { ...weg, protokoll: [] };
    const vorgaenge = await gruendungBauen(
      {
        bestand: b,
        verein: 'verein-x',
        geraet: 'A',
        benutzer: { kennung: 'anna', name: 'Anna' },
        geraetDaten: { kennung: 'A', name: 'A', signaturSchluessel: 'x' },
        am: '2026-11-18T09:00:00',
        // the founding in several transactions
        teileJeVorgang: 12,
      },
      {
        packer: zlibPacker,
        signieren: () => Promise.resolve('x'),
        block: () => Promise.resolve(undefined),
        fortschritt: () => undefined,
      },
    );
    expect(vorgaenge.length).toBeGreaterThan(1);
    let s = anwendStandNeu(LEERER_BESTAND);
    for (const [i, v] of vorgaenge.entries())
      s = vorgangAnwenden(s, v, i + 1, { tag: '2026-11-18' }).stand;
    expect(stand(s.bestand)).toEqual(stand(b));
    const offen = austrittZuruecknehmen(s.bestand, k, mid, danach);
    // as before the founding
    expect(stand(offen)).toEqual(stand(austrittZuruecknehmen(b, k, mid, danach)));
    expect(namenAm(offen, '2030-01-01')).toEqual(alle);
    const spaeter = austrittErfassen(s.bestand, k, mid, { austritt: '2027-06-30' }, danach);
    expect(namenAm(spaeter, '2027-06-30')).toEqual(alle);
    // what was changed in the app since still counts
    const zuB = hauptmitgliedWechseln(s.bestand, k, mid, 'person:b', '2026-12-01', danach).bestand;
    expect(() => austrittZuruecknehmen(zuB, k, mid, danach)).toThrow(/Seit dem Erfassen geändert/);
  });

  it('the way out by hand of the help topic leads to a running family', () => {
    // after the leaving day: B took over and was to pay, so the leaving cannot be taken back
    const heute = { ...wer, am: '2027-01-10T10:00:00' };
    const fest = ende(wechsel(familie, 'person:b', '2027-01-01'), '2026-12-31');
    expect(() => austrittZuruecknehmen(fest, k, mid, heute)).toThrow(/neue Mitgliedschaft/);
    // 1. page „Neu“ with the head's name and the day after the leaving
    const m2 = mitgliedAnlegen(fest, k, { nachname: 'A', eintritt: '2027-01-01' }, heute);
    // 2. „Dubletten“ finds the pair; the old entry is kept
    const paare = dublettenFinden(m2.bestand, '2027-01-10').map((f) => [f.a, f.b].sort());
    expect(paare).toContainEqual([a.personId, m2.personId].sort());
    let b = personenZusammenfuehren(m2.bestand, k, a.personId, m2.personId, heute).bestand;
    // 3. the payer of the new membership: „korrigieren“ in the field „Zahler (Person)“
    const zahler = b.objekte.get(m2.mitgliedschaftId)?.felder.zahlerPersonId ?? [];
    const neu = eintragErsetzen(zahler, 0, { wert: a.personId }, heute);
    b = aendern(b, `ausweg-${++n}`, m2.mitgliedschaftId, 'zahlerPersonId', neu, heute);
    // 4. „Person aufnehmen …“ for the others
    for (const [personId, rolle] of [
      ['person:b', 'partner'],
      ['person:c', 'kind'],
    ] as const)
      b = angehoerigenAufnehmen(
        b,
        k,
        { mitgliedschaftId: m2.mitgliedschaftId, personId, rolle, ab: '2027-01-01' },
        heute,
      );
    for (const t of ['2027-01-10', '2030-01-01'])
      expect(
        mitgliederliste(b, t)
          .filter((z) => z.aktiv)
          .map((z) => [z.personId, z.mitgliedschaftId, z.rolle])
          .sort(),
      ).toEqual(
        [
          [a.personId, m2.mitgliedschaftId, 'haupt'],
          ['person:b', m2.mitgliedschaftId, 'partner'],
          ['person:c', m2.mitgliedschaftId, 'kind'],
        ].sort(),
      );
    expect(namenAm(b, '2026-12-31')).toEqual(alle);
    expect(wertAm(b.objekte.get(m2.mitgliedschaftId)?.felder.zahlerPersonId, '2027-01-10')).toBe(
      a.personId,
    );
  });
});

describe('correcting the field „Austritt“ of a family', () => {
  const partner = mitgliederliste(bestand, tag).find((z) => z.rolle === 'partner' && z.aktiv);
  if (!partner) throw new Error('no active partner');
  const mid = partner.mitgliedschaftId;
  const aktive = (b: Bestand, t: string) =>
    mitgliederliste(b, t).filter((z) => z.mitgliedschaftId === mid && z.aktiv).length;
  const alle = aktive(bestand, tag);
  const k = zaehler();
  const erfasst = austrittErfassen(bestand, k, mid, { austritt: '2026-12-31' }, wer);
  // the two ways of „Ändern / Verlauf“: „korrigieren“ and „Neuer Wert“, as the page stores them
  const wege: [string, (b: Bestand, wert: string) => Bestand][] = [
    [
      'korrigieren',
      (b, wert) => {
        const feld = b.objekte.get(mid)?.felder.austritt ?? [];
        const neu = eintragErsetzen(feld, feld.length - 1, { wert }, wer);
        return aendern(b, `kor-${++n}`, mid, 'austritt', neu, wer);
      },
    ],
    [
      'Neuer Wert',
      (b, wert) => {
        const feld = b.objekte.get(mid)?.felder.austritt ?? [];
        return aendern(b, `neu-${++n}`, mid, 'austritt', neuerWertAb(feld, wert, tag, wer), wer);
      },
    ],
  ];
  const aendereAuf = (weg: (b: Bestand, w: string) => Bestand, b: Bestand, wert: string) =>
    austrittNachziehen(b, weg(b, wert), k, mid, wer);

  it.each(wege)('%s: a later or earlier day takes the family along', (_, weg) => {
    const spaeter = aendereAuf(weg, erfasst, '2027-03-31');
    expect(aktive(spaeter, '2027-03-31')).toBe(alle);
    expect(aktive(spaeter, '2027-04-01')).toBe(0);
    const frueher = aendereAuf(weg, spaeter, '2026-11-30');
    expect(aktive(frueher, '2026-11-30')).toBe(alle);
    expect(aktive(frueher, '2026-12-01')).toBe(0);
    expect(aktive(austrittZuruecknehmen(frueher, k, mid, wer), '2030-01-01')).toBe(alle);
  });

  it.each(wege)('%s: an emptied field opens the family again', (_, weg) => {
    expect(aktive(aendereAuf(weg, erfasst, ''), '2030-01-01')).toBe(alle);
  });

  it.each(wege)('%s: a first value ends the family like the box does', (_, weg) => {
    const offen = austrittZuruecknehmen(erfasst, k, mid, wer);
    const b = aendereAuf(weg, offen, '2027-06-30');
    expect(aktive(b, '2027-06-30')).toBe(alle);
    expect(aktive(b, '2027-07-01')).toBe(0);
  });

  it('refuses a leaving day that changes only on a later day: nobody would follow then', () => {
    const offen = austrittZuruecknehmen(erfasst, k, mid, wer);
    for (const start of [erfasst, offen]) {
      const feld = start.objekte.get(mid)?.felder.austritt ?? [];
      const neu = neuerWertAb(feld, '2027-03-31', '2026-11-20', wer);
      const b = aendern(start, `spaet-${++n}`, mid, 'austritt', neu, wer);
      expect(() => austrittNachziehen(start, b, k, mid, wer)).toThrow(/späteren Tag/);
    }
    // the same through the end of the entry in force
    const feld = erfasst.objekte.get(mid)?.felder.austritt ?? [];
    const bis = eintragErsetzen(feld, feld.length - 1, { gueltigBis: '2026-11-30' }, wer);
    const b = aendern(erfasst, 'endet', mid, 'austritt', bis, wer);
    expect(() => austrittNachziehen(erfasst, b, k, mid, wer)).toThrow(/späteren Tag/);
  });

  it('refuses a day before the entry, and leaves a single membership alone', () => {
    const [, weg] = wege[0] ?? ['', (b: Bestand) => b];
    expect(() => aendereAuf(weg, erfasst, '1900-01-01')).toThrow(/vor dem Eintritt/);
    const e = mitgliedAnlegen(bestand, k, { nachname: 'Allein', eintritt: '2026-01-01' }, wer);
    const a = austrittErfassen(e.bestand, k, e.mitgliedschaftId, { austritt: '2026-12-31' }, wer);
    const feld = a.objekte.get(e.mitgliedschaftId)?.felder.austritt ?? [];
    const neu = eintragErsetzen(feld, 0, { wert: '2027-03-31' }, wer);
    const b = aendern(a, 'allein', e.mitgliedschaftId, 'austritt', neu, wer);
    expect(austrittNachziehen(a, b, k, e.mitgliedschaftId, wer)).toBe(b);
  });
});

describe('a role that starts after the day something ends', () => {
  const partner = mitgliederliste(bestand, tag).find((z) => z.rolle === 'partner' && z.aktiv);
  if (!partner) throw new Error('no active partner');
  const mid = partner.mitgliedschaftId;
  const k = zaehler();
  const person = objektAnlegen(bestand, 'person:spaeter', 'person');
  const mit = angehoerigenAufnehmen(
    person,
    k,
    { mitgliedschaftId: mid, personId: 'person:spaeter', rolle: 'kind', ab: '2027-03-01' },
    wer,
  );
  const teilnahme = [...mit.objekte.values()].find(
    (o) => o.art === 'teilnahme' && o.bezug.personId === 'person:spaeter',
  )?.id;
  const rolle = (b: Bestand, t: string) => wertAm(b.objekte.get(teilnahme ?? '')?.felder.rolle, t);

  it('does not block the leaving of the family; the planned entry never applies', () => {
    const a = austrittErfassen(mit, k, mid, { austritt: '2026-12-31' }, wer);
    expect(rolle(a, '2026-12-31')).toBeNull();
    expect(rolle(a, '2027-03-01')).toBeNull();
    // the field stays filled: an empty role list would count as a current member
    expect(a.objekte.get(teilnahme ?? '')?.felder.rolle?.length).toBeGreaterThan(0);
    // nor can the leaving be taken back or moved then
    abgelehnt(a, mid, /vorgemerkt: Teilnahme von person:spaeter \(ab 01\.03\.2027\)/);
  });

  it('can be removed again before it starts', () => {
    const r = angehoerigenEntfernen(mit, k, teilnahme ?? '', '2026-12-31', wer);
    expect(rolle(r, '2027-03-01')).toBeNull();
  });
});

describe('correcting the entry day to an earlier one', () => {
  const k = zaehler();
  const m = mitgliedAnlegen(bestand, k, { nachname: 'Frueher', eintritt: '2026-01-01' }, wer);
  const kind = objektAnlegen(m.bestand, 'person:kind', 'person');
  const mit = angehoerigenAufnehmen(
    kind,
    k,
    {
      mitgliedschaftId: m.mitgliedschaftId,
      personId: 'person:kind',
      rolle: 'kind',
      ab: '2026-06-01',
    },
    wer,
  );
  const korrigiert = (tagNeu: string) => {
    const feld = mit.objekte.get(m.mitgliedschaftId)?.felder.eintritt ?? [];
    const r = aendern(
      mit,
      `e${tagNeu}`,
      m.mitgliedschaftId,
      'eintritt',
      feld.map((e) => ({ ...e, wert: tagNeu })),
      wer,
    );
    return eintrittNachziehen(mit, r, k, m.mitgliedschaftId, wer);
  };
  const wert = (b: Bestand, id: string, feld: string, t: string) =>
    wertAm(b.objekte.get(id)?.felder[feld], t);

  it('moves what began on the entry day: role of the head, kind and payer', () => {
    const b = korrigiert('2025-03-01');
    expect(wert(b, m.teilnahmeId, 'rolle', '2025-03-01')).toBe('haupt');
    expect(wert(b, m.mitgliedschaftId, 'art', '2025-03-01')).not.toBeNull();
    expect(wert(b, m.mitgliedschaftId, 'zahlerPersonId', '2025-03-01')).toBe(m.personId);
    expect(wert(b, m.teilnahmeId, 'rolle', '2025-02-28')).toBeNull();
    // who joined later keeps the own start
    const t = [...b.objekte.values()].find(
      (o) => o.art === 'teilnahme' && o.bezug.personId === 'person:kind',
    );
    expect(wert(b, t?.id ?? '', 'rolle', '2026-05-31')).toBeNull();
    expect(wert(b, t?.id ?? '', 'rolle', '2026-06-01')).toBe('kind');
  });

  it('does not take along who came from another membership that day: nobody counts twice', () => {
    const t = [...mit.objekte.values()].find(
      (o) => o.art === 'teilnahme' && o.bezug.personId === 'person:kind',
    );
    // split off into an own membership, or re-hung to one that began that day
    const getrennt = abtrennen(mit, k, t?.id ?? '', '2027-01-01', wer);
    const z = mitgliedAnlegen(mit, k, { nachname: 'Ziel', eintritt: '2027-01-01' }, wer);
    const um = umhaengen(
      z.bestand,
      k,
      t?.id ?? '',
      z.mitgliedschaftId,
      '2027-01-01',
      undefined,
      wer,
    );
    const faelle = [
      {
        start: getrennt.bestand,
        mid: getrennt.neu.mitgliedschaftId,
        tid: getrennt.neu.teilnahmeId,
      },
      { start: um.bestand, mid: z.mitgliedschaftId, tid: um.teilnahmeId },
    ];
    for (const [i, f] of faelle.entries()) {
      const feld = f.start.objekte.get(f.mid)?.felder.eintritt ?? [];
      const r = aendern(
        f.start,
        `zwei${i}`,
        f.mid,
        'eintritt',
        feld.map((e) => ({ ...e, wert: '2026-06-01' })),
        wer,
      );
      const b = eintrittNachziehen(f.start, r, k, f.mid, wer);
      expect(wert(b, f.tid, 'rolle', '2026-12-31')).toBeNull();
      expect(wert(b, f.tid, 'rolle', '2027-01-01')).not.toBeNull();
      expect(wert(b, t?.id ?? '', 'rolle', '2026-12-31')).toBe('kind');
    }
    // the head of the target, who was nowhere before, is taken along
    const feld = um.bestand.objekte.get(z.mitgliedschaftId)?.felder.eintritt ?? [];
    const r = aendern(
      um.bestand,
      'zwei-haupt',
      z.mitgliedschaftId,
      'eintritt',
      feld.map((e) => ({ ...e, wert: '2026-06-01' })),
      wer,
    );
    const b = eintrittNachziehen(um.bestand, r, k, z.mitgliedschaftId, wer);
    expect(wert(b, z.teilnahmeId, 'rolle', '2026-06-01')).toBe('haupt');
  });

  it('does not take along who left another membership after the new entry day', () => {
    const t = [...mit.objekte.values()].find(
      (o) => o.art === 'teilnahme' && o.bezug.personId === 'person:kind',
    );
    // removed there for 30.06.2026, taken into a membership that began on 01.10.2026
    const weg = angehoerigenEntfernen(mit, k, t?.id ?? '', '2026-06-30', wer);
    const z = mitgliedAnlegen(weg, k, { nachname: 'Spaet', eintritt: '2026-10-01' }, wer);
    const dort = angehoerigenAufnehmen(
      z.bestand,
      k,
      {
        mitgliedschaftId: z.mitgliedschaftId,
        personId: 'person:kind',
        rolle: 'partner',
        ab: '2026-10-01',
      },
      wer,
    );
    const neueTeilnahme =
      [...dort.objekte.values()].find(
        (o) =>
          o.art === 'teilnahme' &&
          o.bezug.mitgliedschaftId === z.mitgliedschaftId &&
          o.bezug.personId === 'person:kind',
      )?.id ?? '';
    const auf = (tagNeu: string) => {
      const feld = dort.objekte.get(z.mitgliedschaftId)?.felder.eintritt ?? [];
      const r = aendern(
        dort,
        `gap-${tagNeu}`,
        z.mitgliedschaftId,
        'eintritt',
        feld.map((e) => ({ ...e, wert: tagNeu })),
        wer,
      );
      return eintrittNachziehen(dort, r, k, z.mitgliedschaftId, wer);
    };
    // overlaps the time in the other membership: the role keeps its start
    for (const tagNeu of ['2026-04-01', '2026-06-30']) {
      const b = auf(tagNeu);
      expect(wert(b, neueTeilnahme, 'rolle', '2026-09-30')).toBeNull();
      expect(wert(b, neueTeilnahme, 'rolle', '2026-10-01')).toBe('partner');
      expect(wert(b, z.teilnahmeId, 'rolle', tagNeu)).toBe('haupt');
    }
    // the other membership had ended before the new day: the role moves
    expect(wert(auf('2026-07-01'), neueTeilnahme, 'rolle', '2026-07-01')).toBe('partner');
  });

  it('a later entry day changes nothing else', () => {
    const b = korrigiert('2026-02-01');
    expect(wert(b, m.teilnahmeId, 'rolle', '2026-01-01')).toBe('haupt');
  });
});

describe('taking a leaving back', () => {
  it('makes the leaving open again with a correcting entry, nothing is removed', () => {
    const k = zaehler();
    const e = mitgliedAnlegen(bestand, k, { nachname: 'Zurueck', eintritt: '2026-01-01' }, wer);
    const a = austrittErfassen(e.bestand, k, e.mitgliedschaftId, { austritt: '2026-12-31' }, wer);
    const b = austrittZuruecknehmen(a, k, e.mitgliedschaftId, wer);
    const feld = b.objekte.get(e.mitgliedschaftId)?.felder.austritt ?? [];
    expect(feld.map((x) => x.wert)).toEqual(['2026-12-31', null]);
    expect(wertAm(feld, tag)).toBeNull();
    expect(b.protokoll.length).toBe(a.protokoll.length + 1);
    expect(mitgliederliste(b, '2027-06-01').find((z) => z.personId === e.personId)?.aktiv).toBe(
      true,
    );
    expect(() => austrittZuruecknehmen(b, k, e.mitgliedschaftId, wer)).toThrow(/kein Austritt/);
  });

  it('reopens the participations of a family that ended on the leaving day', () => {
    const partner = mitgliederliste(bestand, tag).find((z) => z.rolle === 'partner' && z.aktiv);
    if (!partner) throw new Error('no active partner');
    const mid = partner.mitgliedschaftId;
    const k = zaehler();
    const a = austrittErfassen(bestand, k, mid, { austritt: '2027-06-30' }, wer);
    const b = austrittZuruecknehmen(a, k, mid, wer);
    expect(
      mitgliederliste(b, '2027-07-02').filter((z) => z.mitgliedschaftId === mid && z.aktiv).length,
    ).toBeGreaterThan(1);
    expect(b.protokoll.length).toBeGreaterThan(a.protokoll.length);
  });

  it('refuses without a recorded leaving', () => {
    const m = mitgliederliste(bestand, tag).find((z) => z.austritt === '' && z.aktiv);
    expect(() => austrittZuruecknehmen(bestand, zaehler(), m?.mitgliedschaftId ?? '', wer)).toThrow(
      /kein Austritt/,
    );
  });
});

describe('empty known fields in the detail view', () => {
  const r = mitgliedAnlegen(
    LEERER_BESTAND,
    zaehler(),
    { nachname: 'Leer', eintritt: '2026-01-01' },
    wer,
  );
  const d = mitgliedDetail(r.bestand, r.personId, tag);
  const feld = (o: { felder: readonly { feld: string }[] } | undefined, name: string) =>
    o?.felder.find((f) => f.feld === name);

  it('shows the person’s and the membership’s known fields without entries', () => {
    const geb = d?.person.felder.find((f) => f.feld === 'geburtsdatum');
    expect(geb).toMatchObject({ wert: null, eintraege: [], bezeichnung: 'Geburtsdatum' });
    const m = d?.mitgliedschaften[0]?.objekt;
    expect(m?.felder.find((f) => f.feld === 'austritt')).toMatchObject({
      wert: null,
      eintraege: [],
    });
    expect(feld(m, 'kuendigungAm')).toBeDefined();
  });

  it('shows fields with entries once, before the empty ones', () => {
    const namen = d?.person.felder.map((f) => f.feld) ?? [];
    expect(new Set(namen).size).toBe(namen.length);
    expect(namen.indexOf('nachname')).toBeLessThan(namen.indexOf('geburtsdatum'));
  });

  it('shows empty address, contact, bank and mandate fields of existing objects', () => {
    const p = mitgliederliste(bestand, tag).find((z) => z.aktiv)?.personId ?? '';
    const x = mitgliedDetail(bestand, p, tag);
    for (const a of x?.anschriften ?? []) {
      expect(feld(a, 'postfachOrt')).toBeDefined();
      expect(feld(a, 'strasse')).toBeDefined();
    }
    for (const k of x?.kontakte ?? []) expect(feld(k, 'wert')).toBeDefined();
    for (const bk of x?.banken ?? []) expect(feld(bk, 'bic')).toBeDefined();
    const mandate = [
      ...(x?.mitgliedschaften ?? []).flatMap((m) => m.mandate),
      ...(x?.ruhendeMandate ?? []),
    ];
    for (const md of mandate) expect(feld(md, 'folge')).toBeDefined();
  });

  it('a first value can be entered into an empty field (first leaving)', () => {
    const f = d?.mitgliedschaften[0]?.objekt.felder.find((x) => x.feld === 'austritt');
    expect(f?.eintraege).toEqual([]);
  });
});
