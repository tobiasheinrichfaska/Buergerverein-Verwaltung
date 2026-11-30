import { describe, expect, it } from 'vitest';
import {
  ankuendigungsFrist,
  emailFuerZeile,
  vorabankuendigungenErzeugen,
} from '../../../src/logic/lastschrift/vorabankuendigung';
import type { EinzugZeile } from '../../../src/logic/lastschrift/einzug';
import { kontaktAnlegen } from '../../../src/logic/modell/mitglied';
import type { Bestand, Feld, Objekt } from '../../../src/logic/modell/typen';
import { LEERER_BESTAND } from '../../../src/logic/modell/typen';
import { einzug, posten, IBAN_B } from 'sepa-lastschrift/testhilfen';

const f = (wert: string): Feld => [{ wert, erfasstAm: '2026-11-01T09:30:00', quelle: 'app' }];
const zeile = (nummer: string, extra = {}): EinzugZeile => ({
  mitgliedschaftId: `mitgliedschaft:${nummer}`,
  mandatId: `mandat:${nummer}`,
  mitgliedsnummer: nummer,
  sequenztyp: 'RCUR',
  posten: posten({ verwendungszweck: `Mitgliedsbeitrag ${nummer}`, ...extra }),
});
const ergebnis = (zeilen: EinzugZeile[]) => ({ einzug: einzug(), zeilen });
const OPT = { heute: '2026-11-05', vorlaufTage: 14 };

describe('ankuendigungsFrist', () => {
  it('is the execution day minus the lead days (calendar days)', () => {
    expect(ankuendigungsFrist('2026-11-23', 14)).toBe('2026-11-09');
    expect(ankuendigungsFrist('2026-03-02', 5)).toBe('2026-02-25');
    expect(ankuendigungsFrist('2026-11-23', 1)).toBe('2026-11-22');
  });
});

describe('vorabankuendigungenErzeugen', () => {
  it('writes one neutral text per row with all required details', () => {
    const r = vorabankuendigungenErzeugen(ergebnis([zeile('1004')]), {
      ...OPT,
      vereinsname: 'Bürgerverein Beispielstadt e.V.',
      emailVon: () => 'erika@beispiel.de',
    });
    const a = r.eintraege[0];
    expect(a?.kanal).toBe('email');
    expect(a?.email).toBe('erika@beispiel.de');
    expect(a?.text).toContain('Guten Tag Erika Mustermann');
    expect(a?.text).toContain('15,00 €');
    expect(a?.text).toContain('23.11.2026');
    expect(a?.text).toContain('MV-001004');
    expect(a?.text).toContain('DE98ZZZ09999999999');
    expect(a?.text).toContain('Mitgliedsbeitrag 1004');
    expect(a?.text).toContain('Bürgerverein Beispielstadt e.V.');
    // IBAN masked, never in full
    expect(a?.text).toContain('DE02 **** **** 2051');
    expect(a?.text).not.toContain(IBAN_B);
    expect(r.ausfuehrung).toBe('2026-11-23');
    expect(r.frist).toBe('2026-11-09');
  });

  it('rows without a usable e-mail are marked as letters', () => {
    const r = vorabankuendigungenErzeugen(ergebnis([zeile('1'), zeile('2'), zeile('3')]), {
      ...OPT,
      emailVon: (z) =>
        z.mitgliedsnummer === '1' ? undefined : z.mitgliedsnummer === '2' ? 'kaputt' : 'a@b.de',
    });
    expect(r.eintraege.map((e) => e.kanal)).toEqual(['brief', 'brief', 'email']);
    expect(r.eintraege[0]?.email).toBeUndefined();
    expect(r.anzahlEmail).toBe(1);
    expect(r.anzahlBrief).toBe(2);
  });

  it('warns when the send day has passed, not when it is today or later', () => {
    const e = ergebnis([zeile('1')]);
    const spaet = vorabankuendigungenErzeugen(e, { ...OPT, heute: '2026-11-10' });
    expect(spaet.versaeumt).toBe(true);
    expect(spaet.warnungen.join(' ')).toMatch(/09\.11\.2026.*vorbei/);
    const heuteFrist = vorabankuendigungenErzeugen(e, { ...OPT, heute: '2026-11-09' });
    expect(heuteFrist.versaeumt).toBe(false);
    expect(heuteFrist.warnungen).toEqual([]);
    // a shorter agreed lead time moves the day
    const kurz = vorabankuendigungenErzeugen(e, { ...OPT, heute: '2026-11-10', vorlaufTage: 5 });
    expect(kurz.versaeumt).toBe(false);
  });

  it('is empty without rows or execution day', () => {
    const r = vorabankuendigungenErzeugen({ einzug: undefined, zeilen: [] }, OPT);
    expect(r.eintraege).toEqual([]);
    expect(r.frist).toBeUndefined();
    expect(r.versaeumt).toBe(false);
  });

  it('an explicit execution day wins over the file', () => {
    const r = vorabankuendigungenErzeugen(ergebnis([zeile('1')]), {
      ...OPT,
      ausfuehrung: '2026-12-01',
    });
    expect(r.frist).toBe('2026-11-17');
    expect(r.eintraege[0]?.text).toContain('01.12.2026');
  });
});

describe('emailFuerZeile', () => {
  const o = (
    id: string,
    art: Objekt['art'],
    bezug: Record<string, string>,
    felder = {},
  ): Objekt => ({
    id,
    art,
    bezug,
    felder,
  });
  const bestand = (kontakte: Objekt[]): Bestand => ({
    ...LEERER_BESTAND,
    objekte: new Map(
      [
        o('person:1', 'person', {}),
        o('person:2', 'person', {}),
        o('bank:1', 'bankverbindung', { personId: 'person:1' }),
        o('mandat:7', 'mandat', {
          mitgliedschaftId: 'mitgliedschaft:7',
          bankverbindungId: 'bank:1',
        }),
        o('mitgliedschaft:7', 'mitgliedschaft', {}, { zahlerPersonId: f('person:2') }),
        ...kontakte,
      ].map((x) => [x.id, x]),
    ),
  });
  // the kind of a contact is part of its reference (`bezug.art`), as `kontaktAnlegen` writes it
  const mail = (id: string, person: string, wert: string): Objekt =>
    o(id, 'kontakt', { personId: person, art: 'email' }, { wert: f(wert) });
  const z = { ...zeile('7'), mandatId: 'mandat:7', mitgliedschaftId: 'mitgliedschaft:7' };

  it('takes the account holder e-mail', () => {
    const b = bestand([mail('k1', 'person:1', 'halter@x.de')]);
    expect(emailFuerZeile(b, z, '2026-11-05')).toBe('halter@x.de');
  });
  it('falls back to the payer, ignores phones and invalid addresses', () => {
    const tel = o('k0', 'kontakt', { personId: 'person:1', art: 'telefon' }, { wert: f('0123') });
    const b = bestand([
      tel,
      mail('k1', 'person:1', 'ohne at'),
      mail('k2', 'person:2', 'zahler@x.de'),
    ]);
    expect(emailFuerZeile(b, z, '2026-11-05')).toBe('zahler@x.de');
  });
  it('finds an e-mail contact created the normal way (GLD-11)', () => {
    let n = 0;
    const r = kontaktAnlegen(bestand([]), () => `k${++n}`, 'person:1', 'email', 'halter@x.de', {
      am: '2026-11-01T09:30:00',
      von: 'anna',
      geraet: 'pc',
    });
    expect(emailFuerZeile(r.bestand, z, '2026-11-05')).toBe('halter@x.de');
  });
  it('none found: undefined', () => {
    expect(emailFuerZeile(bestand([]), z, '2026-11-05')).toBeUndefined();
  });
});
