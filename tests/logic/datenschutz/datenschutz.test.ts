import { describe, expect, it } from 'vitest';
import { geburtstageImZeitraum, STANDARDREGELN } from '../../../src/logic/ansichten/geburtstage';
import { mitgliederliste } from '../../../src/logic/ansichten/mitgliederliste';
import { auskunftErstellen, ibanMaskieren } from '../../../src/logic/datenschutz/auskunft';
import {
  einwilligungErteilen,
  einwilligungenVon,
  einwilligungsListe,
  einwilligungWiderrufen,
  hatEinwilligung,
  ZWECK_GEBURTSTAG,
} from '../../../src/logic/datenschutz/einwilligungen';
import {
  ANONYM,
  loeschkandidaten,
  personAnonymisieren,
  tagPlusJahre,
} from '../../../src/logic/datenschutz/loeschen';
import { aendern, BestandFehler, objektAnlegen } from '../../../src/logic/modell/bestand';
import { wertAm } from '../../../src/logic/modell/eintraege';
import type { Bestand, Eintrag } from '../../../src/logic/modell/typen';
import { standLesen, standText } from '../../../src/logic/speicher/vereinsstand';
import { beispielAbbildung } from '../speicher/beispielstand';

const abbildungVorlage = beispielAbbildung();
const { bestand } = abbildungVorlage;
const wer = { am: '2026-11-19T10:00:00', von: 'anna', geraet: 'pc' };
const zaehler = () => {
  let n = 0;
  return () => `d${++n}`;
};
const e = (wert: string): Eintrag => ({ wert, erfasstAm: '2026-01-01T00:00:00', quelle: 'app' });

/** A tiny stock: one person with one object of every kind, membership ended on `austritt`. */
function klein(austritt: string | null, geburt = '1950-05-05'): Bestand {
  let b: Bestand = { objekte: new Map(), protokoll: [] };
  let n = 0;
  const setze = (id: string, feld: string, wert: string) => {
    b = aendern(b, `x${++n}`, id, feld, [e(wert)], wer);
  };
  b = objektAnlegen(b, 'person:1', 'person', { spgMitgliedId: '1' });
  setze('person:1', 'nachname', 'Muster');
  setze('person:1', 'vorname', 'Max');
  setze('person:1', 'geburtsdatum', geburt);
  b = objektAnlegen(b, 'mitgliedschaft:1', 'mitgliedschaft');
  setze('mitgliedschaft:1', 'mitgliedsnummer', '1');
  setze('mitgliedschaft:1', 'eintritt', '2000-01-01');
  if (austritt) setze('mitgliedschaft:1', 'austritt', austritt);
  setze('mitgliedschaft:1', 'zahlerPersonId', 'person:1');
  b = objektAnlegen(b, 'teilnahme:1', 'teilnahme', {
    personId: 'person:1',
    mitgliedschaftId: 'mitgliedschaft:1',
  });
  setze('teilnahme:1', 'rolle', 'haupt');
  b = objektAnlegen(b, 'anschrift:1', 'anschrift', { personId: 'person:1', art: 'haupt' });
  setze('anschrift:1', 'strasse', 'Weg');
  b = objektAnlegen(b, 'kontakt:1', 'kontakt', { personId: 'person:1', art: 'email' });
  setze('kontakt:1', 'wert', 'max@example.org');
  b = objektAnlegen(b, 'bank:1', 'bankverbindung', { personId: 'person:1' });
  setze('bank:1', 'iban', 'DE89370400440532013000');
  b = objektAnlegen(b, 'mandat:1', 'mandat', {
    bankverbindungId: 'bank:1',
    mitgliedschaftId: 'mitgliedschaft:1',
  });
  setze('mandat:1', 'referenz', 'M-1');
  b = objektAnlegen(b, 'buchung:1', 'kontobuchung', { mitgliedschaftId: 'mitgliedschaft:1' });
  setze('buchung:1', 'text', 'Beitrag 2020');
  b = objektAnlegen(b, 'ehrung:1', 'ehrung', { personId: 'person:1' });
  setze('ehrung:1', 'bezeichnung', 'Silberne Nadel');
  b = objektAnlegen(b, 'dok:1', 'dokument', { personId: 'person:1' });
  setze('dok:1', 'name', 'Beitrittserklaerung.pdf');
  b = objektAnlegen(b, 'bart:1', 'beitragsart');
  setze('bart:1', 'bezeichnung', 'Vollmitglied');
  b = objektAnlegen(b, 'zu:1', 'beitragszuordnung', {
    mitgliedschaftId: 'mitgliedschaft:1',
    beitragsartId: 'bart:1',
  });
  setze('zu:1', 'seit', '2000-01-01');
  return b;
}

describe('Einwilligungen', () => {
  it('apply from the day given, end the day before the revocation', () => {
    const b0 = klein(null);
    const n = zaehler();
    const { bestand: b1, id } = einwilligungErteilen(
      b0,
      n,
      'person:1',
      ZWECK_GEBURTSTAG,
      '2026-01-10',
      wer,
      'Formular 3',
    );
    expect(hatEinwilligung(b1, 'person:1', ZWECK_GEBURTSTAG, '2026-01-09')).toBe(false);
    expect(hatEinwilligung(b1, 'person:1', ZWECK_GEBURTSTAG, '2026-06-01')).toBe(true);
    const b2 = einwilligungWiderrufen(b1, n, id, '2026-07-01', wer, 'per E-Mail');
    expect(hatEinwilligung(b2, 'person:1', ZWECK_GEBURTSTAG, '2026-06-30')).toBe(true);
    expect(hatEinwilligung(b2, 'person:1', ZWECK_GEBURTSTAG, '2026-07-01')).toBe(false);
    const [s] = einwilligungenVon(b2, 'person:1', '2026-08-01');
    expect(s).toMatchObject({ erteiltAm: '2026-01-10', widerrufenAm: '2026-07-01', gilt: false });
    expect(s?.nachweis).toBe('per E-Mail');
    // the log holds the field before and after
    const a = b2.protokoll.filter((x) => x.objektId === id && x.feld === 'erteilt');
    expect(a).toHaveLength(2);
    expect(a[1]?.vorher[0]?.gueltigBis).toBeUndefined();
    expect(a[1]?.nachher[0]?.gueltigBis).toBe('2026-06-30');
    // a new consent after the revocation is allowed
    const b3 = einwilligungErteilen(b2, n, 'person:1', ZWECK_GEBURTSTAG, '2026-09-01', wer).bestand;
    expect(hatEinwilligung(b3, 'person:1', ZWECK_GEBURTSTAG, '2026-09-02')).toBe(true);
    const liste = einwilligungsListe(b3, '2026-09-02', ZWECK_GEBURTSTAG);
    expect(liste).toHaveLength(1);
    expect(liste[0]?.einwilligungen).toHaveLength(2);
  });

  it('refuses bad input', () => {
    const b = klein(null);
    const n = zaehler();
    expect(() => einwilligungErteilen(b, n, 'person:1', 'quatsch', '2026-01-01', wer)).toThrow(
      BestandFehler,
    );
    expect(() => einwilligungErteilen(b, n, 'person:1', 'fotos', '2026-02-30', wer)).toThrow(
      BestandFehler,
    );
    expect(() =>
      einwilligungErteilen(b, n, 'mitgliedschaft:1', 'fotos', '2026-01-01', wer),
    ).toThrow(BestandFehler);
    const { bestand: b1, id } = einwilligungErteilen(b, n, 'person:1', 'fotos', '2026-01-01', wer);
    expect(() => einwilligungErteilen(b1, n, 'person:1', 'fotos', '2026-03-01', wer)).toThrow(
      /gültige/,
    );
    // NEU-G: a revocation on the day it was given is taken; the consent never applied
    const gleichTag = einwilligungWiderrufen(b1, n, id, '2026-01-01', wer);
    expect(hatEinwilligung(gleichTag, 'person:1', 'fotos', '2026-01-01')).toBe(false);
    expect(einwilligungenVon(gleichTag, 'person:1', '2026-01-01')[0]?.erteiltAm).toBe('2026-01-01');
    expect(() => einwilligungWiderrufen(gleichTag, n, id, '2026-01-01', wer)).toThrow(
      /schon widerrufen/,
    );
    // and a new consent for the purpose can be given afterwards
    expect(() =>
      einwilligungErteilen(gleichTag, n, 'person:1', 'fotos', '2026-01-02', wer),
    ).not.toThrow();
    const b2 = einwilligungWiderrufen(b1, n, id, '2026-01-02', wer);
    expect(() => einwilligungWiderrufen(b2, n, id, '2026-02-01', wer)).toThrow(/schon widerrufen/);
  });

  it('survives storing and reading the stock', () => {
    const b = einwilligungErteilen(
      klein(null),
      zaehler(),
      'person:1',
      'fotos',
      '2026-01-01',
      wer,
    ).bestand;
    const text = standText({
      datei: 'x',
      sicherungAm: '2026-11-01T09:30:00',
      uebernommenAm: '2026-11-19T10:00:00',
      abbildung: { ...abbildungVorlage, bestand: b },
    } as never);
    const zurueck = standLesen(text);
    expect(hatEinwilligung(zurueck.abbildung.bestand, 'person:1', 'fotos', '2026-02-01')).toBe(
      true,
    );
  });

  it('birthday list: names only persons with a valid consent for the club magazine', () => {
    const b0 = klein(null, '1956-03-10'); // turns 70 on 2026-03-10: rule „70 und 75“ = vereinsheft
    const neu = zaehler();
    const eintrag = (b: Bestand, jetzt: string) =>
      geburtstageImZeitraum(b, '2026-03-01', '2026-03-31', STANDARDREGELN, jetzt).eintraege[0];
    const mitAb = (ab: string) =>
      einwilligungErteilen(b0, neu, 'person:1', ZWECK_GEBURTSTAG, ab, wer);
    expect(eintrag(b0, '2026-03-01')).toMatchObject({ aktion: 'keine', ohneEinwilligung: true });
    const { bestand: b1, id } = mitAb('2026-01-01');
    expect(eintrag(b1, '2026-03-01')?.aktion).toBe('vereinsheft');
    expect(eintrag(b1, '2026-03-01')?.ohneEinwilligung).toBeUndefined();
    // consent given only after the birthday does not count
    expect(eintrag(mitAb('2026-03-11').bestand, '2026-03-20')?.aktion).toBe('keine');
    // withdrawn after the birthday: counted until then, not any more today
    const b2 = einwilligungWiderrufen(b1, neu, id, '2026-03-15', wer);
    expect(eintrag(b2, '2026-03-12')?.aktion).toBe('vereinsheft');
    expect(eintrag(b2, '2026-03-20')).toMatchObject({ aktion: 'keine', ohneEinwilligung: true });
    // withdrawn before a birthday still to come
    const b3 = einwilligungWiderrufen(b1, neu, id, '2026-03-05', wer);
    expect(eintrag(b3, '2026-03-01')?.aktion).toBe('keine');
  });
});

describe('Auskunft', () => {
  it('has every kind of object of the person, in text and JSON', () => {
    let b = klein(null);
    b = einwilligungErteilen(b, zaehler(), 'person:1', 'fotos', '2026-01-01', wer).bestand;
    const a = auskunftErstellen(b, 'person:1', '2026-11-19');
    const d = a.daten;
    expect(d.person.felder.map((f) => f.feld)).toContain('nachname');
    for (const liste of [
      d.anschriften,
      d.kontakte,
      d.bankverbindungen,
      d.mandate,
      d.mitgliedschaften,
      d.teilnahmen,
      d.beitragszuordnungen,
      d.kontobuchungen,
      d.ehrungen,
      d.dokumente,
      d.einwilligungen,
    ])
      expect(liste).toHaveLength(1);
    expect(d.verlauf.length).toBeGreaterThan(10);
    for (const s of [
      'Muster',
      'Max',
      '1950-05-05',
      'Weg',
      'max@example.org',
      'DE89370400440532013000',
      'M-1',
      'Beitrag 2020',
      'Silberne Nadel',
      'Beitrittserklaerung.pdf',
      'Vollmitglied',
      'Fotos',
    ])
      expect(a.text).toContain(s);
    expect(JSON.parse(a.json).format).toBe('bv-auskunft:1');
    expect(a.dateiname).toBe('auskunft-2026-11-19.json');
  });

  it('masks the IBAN everywhere when asked, also in the history', () => {
    let b = klein(null);
    b = aendern(b, 'neu', 'bank:1', 'iban', [e('DE02120300000000202051')], wer);
    const voll = auskunftErstellen(b, 'person:1', '2026-11-19');
    expect(voll.json).toContain('DE89370400440532013000');
    const maske = auskunftErstellen(b, 'person:1', '2026-11-19', { ibanMaskieren: true });
    for (const roh of ['DE89370400440532013000', 'DE02120300000000202051']) {
      expect(maske.text).not.toContain(roh);
      expect(maske.json).not.toContain(roh);
    }
    expect(maske.text).toContain('DE02**************2051');
    expect(ibanMaskieren('DE89 3704 0044 0532 0130 00')).toBe('DE89**************3000');
    expect(ibanMaskieren('ABC')).toBe('***');
  });

  it('works on the example club and refuses a non-person', () => {
    const z = mitgliederliste(bestand, '2026-11-19').find((x) => x.aktiv);
    if (!z) throw new Error('no active member');
    const a = auskunftErstellen(bestand, z.personId, '2026-11-19');
    expect(a.text).toContain(z.nachname);
    expect(() => auskunftErstellen(bestand, z.mitgliedschaftId, '2026-11-19')).toThrow(
      BestandFehler,
    );
  });
});

describe('Löschkonzept', () => {
  it('year arithmetic keeps 29 February valid', () => {
    expect(tagPlusJahre('2016-02-29', 10)).toBe('2026-02-28');
    expect(tagPlusJahre('2016-02-29', 8)).toBe('2024-02-29');
  });

  it('candidates: left more than the period ago', () => {
    const b = klein('2016-06-30');
    expect(loeschkandidaten(b, '2026-06-30')).toEqual([]); // exactly 10 years: not yet
    const c = loeschkandidaten(b, '2026-07-01');
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({
      personId: 'person:1',
      name: 'Max Muster',
      letzterAustritt: '2016-06-30',
    });
    expect(loeschkandidaten(b, '2020-01-01', 3)).toHaveLength(1);
    expect(loeschkandidaten(b, '2020-01-01')).toHaveLength(0);
    expect(loeschkandidaten(klein(null), '2060-01-01')).toEqual([]); // never left
    expect(() => loeschkandidaten(b, '2026-07-01', -1)).toThrow(BestandFehler);
    expect(() => loeschkandidaten(b, '2026-07-01', 1.5)).toThrow(BestandFehler);
  });

  it('anonymises personal fields, keeps membership data, logs everything', () => {
    const b = klein('2010-01-01');
    const n = zaehler();
    const r = personAnonymisieren(b, n, 'person:1', wer);
    const tag = '2026-11-19';
    const w = (id: string, f: string) => wertAm(r.bestand.objekte.get(id)?.felder[f], tag);
    expect(w('person:1', 'nachname')).toBe(ANONYM);
    expect(w('person:1', 'vorname')).toBeNull();
    expect(w('person:1', 'geburtsdatum')).toBeNull();
    expect(w('anschrift:1', 'strasse')).toBeNull();
    expect(w('kontakt:1', 'wert')).toBeNull();
    expect(w('bank:1', 'iban')).toBeNull();
    expect(w('dok:1', 'name')).toBeNull();
    expect(w('mitgliedschaft:1', 'mitgliedsnummer')).toBe('1');
    expect(w('ehrung:1', 'bezeichnung')).toBe('Silberne Nadel');
    expect(w('person:1', 'anonymisiertAm')).toBe(tag);
    // nothing removed: old values are still in the entry lists and the log
    expect(r.bestand.objekte.get('person:1')?.felder.vorname?.[0]?.wert).toBe('Max');
    expect(r.bestand.protokoll.some((a) => a.vorher[0]?.wert === 'Max')).toBe(true);
    expect(r.felder).toBeGreaterThanOrEqual(7);
    expect(r.hinweise.join(' ')).toContain('Änderungsprotokoll');
    // no longer a candidate, cannot be done twice
    expect(loeschkandidaten(r.bestand, '2026-11-19')).toEqual([]);
    expect(() => personAnonymisieren(r.bestand, n, 'person:1', wer)).toThrow(/schon anonymisiert/);
  });

  it('refuses an active member and a non-person', () => {
    expect(() => personAnonymisieren(klein(null), zaehler(), 'person:1', wer)).toThrow(
      /noch Mitglied/,
    );
    expect(() => personAnonymisieren(klein(null), zaehler(), 'bank:1', wer)).toThrow(BestandFehler);
  });
});
