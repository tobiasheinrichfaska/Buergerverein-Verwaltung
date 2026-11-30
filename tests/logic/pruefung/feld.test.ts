import { describe, expect, it } from 'vitest';
import { wertAm } from '../../../src/logic/modell/eintraege';
import type { Bestand, Eintrag, Objekt } from '../../../src/logic/modell/typen';
import { bestandPruefen, feldPruefen } from '../../../src/logic/pruefung/feld';
import { pruefHinweis } from '../../../src/ui/pruefung';
import { beispielAbbildung } from '../speicher/beispielstand';

const tag = '2026-11-19';

describe('feldPruefen', () => {
  it('assigns the checks to the fields of the data model', () => {
    expect(feldPruefen('bankverbindung', 'iban', 'DE89 3704 0044 0532 0130 00')?.ok).toBe(true);
    expect(feldPruefen('bankverbindung', 'iban', 'DE00')?.ok).toBe(false);
    expect(feldPruefen('bankverbindung', 'bic', 'TESTDEFF')?.ok).toBe(true);
    expect(feldPruefen('anschrift', 'plz', '7613')?.ok).toBe(false);
    expect(feldPruefen('anschrift', 'plz', '1012 AB', { land: 'NL' })?.ok).toBe(true);
    expect(feldPruefen('person', 'geburtsdatum', '2999-01-01', { tag })?.ok).toBe(false);
    expect(feldPruefen('mandat', 'datum', '2999-01-01', { tag })?.ok).toBe(false);
    expect(feldPruefen('mandat', 'referenz', 'MV 1')?.ok).toBe(false);
    expect(feldPruefen('verein', 'glaeubigerId', 'DE98ZZZ09999999999')?.ok).toBe(true);
    expect(feldPruefen('mitgliedschaft', 'austritt', '2027-06-30', { tag })?.ok).toBe(true);
  });
  it('picks the check of a contact by its kind', () => {
    expect(feldPruefen('kontakt', 'wert', 'a@b.de', { kontaktart: 'email' })?.ok).toBe(true);
    expect(feldPruefen('kontakt', 'wert', 'a@b.de', { kontaktart: 'mobil' })?.ok).toBe(false);
    expect(feldPruefen('kontakt', 'wert', '0170 123456', { kontaktart: 'mobil' })?.ok).toBe(true);
    expect(
      feldPruefen('kontakt', 'wert', 'http://x.de', { kontaktart: 'homepage' }),
    ).toBeUndefined();
    expect(feldPruefen('kontakt', 'wert', 'x')).toBeUndefined();
  });
  it('has no check for free text and never reports an empty value', () => {
    expect(feldPruefen('person', 'nachname', 'Müller')).toBeUndefined();
    expect(feldPruefen('bankverbindung', 'iban', '  ')).toBeUndefined();
  });
});

describe('pruefHinweis (UI helper)', () => {
  it('gives a text for a wrong value or a note, else nothing', () => {
    expect(pruefHinweis('bankverbindung', 'iban', 'DE89370400440532013001')).toMatch(/Prüfziffer/);
    expect(pruefHinweis('kontakt', 'wert', 'ä@beispiel.de', { kontaktart: 'email' })).toMatch(
      /Umlaute/,
    );
    expect(pruefHinweis('bankverbindung', 'iban', 'DE89 3704 0044 0532 0130 00')).toBeUndefined();
    expect(pruefHinweis('person', 'nachname', 'x')).toBeUndefined();
    expect(pruefHinweis('anschrift', 'plz', '')).toBeUndefined();
  });
});

// ---------------------------------------------------------------- the stock

const { bestand } = beispielAbbildung();

describe('bestandPruefen on the example backup (beispiel-a-standard)', () => {
  const funde = bestandPruefen(bestand, tag);
  const nach = (art: string, feld: string) =>
    funde.filter((f) => f.objektart === art && f.feld === feld);

  it('documents the findings: 15 notes, no error', () => {
    expect(funde).toHaveLength(15);
    expect(funde.filter((f) => f.art === 'fehler')).toHaveLength(0);
    expect(funde.filter((f) => f.art === 'hinweis')).toHaveLength(15);
  });
  // browser finding 2: the club's own (invented) IBAN now passes the check digit
  it('the club’s own invented IBAN gives no finding', () => {
    expect(nach('verein', 'iban')).toEqual([]);
  });
  it('a club IBAN with a wrong check digit is still found', () => {
    const verein = bestand.objekte.get('verein');
    if (!verein) throw new Error('kein Verein');
    const falsch = {
      ...bestand,
      objekte: new Map(bestand.objekte).set('verein', {
        ...verein,
        felder: {
          ...verein.felder,
          iban: [
            {
              wert: 'DE02999999990000012345',
              erfasstAm: '2026-11-01T09:30:00',
              quelle: 'app' as const,
            },
          ],
        },
      }),
    };
    expect(bestandPruefen(falsch, tag).filter((f) => f.objektart === 'verein')).toEqual([
      expect.objectContaining({
        objektId: 'verein',
        art: 'fehler',
        meldung: 'IBAN: Die IBAN stimmt nicht (Prüfziffer). Bitte noch einmal vergleichen.',
      }),
    ]);
  });
  it('13 e-mail addresses with umlauts, e.g. of person 0000001011', () => {
    const mails = nach('kontakt', 'wert');
    expect(mails).toHaveLength(13);
    expect(mails.every((f) => f.art === 'hinweis' && f.meldung.startsWith('E-Mail: '))).toBe(true);
    expect(mails.map((f) => f.objektId)).toContain('kontakt:5:0000001011');
  });
  it('2 memberships without an entry day (0000000501, 0000000502): notes', () => {
    expect(nach('mitgliedschaft', 'eintritt').map((f) => f.objektId)).toEqual([
      'mitgliedschaft:0000000501',
      'mitgliedschaft:0000000502',
    ]);
  });
  it('finds nothing in the 97 bank details, 160 addresses, mandates and birth dates', () => {
    for (const art of ['bankverbindung', 'anschrift', 'mandat', 'person'])
      expect(funde.filter((f) => f.objektart === art)).toEqual([]);
  });
  it('is read-only: the stock is not changed', () => {
    const vorher = bestand.protokoll.length;
    bestandPruefen(bestand, tag);
    expect(bestand.protokoll).toHaveLength(vorher);
  });
});

describe('bestandPruefen with made-up faults', () => {
  const eintrag = (wert: Eintrag['wert'], extra: Partial<Eintrag> = {}): Eintrag => ({
    wert,
    erfasstAm: '2026-11-19T10:00:00',
    quelle: 'app',
    ...extra,
  });
  const objekt = (
    id: string,
    art: Objekt['art'],
    felder: Record<string, Eintrag['wert']>,
    bezug: Record<string, string> = {},
  ): Objekt => ({
    id,
    art,
    bezug,
    felder: Object.fromEntries(Object.entries(felder).map(([k, v]) => [k, [eintrag(v)]])),
  });
  const bestandMit = (...objekte: Objekt[]): Bestand => ({
    objekte: new Map(objekte.map((o) => [o.id, o])),
    protokoll: [],
  });

  it('finds wrong values, duplicates, missing required fields and exit before entry', () => {
    const b = bestandMit(
      objekt('b1', 'bankverbindung', { iban: 'DE89370400440532013000', bic: 'TESTATWW' }),
      objekt('b2', 'bankverbindung', { iban: '' }),
      objekt('m1', 'mandat', { referenz: 'MV-1', datum: '2999-01-01' }),
      objekt('m2', 'mandat', { referenz: 'MV-1', datum: '2020-01-01' }),
      objekt('ms', 'mitgliedschaft', {
        mitgliedsnummer: '1',
        eintritt: '2020-05-01',
        austritt: '2019-01-01',
      }),
      objekt('p', 'person', { art: 'natuerlich', nachname: ' ', geburtsdatum: '1990-02-30' }),
      objekt('a', 'anschrift', { plz: '123', land: '' }),
      objekt('k', 'kontakt', { wert: 'keine mail' }, { art: 'email' }),
    );
    const funde = bestandPruefen(b, tag);
    const set = new Set(funde.map((f) => `${f.objektId}/${f.feld}/${f.art}`));
    expect(set).toEqual(
      new Set([
        'b1/bic/hinweis',
        'b2/iban/fehler',
        'm1/datum/fehler',
        'm1/referenz/fehler',
        'm2/referenz/fehler',
        'ms/austritt/fehler',
        'p/nachname/fehler',
        'p/geburtsdatum/fehler',
        'a/plz/fehler',
        'k/wert/fehler',
      ]),
    );
    expect(funde.find((f) => f.objektId === 'k')?.meldung).toMatch(/^E-Mail: /);
    expect(funde).toHaveLength(10);
  });

  it('checks the value that applies on the day, not an old or future one', () => {
    const o: Objekt = {
      id: 'k',
      art: 'kontakt',
      bezug: { art: 'email' },
      felder: {
        wert: [
          eintrag('kaputt', { gueltigBis: '2020-12-31' }),
          eintrag('a@b.de', { gueltigAb: '2021-01-01' }),
        ],
      },
    };
    expect(wertAm(o.felder.wert, tag)).toBe('a@b.de');
    expect(bestandPruefen(bestandMit(o), tag)).toEqual([]);
    expect(bestandPruefen(bestandMit(o), '2020-06-01')).toHaveLength(1);
  });
});
