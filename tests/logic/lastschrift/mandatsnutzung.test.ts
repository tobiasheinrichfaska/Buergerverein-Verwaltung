// Owner decisions 2026-11-28 on mandates: GLD-14 (decision 11, use = real direct debits only), GLD-12
// (decision 10, a partner account carries the entered holder), GLD-5/GLD-7 (decisions 8 and 9: end a mandate,
// the mark of a returned debit).
import { describe, expect, it } from 'vitest';
import { mandateListe } from '../../../src/logic/ansichten/mandate';
import { seiteVon } from '../../../src/logic/abgleich/seiten';
import { einziehbarAm, einzugAusBestand } from '../../../src/logic/lastschrift/einzug';
import { vorabankuendigungenErzeugen } from '../../../src/logic/lastschrift/vorabankuendigung';
import { BestandFehler } from '../../../src/logic/modell/bestand';
import { mandatBeenden, ruecklastschriftMarkeAufheben } from '../../../src/logic/modell/mandat';
import type { Bestand, Feld, Objekt } from '../../../src/logic/modell/typen';
import { IBAN_A } from 'sepa-lastschrift/testhilfen';
import { beispielAbbildung } from '../speicher/beispielstand';

const { bestand } = beispielAbbildung();
const tag = '2026-11-19';
const glaeubiger = { name: 'Beispielverein', iban: IBAN_A, glaeubigerId: 'DE98ZZZ09999999999' };
const wer = { am: '2026-11-19T10:00:00', von: 'tester' };
const eintrag = (wert: string | null): Feld => [
  { wert, erfasstAm: '2026-11-01T09:30:00', quelle: 'app' },
];
let n = 0;
const neu = () => `mn${++n}`;

function mit(b: Bestand, id: string, felder: Record<string, Feld>): Bestand {
  const o = b.objekte.get(id);
  if (!o) throw new Error(`kein Objekt ${id}`);
  return {
    ...b,
    objekte: new Map(b.objekte).set(id, { ...o, felder: { ...o.felder, ...felder } }),
  };
}
const lauf = (b: Bestand = bestand) => einzugAusBestand(b, tag, { glaeubiger });

const erste = lauf().zeilen[0];
if (!erste) throw new Error('keine Zeile');
const mid = erste.mitgliedschaftId;
const mandatId = erste.mandatId;
const bankId = String((bestand.objekte.get(mandatId) as Objekt).bezug.bankverbindungId);
const grundVon = (b: Bestand) =>
  lauf(b).ausgeschlossen.find((a) => a.mitgliedschaftId === mid)?.grund;

/** A booking of the membership (tests only). */
const buchung = (b: Bestand, id: string, art: string, datum: string, cent: number): Bestand => ({
  ...b,
  objekte: new Map(b.objekte).set(id, {
    id,
    art: 'kontobuchung',
    bezug: { mitgliedschaftId: mid },
    felder: {
      art: eintrag(art),
      datum: eintrag(datum),
      betragCent: [{ wert: cent, erfasstAm: wer.am, quelle: 'app' }],
    },
  }),
});

describe('GLD-14: only real direct debits keep a mandate alive', () => {
  // an explicitly expired mandate: old mandate day and no direct debit delivered by the import
  const alt = mit(bestand, mandatId, {
    datum: eintrag('2020-01-01'),
    letzteLastschrift: eintrag(null),
  });

  it('the constructed mandate is expired without any use', () => {
    expect(grundVon(alt)).toBe('MANDAT_VERFALLEN');
  });

  it('a transfer of the member does not renew an old mandate (before: it did)', () => {
    const b = buchung(alt, 'buchung:test:ueberweisung', 'zahlung', '2026-10-01', 100);
    expect(grundVon(b)).toBe('MANDAT_VERFALLEN');
    expect(mandateListe(b, tag).find((z) => z.mandatId === mandatId)?.status).toBe('verfallen');
  });

  it('the last direct debit an import delivers (`letzteLastschrift`) renews it', () => {
    const b = mit(alt, mandatId, { letzteLastschrift: eintrag('2025-06-01') });
    expect(lauf(b).zeilen.some((z) => z.mitgliedschaftId === mid)).toBe(true);
    expect(mandateListe(b, tag).find((z) => z.mandatId === mandatId)?.letzteNutzung).toBe(
      '2025-06-01',
    );
  });
});

describe('GLD-12: the name on a partner account', () => {
  it('an account of the partner carries the holder entered at the bank account (before: the member)', () => {
    const b = mit(bestand, bankId, {
      lautetAuf: eintrag('Partner'),
      kontoinhaberName: eintrag('Paul Partner'),
    });
    const z = lauf(b).zeilen.find((x) => x.mitgliedschaftId === mid);
    expect(z?.posten.schuldnerName).toBe('Paul Partner');
    // the advance notice greets the same person
    const vorab = vorabankuendigungenErzeugen(lauf(b), {
      heute: tag,
      vorlaufTage: 5,
      ausfuehrung: '2026-11-20',
    });
    expect(vorab.eintraege.find((v) => v.mitgliedsnummer === z?.mitgliedsnummer)?.name).toBe(
      'Paul Partner',
    );
  });

  it('without an entered holder it is not collected', () => {
    const b = mit(bestand, bankId, { lautetAuf: eintrag('Partner') });
    expect(grundVon(b)).toBe('SCHULDNER_NAME_FEHLT');
  });

  it('without an entered holder it cannot be collected, so it is dunned', () => {
    const b = mit(bestand, bankId, { lautetAuf: eintrag('anderer') });
    expect(grundVon(b)).toBe('SCHULDNER_NAME_FEHLT');
    expect(einziehbarAm(b, mid, tag)).toBe(false);
    // the run takes the youngest valid mandate and does not fall back to an older one for the name
    const alt = bestand.objekte.get(mandatId) as Objekt;
    const juenger: Bestand = {
      ...bestand,
      objekte: new Map(bestand.objekte)
        .set('bank:ohne-name', {
          ...(bestand.objekte.get(bankId) as Objekt),
          id: 'bank:ohne-name',
          felder: {
            ...(bestand.objekte.get(bankId) as Objekt).felder,
            lautetAuf: eintrag('anderer'),
          },
        })
        .set('mandat:juenger', {
          ...alt,
          id: 'mandat:juenger',
          bezug: { ...alt.bezug, bankverbindungId: 'bank:ohne-name' },
          felder: { ...alt.felder, datum: eintrag('2026-11-01') },
        }),
    };
    expect(grundVon(juenger)).toBe('SCHULDNER_NAME_FEHLT');
    expect(einziehbarAm(juenger, mid, tag)).toBe(false);
  });

  it('a joint account takes the entered holder, else the member', () => {
    const gemeinsam = mit(bestand, bankId, { lautetAuf: eintrag('Mitglied und Partner') });
    expect(
      lauf(gemeinsam).zeilen.find((x) => x.mitgliedschaftId === mid)?.posten.schuldnerName,
    ).toBe(erste.posten.schuldnerName);
    const mitName = mit(gemeinsam, bankId, { kontoinhaberName: eintrag('Erika und Paul Partner') });
    expect(lauf(mitName).zeilen.find((x) => x.mitgliedschaftId === mid)?.posten.schuldnerName).toBe(
      'Erika und Paul Partner',
    );
  });
});

describe('ending a mandate and the mark of a returned debit (decisions 8 and 9)', () => {
  it('an ended mandate is not collected and the membership is no longer collectable', () => {
    const r = mandatBeenden(bestand, neu, mandatId, '2026-11-01', wer).bestand;
    expect(grundVon(r)).toBe('MANDAT_BEENDET');
    expect(einziehbarAm(r, mid, tag)).toBe(false);
    expect(einziehbarAm(bestand, mid, tag)).toBe(true);
    expect(mandateListe(r, tag).find((z) => z.mandatId === mandatId)?.status).toBe('beendet');
    expect(() => mandatBeenden(r, neu, mandatId, '2026-11-02', wer)).toThrow(BestandFehler);
    // ended from a later day: still collected before it
    const spaeter = mandatBeenden(bestand, neu, mandatId, '2026-12-31', wer).bestand;
    expect(lauf(spaeter).zeilen.some((z) => z.mitgliedschaftId === mid)).toBe(true);
  });

  it('a marked mandate blocks collection until the mark is lifted', () => {
    const markiert = mit(bestand, mandatId, { ruecklastschriftAm: eintrag('2026-11-10') });
    expect(grundVon(markiert)).toBe('MANDAT_RUECKLASTSCHRIFT');
    expect(mandateListe(markiert, tag).find((z) => z.mandatId === mandatId)).toMatchObject({
      status: 'ruecklastschrift',
      ruecklastschriftAm: '2026-11-10',
    });
    const frei = ruecklastschriftMarkeAufheben(markiert, neu, mandatId, wer).bestand;
    expect(lauf(frei).zeilen.some((z) => z.mitgliedschaftId === mid)).toBe(true);
    expect(frei.objekte.get(mandatId)?.felder.ruecklastschriftAm).toHaveLength(2);
    expect(() => ruecklastschriftMarkeAufheben(frei, neu, mandatId, wer)).toThrow(BestandFehler);
  });

  it('the right of „Rückstände“ may set the mark and end the noted item, nothing else of them', () => {
    expect(seiteVon('mandat', 'ruecklastschriftAm')).toContain('rueckstaende');
    expect(seiteVon('mandat', 'referenz')).not.toContain('rueckstaende');
    expect(seiteVon('einzug', 'zurueck_0')).toContain('rueckstaende');
    expect(seiteVon('einzug', 'frei_0')).not.toContain('rueckstaende');
  });
});
