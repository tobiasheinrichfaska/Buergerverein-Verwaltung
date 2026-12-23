import { describe, expect, it } from 'vitest';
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
import { LEERER_BESTAND, type Bestand } from '../../../src/logic/modell/typen';
import { personenZusammenfuehren } from '../../../src/logic/modell/zusammenfuehren';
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

  it('takes along a head named after the leaving was recorded, also over several changes', () => {
    const k = zaehler();
    let b = austrittErfassen(bestand, k, mid, { austritt: '2026-12-31' }, wer);
    b = hauptmitgliedWechseln(b, k, mid, partner.personId, '2026-12-01', wer).bestand;
    b = austrittErfassen(b, k, mid, { austritt: '2027-12-31' }, wer);
    expect(rolleAm(b, '2027-03-01')).toBe('haupt');
    b = austrittErfassen(b, k, mid, { austritt: '2027-06-30' }, wer);
    b = austrittErfassen(b, k, mid, { austritt: '2028-12-31' }, wer);
    expect(rolleAm(b, '2028-03-01')).toBe('haupt');
    expect(aktive(b, '2028-03-01')).toBe(alle);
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

describe('a family leaving before an end that was planned already', () => {
  const partner = mitgliederliste(bestand, tag).find((z) => z.rolle === 'partner' && z.aktiv);
  if (!partner) throw new Error('no active partner');
  const mid = partner.mitgliedschaftId;
  const teilnahme =
    [...bestand.objekte.values()].find(
      (o) => o.art === 'teilnahme' && o.bezug.personId === partner.personId,
    )?.id ?? '';
  const k = zaehler();
  // removed, or split off, for 31.12.2026: the leaving is recorded for an earlier day afterwards
  const faelle = [
    angehoerigenEntfernen(bestand, k, teilnahme, '2026-12-31', wer),
    abtrennen(bestand, k, teilnahme, '2027-01-01', wer).bestand,
  ];
  const rolleAm = (b: Bestand, t: string) => wertAm(b.objekte.get(teilnahme)?.felder.rolle, t);
  const aktivAm = (b: Bestand, t: string) =>
    mitgliederliste(b, t).filter((z) => z.personId === partner.personId && z.aktiv).length;

  it('gets that end back when the leaving is taken back: nobody counts twice', () => {
    for (const start of faelle) {
      const a = austrittErfassen(start, k, mid, { austritt: '2026-11-30' }, wer);
      const b = austrittZuruecknehmen(a, k, mid, wer);
      expect(rolleAm(b, '2026-12-31')).toBe('partner');
      expect(rolleAm(b, '2027-01-01')).toBeNull();
      expect(aktivAm(b, '2027-02-01')).toBe(aktivAm(start, '2027-02-01'));
    }
  });

  it('keeps that end when the leaving moves past it', () => {
    for (const start of faelle) {
      const a = austrittErfassen(start, k, mid, { austritt: '2026-11-30' }, wer);
      const b = austrittErfassen(a, k, mid, { austritt: '2027-03-31' }, wer);
      for (const x of [b, austrittZuruecknehmen(b, k, mid, wer)]) {
        expect(rolleAm(x, '2026-12-31')).toBe('partner');
        expect(rolleAm(x, '2027-01-01')).toBeNull();
        expect(aktivAm(x, '2027-02-01')).toBe(aktivAm(start, '2027-02-01'));
      }
    }
  });

  it('moves with the leaving up to that end, also over several changes', () => {
    for (const start of faelle) {
      let b = austrittErfassen(start, k, mid, { austritt: '2026-09-30' }, wer);
      b = austrittErfassen(b, k, mid, { austritt: '2026-11-30' }, wer);
      expect(rolleAm(b, '2026-11-30')).toBe('partner');
      expect(rolleAm(b, '2026-12-01')).toBeNull();
      b = austrittZuruecknehmen(b, k, mid, wer);
      expect(rolleAm(b, '2026-12-31')).toBe('partner');
      expect(rolleAm(b, '2027-01-01')).toBeNull();
    }
  });

  it('is not reopened for who joined another membership from the day after the leaving', () => {
    const a = austrittErfassen(bestand, k, mid, { austritt: '2026-12-31' }, wer);
    const z = mitgliedAnlegen(a, k, { nachname: 'Danach', eintritt: '2027-01-01' }, wer);
    const dort = angehoerigenAufnehmen(
      z.bestand,
      k,
      {
        mitgliedschaftId: z.mitgliedschaftId,
        personId: partner.personId,
        rolle: 'partner',
        ab: '2027-01-01',
      },
      wer,
    );
    const b = austrittZuruecknehmen(dort, k, mid, wer);
    expect(rolleAm(b, '2027-01-01')).toBeNull();
    expect(aktivAm(b, '2027-02-01')).toBe(1);
  });
});

describe('a family leaving with a head change planned after it', () => {
  const partner = mitgliederliste(bestand, tag).find((z) => z.rolle === 'partner' && z.aktiv);
  if (!partner) throw new Error('no active partner');
  const mid = partner.mitgliedschaftId;
  const k = zaehler();
  const geplant = hauptmitgliedWechseln(
    bestand,
    k,
    mid,
    partner.personId,
    '2027-01-01',
    wer,
  ).bestand;
  const haupt = (b: Bestand, t: string) =>
    mitgliederliste(b, t)
      .filter((z) => z.mitgliedschaftId === mid && z.rolle === 'haupt')
      .map((z) => z.personId);
  const zahler = (b: Bestand, t: string) => wertAm(b.objekte.get(mid)?.felder.zahlerPersonId, t);
  const passt = (b: Bestand, t: string) => {
    expect(haupt(b, t)).toEqual(haupt(geplant, t));
    expect(haupt(b, t)).toEqual([zahler(b, t)]);
  };

  it('has that head change again after the leaving was taken back', () => {
    const a = austrittErfassen(geplant, k, mid, { austritt: '2026-12-31' }, wer);
    const b = austrittZuruecknehmen(a, k, mid, wer);
    for (const t of ['2026-12-31', '2027-01-01', '2030-01-01']) passt(b, t);
    expect(haupt(b, '2027-01-01')).toEqual([partner.personId]);
  });

  it('has that head change again up to a later leaving day, also over several changes', () => {
    let b = austrittErfassen(geplant, k, mid, { austritt: '2026-12-31' }, wer);
    b = austrittErfassen(b, k, mid, { austritt: '2027-06-30' }, wer);
    for (const t of ['2026-12-31', '2027-01-01', '2027-06-30']) passt(b, t);
    expect(haupt(b, '2027-07-01')).toEqual([]);
    // to an earlier day, before the change, and back again
    b = austrittErfassen(b, k, mid, { austritt: '2026-11-30' }, wer);
    b = austrittErfassen(b, k, mid, { austritt: '2027-09-30' }, wer);
    for (const t of ['2026-12-31', '2027-01-01', '2027-09-30']) passt(b, t);
    b = austrittZuruecknehmen(b, k, mid, wer);
    for (const t of ['2026-12-31', '2027-01-01', '2030-01-01']) passt(b, t);
  });
});

describe('a head change planned after a family leaving, and roles changed since the leaving', () => {
  const k = zaehler();
  // head A, partner B, child C since 2020; B is to take over on 01.01.2027, the family leaves on 31.12.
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
  const geplant = hauptmitgliedWechseln(familie, k, mid, 'person:b', '2027-01-01', wer).bestand;
  const weg = austrittErfassen(geplant, k, mid, { austritt: '2026-12-31' }, wer);
  const haupt = (b: Bestand, t: string) =>
    mitgliederliste(b, t)
      .filter((z) => z.mitgliedschaftId === mid && z.rolle === 'haupt')
      .map((z) => z.personId);
  const zahler = (b: Bestand, t: string) => wertAm(b.objekte.get(mid)?.felder.zahlerPersonId, t);
  const hauptUndZahler = (b: Bestand, person: string, ...tage: string[]) => {
    for (const t of tage) expect([t, haupt(b, t), zahler(b, t)]).toEqual([t, [person], person]);
  };
  const zuC = hauptmitgliedWechseln(weg, k, mid, 'person:c', '2026-12-01', wer).bestand;
  const namenAm = (b: Bestand, t: string) =>
    mitgliederliste(b, t)
      .filter((z) => z.aktiv && z.mitgliedschaftId === mid)
      .map((z) => z.personId)
      .sort();

  it('keeps the head chosen since: the planned change does not make a second one', () => {
    const b = austrittZuruecknehmen(zuC, k, mid, wer);
    hauptUndZahler(b, 'person:c', '2026-12-01', '2027-01-01', '2030-01-01');
    const spaeter = austrittErfassen(zuC, k, mid, { austritt: '2027-06-30' }, wer);
    hauptUndZahler(spaeter, 'person:c', '2027-01-01', '2027-06-30');
    hauptUndZahler(austrittZuruecknehmen(spaeter, k, mid, wer), 'person:c', '2030-01-01');
  });

  // recorded for 31.03. first; the head changes, then the leaving moves to a day before that change
  const bisMaerz = austrittErfassen(familie, k, mid, { austritt: '2027-03-31' }, wer);
  const vorgezogen = (b: Bestand) => austrittErfassen(b, k, mid, { austritt: '2026-09-30' }, wer);

  it('keeps a head change recorded since when the leaving moved before it and is undone', () => {
    const b = vorgezogen(
      hauptmitgliedWechseln(bisMaerz, k, mid, 'person:b', '2026-12-01', wer).bestand,
    );
    const offen = austrittZuruecknehmen(b, k, mid, wer);
    hauptUndZahler(offen, a.personId, '2026-11-30');
    hauptUndZahler(offen, 'person:b', '2026-12-01', '2030-01-01');
    const spaeter = austrittErfassen(b, k, mid, { austritt: '2027-06-30' }, wer);
    hauptUndZahler(spaeter, 'person:b', '2026-12-01', '2027-06-30');
    expect(haupt(spaeter, '2027-07-01')).toEqual([]);
    // and once more to an earlier day, after the later one
    const nochmal = austrittZuruecknehmen(vorgezogen(spaeter), k, mid, wer);
    hauptUndZahler(nochmal, 'person:b', '2026-12-01', '2030-01-01');
  });

  it('keeps a head change recorded since also when the first leaving came with the data', () => {
    const ohneProtokoll = { ...bisMaerz, protokoll: [] };
    const geaendert = hauptmitgliedWechseln(
      ohneProtokoll,
      k,
      mid,
      'person:b',
      '2026-12-01',
      wer,
    ).bestand;
    const offen = austrittZuruecknehmen(vorgezogen(geaendert), k, mid, wer);
    hauptUndZahler(offen, 'person:b', '2026-12-01', '2030-01-01');
  });

  it('keeps a leaving of the head recorded since, the same way', () => {
    const geht = hauptmitgliedAustreten(bisMaerz, k, mid, 'person:b', '2026-11-30', wer).bestand;
    const offen = austrittZuruecknehmen(vorgezogen(geht), k, mid, wer);
    hauptUndZahler(offen, 'person:b', '2026-11-30', '2026-12-01', '2030-01-01');
    expect(
      mitgliederliste(offen, '2026-12-01').filter((z) => z.aktiv && z.mitgliedschaftId === mid),
    ).toHaveLength(2);
  });

  it('keeps the head chosen since also after the leaving moved before that choice', () => {
    const b = austrittZuruecknehmen(vorgezogen(zuC), k, mid, wer);
    hauptUndZahler(b, a.personId, '2026-11-30');
    hauptUndZahler(b, 'person:c', '2026-12-01', '2027-01-01', '2030-01-01');
  });

  it('keeps an own end on the leaving day when the list changed and the leaving moved', () => {
    // A leaves on 31.03. on their own, the family is recorded to leave that day; B takes over sooner
    const geht = hauptmitgliedAustreten(familie, k, mid, 'person:b', '2027-03-31', wer).bestand;
    const erfasst = austrittErfassen(geht, k, mid, { austritt: '2027-03-31' }, wer);
    const frueher = hauptmitgliedWechseln(erfasst, k, mid, 'person:b', '2026-12-01', wer).bestand;
    const offen = austrittZuruecknehmen(vorgezogen(frueher), k, mid, wer);
    hauptUndZahler(offen, 'person:b', '2026-12-01', '2030-01-01');
    const namen = mitgliederliste(offen, '2027-04-01').filter(
      (z) => z.aktiv && z.mitgliedschaftId === mid,
    );
    expect(namen.map((z) => z.personId).sort()).toEqual(['person:b', 'person:c']);
  });

  // „x“ is a second entry of the same person; the one in the family is merged into it
  const zusammen = (b: Bestand, entfallend: string) =>
    personenZusammenfuehren(objektAnlegen(b, 'person:x', 'person'), k, 'person:x', entfallend, wer)
      .bestand;

  it('opens the copy of a merged head or dependant again like its source', () => {
    const erfasst = austrittErfassen(familie, k, mid, { austritt: '2026-12-31' }, wer);
    for (const entfallend of [a.personId, 'person:c']) {
      const b = austrittErfassen(
        zusammen(erfasst, entfallend),
        k,
        mid,
        { austritt: '2026-11-30' },
        wer,
      );
      const offen = austrittZuruecknehmen(b, k, mid, wer);
      expect(namenAm(offen, '2030-01-01')).toEqual(
        [a.personId, 'person:b', 'person:c'].map((p) => (p === entfallend ? 'person:x' : p)).sort(),
      );
      expect(haupt(offen, '2030-01-01')).toEqual([
        entfallend === a.personId ? 'person:x' : a.personId,
      ]);
    }
  });

  it('keeps an end of its own of a merged dependant', () => {
    const tid =
      [...familie.objekte.values()].find(
        (o) => o.art === 'teilnahme' && o.bezug.personId === 'person:c',
      )?.id ?? '';
    // removed for the leaving day itself, or for a day after it
    for (const bis of ['2026-12-31', '2027-03-31']) {
      const ohneC = angehoerigenEntfernen(familie, k, tid, bis, wer);
      const erfasst = austrittErfassen(ohneC, k, mid, { austritt: '2026-12-31' }, wer);
      const offen = austrittZuruecknehmen(zusammen(erfasst, 'person:c'), k, mid, wer);
      expect(namenAm(offen, bis)).toContain('person:x');
      expect(namenAm(offen, '2030-01-01')).not.toContain('person:x');
    }
  });

  it('keeps the old head’s leaving when the head who took over with it stays', () => {
    // after the leaving was recorded, A leaves on 01.12. and B takes over: instead of the planned C
    const zuerstC = hauptmitgliedWechseln(familie, k, mid, 'person:c', '2027-01-01', wer).bestand;
    const erfasst = austrittErfassen(zuerstC, k, mid, { austritt: '2026-12-31' }, wer);
    const geht = hauptmitgliedAustreten(erfasst, k, mid, 'person:b', '2026-12-01', wer).bestand;
    const offen = austrittZuruecknehmen(vorgezogen(geht), k, mid, wer);
    hauptUndZahler(offen, a.personId, '2026-11-30');
    hauptUndZahler(offen, 'person:b', '2026-12-01', '2027-01-01', '2030-01-01');
    expect(namenAm(offen, '2026-12-02')).toEqual(['person:b', 'person:c']);
  });

  it('keeps the head chosen last when several changes since the leaving contradict', () => {
    const erfasst = austrittErfassen(familie, k, mid, { austritt: '2026-12-31' }, wer);
    const geht = hauptmitgliedAustreten(erfasst, k, mid, 'person:b', '2026-12-01', wer).bestand;
    const vorher = austrittErfassen(geht, k, mid, { austritt: '2026-11-01' }, wer);
    const zuletzt = hauptmitgliedWechseln(vorher, k, mid, 'person:c', '2026-10-31', wer).bestand;
    hauptUndZahler(
      austrittZuruecknehmen(zuletzt, k, mid, wer),
      'person:c',
      '2026-12-01',
      '2030-01-01',
    );
  });

  it('keeps the planned change when the entry day was corrected since', () => {
    const feld = weg.objekte.get(mid)?.felder.eintritt ?? [];
    const frueh = eintragErsetzen(feld, 0, { wert: '2019-01-01', gueltigAb: '2019-01-01' }, wer);
    const korrigiert = eintrittNachziehen(
      weg,
      aendern(weg, 'frueher', mid, 'eintritt', frueh, wer),
      k,
      mid,
      wer,
    );
    const spaeter = austrittErfassen(korrigiert, k, mid, { austritt: '2027-06-30' }, wer);
    for (const b of [austrittZuruecknehmen(korrigiert, k, mid, wer), spaeter]) {
      hauptUndZahler(b, a.personId, '2019-01-01', '2026-12-31');
      hauptUndZahler(b, 'person:b', '2027-01-01', '2027-06-30');
    }
  });

  it('keeps the old head when the planned one was removed since', () => {
    const tid = [...weg.objekte.values()].find(
      (o) => o.art === 'teilnahme' && o.bezug.personId === 'person:b',
    )?.id;
    const ohne = angehoerigenEntfernen(weg, k, tid ?? '', '2026-11-30', wer);
    const b = austrittZuruecknehmen(ohne, k, mid, wer);
    hauptUndZahler(b, a.personId, '2027-01-01', '2030-01-01');
  });

  it('does not let the old head leave either when the planned successor is gone', () => {
    const geht = hauptmitgliedAustreten(familie, k, mid, 'person:b', '2026-12-31', wer).bestand;
    const erfasst = austrittErfassen(geht, k, mid, { austritt: '2026-11-30' }, wer);
    const tid =
      [...erfasst.objekte.values()].find(
        (o) => o.art === 'teilnahme' && o.bezug.personId === 'person:b',
      )?.id ?? '';
    for (const ohne of [
      angehoerigenEntfernen(erfasst, k, tid, '2026-10-31', wer),
      abtrennen(erfasst, k, tid, '2026-11-01', wer).bestand,
    ]) {
      const offen = austrittZuruecknehmen(ohne, k, mid, wer);
      hauptUndZahler(offen, a.personId, '2026-12-31', '2027-01-01', '2030-01-01');
      const spaeter = austrittErfassen(ohne, k, mid, { austritt: '2027-03-31' }, wer);
      hauptUndZahler(spaeter, a.personId, '2027-01-01', '2027-03-31');
      expect(haupt(spaeter, '2027-04-01')).toEqual([]);
      hauptUndZahler(austrittZuruecknehmen(spaeter, k, mid, wer), a.personId, '2030-01-01');
    }
  });

  it('keeps the old head when a head change recorded since names somebody who left again', () => {
    // while the leaving is noted B becomes head, the leaving moves before that change, then B goes
    const wechsel = hauptmitgliedWechseln(bisMaerz, k, mid, 'person:b', '2026-12-01', wer).bestand;
    const austreten = hauptmitgliedAustreten(
      bisMaerz,
      k,
      mid,
      'person:b',
      '2026-12-31',
      wer,
    ).bestand;
    for (const geaendert of [wechsel, austreten]) {
      const frueher = vorgezogen(geaendert);
      const tid =
        [...frueher.objekte.values()].find(
          (o) => o.art === 'teilnahme' && o.bezug.personId === 'person:b',
        )?.id ?? '';
      for (const ohne of [
        angehoerigenEntfernen(frueher, k, tid, '2026-08-31', wer),
        abtrennen(frueher, k, tid, '2026-09-01', wer).bestand,
      ]) {
        const offen = austrittZuruecknehmen(ohne, k, mid, wer);
        hauptUndZahler(offen, a.personId, '2026-11-30', '2026-12-01', '2027-01-01', '2030-01-01');
        const spaeter = austrittErfassen(ohne, k, mid, { austritt: '2027-06-30' }, wer);
        hauptUndZahler(spaeter, a.personId, '2026-12-01', '2027-01-01', '2027-06-30');
        expect(haupt(spaeter, '2027-07-01')).toEqual([]);
      }
    }
  });

  it('does not bring the dropped end of the old head back after a later change', () => {
    // A was to leave on 31.12. and B to take over; B is removed, the family leaves after that day
    const geht = hauptmitgliedAustreten(familie, k, mid, 'person:b', '2026-12-31', wer).bestand;
    const erfasst = austrittErfassen(geht, k, mid, { austritt: '2026-11-30' }, wer);
    const tid =
      [...erfasst.objekte.values()].find(
        (o) => o.art === 'teilnahme' && o.bezug.personId === 'person:b',
      )?.id ?? '';
    const ohne = angehoerigenEntfernen(erfasst, k, tid, '2026-10-31', wer);
    const spaeter = austrittErfassen(ohne, k, mid, { austritt: '2027-06-30' }, wer);

    // a head change since: C takes over from A
    const zuC = hauptmitgliedWechseln(spaeter, k, mid, 'person:c', '2027-03-01', wer).bestand;
    const offen = austrittZuruecknehmen(zuC, k, mid, wer);
    hauptUndZahler(offen, a.personId, '2027-01-01', '2027-02-28');
    hauptUndZahler(offen, 'person:c', '2027-03-01', '2030-01-01');
    const nochSpaeter = austrittErfassen(zuC, k, mid, { austritt: '2027-12-31' }, wer);
    hauptUndZahler(nochSpaeter, a.personId, '2027-01-01', '2027-02-28');
    hauptUndZahler(nochSpaeter, 'person:c', '2027-03-01', '2027-12-31');
    expect(haupt(nochSpaeter, '2028-01-01')).toEqual([]);

    // the entry day corrected since
    const feld = spaeter.objekte.get(mid)?.felder.eintritt ?? [];
    const frueh = eintragErsetzen(feld, 0, { wert: '2019-06-01', gueltigAb: '2019-06-01' }, wer);
    const korrigiert = eintrittNachziehen(
      spaeter,
      aendern(spaeter, 'frueher2', mid, 'eintritt', frueh, wer),
      k,
      mid,
      wer,
    );
    hauptUndZahler(
      austrittZuruecknehmen(korrigiert, k, mid, wer),
      a.personId,
      '2019-06-01',
      '2027-01-01',
      '2030-01-01',
    );
    const danach = austrittErfassen(korrigiert, k, mid, { austritt: '2027-12-31' }, wer);
    hauptUndZahler(danach, a.personId, '2027-01-01', '2027-12-31');
  });

  it('keeps the payer entry of a merged head when head changes contradict', () => {
    // B planned for 01.04.; after the leaving was recorded, C takes over on 31.12. and is merged
    const zuB = hauptmitgliedWechseln(familie, k, mid, 'person:b', '2027-04-01', wer).bestand;
    const erfasst = austrittErfassen(zuB, k, mid, { austritt: '2027-03-31' }, wer);
    const geht = hauptmitgliedAustreten(erfasst, k, mid, 'person:c', '2026-12-31', wer).bestand;
    let r = zusammen(geht, 'person:c');
    r = austrittErfassen(r, k, mid, { austritt: '2026-12-01' }, wer);
    r = austrittErfassen(r, k, mid, { austritt: '2027-01-01' }, wer);
    for (const b of [r, austrittZuruecknehmen(r, k, mid, wer)]) {
      expect(haupt(b, '2027-01-01')).toEqual(['person:x']);
      expect(zahler(b, '2026-12-30')).toBe(a.personId);
      // the payer entry still names the merged entry, as before the changes of the leaving day
      expect(zahler(b, '2027-01-01')).toBe('person:c');
    }
  });

  it('keeps no payer of a dropped head change who is not in the family then', () => {
    const entfernt = (b: Bestand) => {
      const tid = [...b.objekte.values()].find(
        (o) => o.art === 'teilnahme' && o.bezug.personId === 'person:b',
      )?.id;
      return angehoerigenEntfernen(b, k, tid ?? '', '2026-08-31', wer);
    };
    // A was to leave on 30.11. and B to take over, then the same for an earlier day
    const geht = hauptmitgliedAustreten(familie, k, mid, 'person:b', '2026-11-30', wer).bestand;
    const frueher = hauptmitgliedAustreten(geht, k, mid, 'person:b', '2026-11-01', wer).bestand;
    const erfasst = austrittErfassen(frueher, k, mid, { austritt: '2026-10-31' }, wer);
    const offen = austrittZuruecknehmen(entfernt(erfasst), k, mid, wer);
    hauptUndZahler(offen, a.personId, '2026-11-01', '2026-11-30', '2027-01-01', '2030-01-01');

    // B planned for 01.01.; after the leaving was recorded, C takes over from 01.11.
    const vorher = austrittErfassen(geplant, k, mid, { austritt: '2026-12-01' }, wer);
    const anC = hauptmitgliedWechseln(vorher, k, mid, 'person:c', '2026-11-01', wer).bestand;
    const ohne = entfernt(anC);
    const zurueck = austrittZuruecknehmen(ohne, k, mid, wer);
    hauptUndZahler(zurueck, 'person:c', '2026-11-01', '2027-01-01', '2030-01-01');
    const spaeter = austrittErfassen(ohne, k, mid, { austritt: '2027-06-30' }, wer);
    hauptUndZahler(spaeter, 'person:c', '2027-01-01', '2027-06-30');

    // a payer planned by hand who is still in the family then stays
    const liste = vorher.objekte.get(mid)?.felder.zahlerPersonId ?? [];
    const vonHand = neuerWertAb(liste, 'person:c', '2027-02-01', wer);
    const mitC = aendern(vorher, 'zahlt', mid, 'zahlerPersonId', vonHand, wer);
    expect(zahler(austrittZuruecknehmen(mitC, k, mid, wer), '2027-02-01')).toBe('person:c');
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
    for (const b of [
      austrittZuruecknehmen(a, k, mid, wer),
      austrittErfassen(a, k, mid, { austritt: '2027-12-31' }, wer),
    ]) {
      expect(rolle(b, '2027-06-01')).toBeNull();
      expect(
        b.objekte.get(teilnahme ?? '')?.felder.rolle?.every((e) => e.gueltigBis !== undefined),
      ).toBe(true);
    }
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
