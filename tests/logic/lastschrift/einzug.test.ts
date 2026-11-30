import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { einzugAusBestand, mitErstellzeit } from '../../../src/logic/lastschrift/einzug';
import { pain008Erzeugen, summenEinzug } from 'sepa-lastschrift';
import type { Aenderung, Bestand, Feld, Objekt } from '../../../src/logic/modell/typen';
import { IBAN_A, xmlLesen } from 'sepa-lastschrift/testhilfen';
import { beispielAbbildung } from '../speicher/beispielstand';

const { bestand } = beispielAbbildung();
const tag = '2026-11-19';
// a creditor other than the example club's own (both invented and valid)
const glaeubiger = { name: 'Beispielverein', iban: IBAN_A, glaeubigerId: 'DE98ZZZ09999999999' };

const eintrag = (wert: string | number | null): Feld => [
  { wert, erfasstAm: '2026-11-01T09:30:00', quelle: 'app' },
];
/** A copy of the stock with changed fields of one object (tests only, bypasses the log on purpose). */
function mit(
  b: Bestand,
  id: string,
  felder: Record<string, Feld>,
  neuerBezug?: Record<string, string>,
): Bestand {
  const o = b.objekte.get(id);
  if (!o) throw new Error(`kein Objekt ${id}`);
  const neu: Objekt = {
    ...o,
    bezug: { ...o.bezug, ...(neuerBezug ?? {}) },
    felder: { ...o.felder, ...felder },
  };
  return {
    objekte: new Map(b.objekte).set(id, neu),
    protokoll: b.protokoll as readonly Aenderung[],
  };
}

const fehlt = (): never => {
  throw new Error('kein Einzug');
};
const lauf = (b = bestand, opt = {}) => einzugAusBestand(b, tag, { glaeubiger, ...opt });
const grund = (e: ReturnType<typeof lauf>) => {
  const m = new Map<string, number>();
  for (const a of e.ausgeschlossen) m.set(a.grund, (m.get(a.grund) ?? 0) + 1);
  return Object.fromEntries(m);
};
/** Errors other than the missing Zahlart (the example club has active memberships without one). */
const fehlerOhneZahlart = (e: ReturnType<typeof lauf>) =>
  e.befunde.filter((b) => b.ebene === 'fehler' && b.code !== 'ZAHLART_FEHLT');
const mandatVon = (b: Bestand, nummer: string) => {
  const o = [...b.objekte.values()].find(
    (x) => x.art === 'mandat' && x.bezug.mitgliedschaftId === `mitgliedschaft:${nummer}`,
  );
  if (!o) throw new Error(`kein Mandat ${nummer}`);
  return o;
};

describe('run from the example club (backup A)', () => {
  const e = lauf();

  it('counts: collectable mandates and the excluded ones, 97 mandates in all', () => {
    // GLD-14 (owner decision 11): only real direct debits keep a mandate alive; the SPG import delivers
    // the last one per mandate (`letzteLastschrift`), so only the 8 mandates without a debit in 36
    // months count as expired
    expect(e.zeilen).toHaveLength(22);
    expect(grund(e)).toEqual({
      KEIN_OFFENER_BETRAG: 37,
      NICHT_AKTIV: 23,
      MANDAT_VERFALLEN: 8,
      RUHEND_ANGEHOERIGER: 7,
      ZAHLART_FEHLT: 35, // active memberships without any Zahlart (no mandate): the file is blocked
    });
    // every mandate is either collected or listed with its reason: nothing silently dropped
    const mandate = [...bestand.objekte.values()].filter((o) => o.art === 'mandat').length;
    expect(mandate).toBe(97);
    expect(e.zeilen.length + e.ausgeschlossen.filter((a) => a.mandatId !== undefined).length).toBe(
      mandate,
    );
  });

  it('dormant mandates of dependants are listed and never collected', () => {
    const ruhend = e.ausgeschlossen.filter((a) => a.grund === 'RUHEND_ANGEHOERIGER');
    expect(ruhend).toHaveLength(7);
    const ohneMitgliedschaft = [...bestand.objekte.values()].filter(
      (o) => o.art === 'mandat' && o.bezug.mitgliedschaftId === undefined,
    );
    expect(ruhend.map((a) => a.mandatId).sort()).toEqual(
      ohneMitgliedschaft.map((o) => o.id).sort(),
    );
    for (const z of e.zeilen) expect(ruhend.some((a) => a.mandatId === z.mandatId)).toBe(false);
  });

  it('only memberships with Zahlart s (SEPA direct debit) are collected', () => {
    for (const z of e.zeilen) {
      const m = bestand.objekte.get(z.mitgliedschaftId);
      expect(m?.felder.zahlart?.at(-1)?.wert).toBe('s');
      expect(z.posten.betragCent).toBeGreaterThan(0);
    }
  });

  it('builds a valid run: one RCUR batch, earliest day, sums agree', () => {
    expect(e.einzug?.sammler).toHaveLength(1);
    expect(e.einzug?.sammler[0]?.sequenztyp).toBe('RCUR');
    expect(e.einzug?.sammler[0]?.ausfuehrungsdatum).toBe('2026-11-20'); // 2026-11-19 is a Thursday
    expect(fehlerOhneZahlart(e)).toEqual([]);
    // ... but the 35 active memberships without a Zahlart are errors that block the file
    expect(
      e.befunde.filter((b) => b.code === 'ZAHLART_FEHLT' && b.ebene === 'fehler'),
    ).toHaveLength(35);
    const einzug = e.einzug;
    if (!einzug) throw new Error('kein Einzug');
    expect(summenEinzug(einzug).anzahl).toBe(22);
    const summe = e.zeilen.reduce((s, z) => s + BigInt(z.posten.betragCent), 0n);
    expect(summenEinzug(einzug).summeCent).toBe(summe);
    const xml = pain008Erzeugen(einzug, 'pain.008.001.08', { heute: tag });
    expect(xmlLesen(xml).name).toBe('Document');
    expect(xml.match(/<DrctDbtTxInf>/g)).toHaveLength(22);
  });

  // browser finding 2: the example club's own IBAN was invalid, so it never gave a file
  it("the example club's own (invented, valid) IBAN is taken as the creditor's", () => {
    const r = einzugAusBestand(bestand, tag);
    expect(r.befunde.some((b) => b.code === 'GLAEUBIGER_IBAN')).toBe(false);
    expect(r.einzug?.glaeubiger.iban).toBe('DE97999999990000012345');
    expect(r.einzug?.glaeubiger.glaeubigerId).toBe('DE98ZZZ09999999999');
  });

  it('a club IBAN with a wrong check digit is reported, not hidden', () => {
    const falsch = mit(bestand, 'verein', { iban: eintrag('DE02999999990000012345') });
    const r = einzugAusBestand(falsch, tag);
    expect(r.befunde.some((b) => b.code === 'GLAEUBIGER_IBAN' && b.ebene === 'fehler')).toBe(true);
  });

  it('the next bank day is the default execution day (Friday -> Monday)', () => {
    expect(
      einzugAusBestand(bestand, '2026-11-20', { glaeubiger }).einzug?.sammler[0]?.ausfuehrungsdatum,
    ).toBe('2026-11-23');
  });
});

describe('message ids of the loaded file (GLD-10)', () => {
  it('two files of the same day loaded at different times get different MsgId and PmtInfId', () => {
    const einzug = lauf().einzug;
    if (!einzug) throw new Error('kein Einzug');
    const a = mitErstellzeit(einzug, '2026-11-19T09:15:02');
    const b = mitErstellzeit(einzug, '2026-11-19T09:40:59');
    expect(a.nachrichtId).toBe('BV20261119091502');
    expect(a.erstelltAm).toBe('2026-11-19T09:15:02');
    expect(a.nachrichtId).not.toBe(b.nachrichtId);
    expect(a.sammler[0]?.zahlungsinfoId).toBe('BV20261119091502-RCUR');
    expect(a.sammler[0]?.zahlungsinfoId).not.toBe(b.sammler[0]?.zahlungsinfoId);
    const xml = pain008Erzeugen(a, 'pain.008.001.08', { heute: tag });
    expect(xml).toContain('<MsgId>BV20261119091502</MsgId>');
    expect(xml).toContain('<PmtInfId>BV20261119091502-RCUR</PmtInfId>');
    // posts and sums stay as they were
    expect(summenEinzug(a)).toEqual(summenEinzug(einzug));
  });
  it('the page loads the file with the creation time of the moment', () => {
    const seite = readFileSync('src/ui/seiten/Einzug.tsx', 'utf-8');
    expect(seite).toMatch(/pain008Erzeugen\(mitErstellzeit\(e\.einzug, jetzt\(\)\)/);
  });
});

describe('sequence type', () => {
  const nr = (e: ReturnType<typeof lauf>) => e.zeilen[0]?.mitgliedsnummer ?? '';
  const erste = nr(lauf());
  const mandat = mandatVon(bestand, erste);

  it('FRST when SPG marks the mandate as first, RCUR when collected before', () => {
    const b = mit(bestand, mandat.id, { folge: eintrag('erst') });
    const r = lauf(b);
    expect(r.zeilen.find((z) => z.mitgliedsnummer === erste)?.sequenztyp).toBe('FRST');
    expect(r.einzug?.sammler.map((s) => s.sequenztyp)).toEqual(['FRST', 'RCUR']);
    const r2 = lauf(b, { bisherEingezogen: new Map([[mandat.id, '2026-10-01']]) });
    expect(r2.zeilen.find((z) => z.mitgliedsnummer === erste)?.sequenztyp).toBe('RCUR');
    expect(r2.einzug?.sammler.map((s) => s.sequenztyp)).toEqual(['RCUR']);
  });

  it('a mandate without a mark is FRST until it was collected', () => {
    const b = mit(bestand, mandat.id, { folge: eintrag(null) });
    expect(lauf(b).zeilen.find((z) => z.mitgliedsnummer === erste)?.sequenztyp).toBe('FRST');
  });

  it('overrides for OOFF and FNAL give their own batches with distinct ids', () => {
    const r = lauf(bestand, { sequenz: new Map([[mandat.id, 'FNAL' as const]]) });
    expect(r.einzug?.sammler.map((s) => s.sequenztyp)).toEqual(['RCUR', 'FNAL']);
    const ids = r.einzug?.sammler.map((s) => s.zahlungsinfoId) ?? [];
    expect(new Set(ids).size).toBe(2);
    expect(fehlerOhneZahlart(r)).toEqual([]);
  });
});

describe('reasons for exclusion', () => {
  const erste = lauf().zeilen[0];
  if (!erste) throw new Error('keine Zeile');
  const mid = erste.mitgliedschaftId;
  const mandat = erste.mandatId;
  const bank = bestand.objekte.get(mandat)?.bezug.bankverbindungId ?? '';
  const grundVon = (b: Bestand) => lauf(b).ausgeschlossen.find((a) => a.mandatId === mandat)?.grund;

  it('Zahlart not s', () => {
    expect(grundVon(mit(bestand, mid, { zahlart: eintrag('r') }))).toBe(
      'ZAHLART_KEINE_LASTSCHRIFT',
    );
    expect(grundVon(mit(bestand, mid, { zahlart: eintrag('l') }))).toBe(
      'ZAHLART_KEINE_LASTSCHRIFT',
    );
  });

  it('Zahlart missing on an active membership: excluded and an error blocks the file', () => {
    for (const leerWert of [eintrag(null), eintrag(''), []] as Feld[]) {
      const r = lauf(mit(bestand, mid, { zahlart: leerWert }));
      const a = r.ausgeschlossen.find((x) => x.mitgliedschaftId === mid);
      expect(a?.grund).toBe('ZAHLART_FEHLT');
      expect(a?.text).toContain('Zahlart fehlt');
      expect(r.zeilen.some((z) => z.mitgliedschaftId === mid)).toBe(false);
      const f = r.befunde.find((x) => x.code === 'ZAHLART_FEHLT');
      expect(f?.ebene).toBe('fehler');
      expect(f?.text).toContain('Zahlart fehlt – bitte nachtragen');
    }
  });

  it('Zahlart missing without a mandate is blocked too; inactive ones are not', () => {
    const o = new Map(bestand.objekte);
    o.delete(mandat);
    const ohneMandat = mit({ ...bestand, objekte: o }, mid, { zahlart: eintrag(null) });
    const fehlt = (b: Bestand) =>
      lauf(b).ausgeschlossen.some((x) => x.grund === 'ZAHLART_FEHLT' && x.mitgliedschaftId === mid);
    expect(fehlt(ohneMandat)).toBe(true);
    const ausgetreten = mit(ohneMandat, mid, { austritt: eintrag('2026-01-01') });
    expect(fehlt(ausgetreten)).toBe(false);
  });

  it('b, r and l stay a warning-level exclusion, no error', () => {
    for (const k of ['b', 'r', 'l']) {
      const r = lauf(mit(bestand, mid, { zahlart: eintrag(k) }));
      expect(r.ausgeschlossen.find((x) => x.mitgliedschaftId === mid)?.grund).toBe(
        'ZAHLART_KEINE_LASTSCHRIFT',
      );
      expect(r.befunde.filter((x) => x.code === 'ZAHLART_FEHLT')).toHaveLength(35);
    }
  });

  it('no mandate although Zahlart s', () => {
    const o = new Map(bestand.objekte);
    o.delete(mandat);
    const r = lauf({ ...bestand, objekte: o });
    expect(
      r.ausgeschlossen.some((a) => a.grund === 'KEIN_MANDAT' && a.mitgliedschaftId === mid),
    ).toBe(true);
  });

  it('missing or invalid reference and date', () => {
    expect(grundVon(mit(bestand, mandat, { referenz: eintrag(null) }))).toBe(
      'MANDATSREFERENZ_FEHLT',
    );
    expect(grundVon(mit(bestand, mandat, { referenz: eintrag('MV 001') }))).toBe(
      'MANDATSREFERENZ_UNGUELTIG',
    );
    expect(grundVon(mit(bestand, mandat, { datum: eintrag(null) }))).toBe('MANDATSDATUM_FEHLT');
    expect(grundVon(mit(bestand, mandat, { datum: eintrag('2026-02-30') }))).toBe(
      'MANDATSDATUM_UNGUELTIG',
    );
    expect(grundVon(mit(bestand, mandat, { datum: eintrag('2027-01-01') }))).toBe(
      'MANDATSDATUM_UNGUELTIG',
    );
  });

  it('missing, invalid or non-SEPA IBAN, missing bank account', () => {
    expect(grundVon(mit(bestand, bank, { iban: eintrag(null) }))).toBe('IBAN_FEHLT');
    expect(grundVon(mit(bestand, bank, { iban: eintrag('DE00123') }))).toBe('IBAN_UNGUELTIG');
    expect(grundVon(mit(bestand, bank, { iban: eintrag('BR1800360305000010009795493C1') }))).toBe(
      'IBAN_UNGUELTIG',
    );
    expect(grundVon(mit(bestand, mandat, {}, { bankverbindungId: 'bank:gibtsnicht' }))).toBe(
      'BANKVERBINDUNG_FEHLT',
    );
  });

  it('mandate older than 36 months without use', () => {
    // only the mandate day counts without a known direct debit (payments never do, GLD-14): set it far
    // back and drop the last direct debit the import delivered
    const alt = mit(bestand, mandat, {
      datum: eintrag('2020-01-01'),
      letzteLastschrift: eintrag(null),
    });
    expect(grundVon(alt)).toBe('MANDAT_VERFALLEN');
    // the last direct debit an import delivers keeps it valid as well
    expect(
      grundVon(mit(alt, mandat, { letzteLastschrift: eintrag('2024-01-15') })),
    ).toBeUndefined();
    // the same mandate used by a collection 2026-06-01 stays valid
    const r = lauf(alt, { bisherEingezogen: new Map([[mandat, '2026-06-01']]) });
    expect(
      r.ausgeschlossen.some((a) => a.mandatId === mandat && a.grund === 'MANDAT_VERFALLEN'),
    ).toBe(false);
  });

  it('edge of the 36 months: exactly 36 months ago still counts', () => {
    const b = mit(bestand, mandat, { letzteLastschrift: eintrag(null) });
    expect(grundVon(mit(b, mandat, { datum: eintrag('2023-11-19') }))).toBeUndefined();
    expect(grundVon(mit(b, mandat, { datum: eintrag('2023-11-18') }))).toBe('MANDAT_VERFALLEN');
  });

  it('left, deleted or not yet entered', () => {
    expect(grundVon(mit(bestand, mid, { austritt: eintrag('2026-11-18') }))).toBe('NICHT_AKTIV');
    expect(grundVon(mit(bestand, mid, { geloescht: eintrag('2026-01-01') }))).toBe('NICHT_AKTIV');
    expect(grundVon(mit(bestand, mid, { eintritt: eintrag('2026-12-01') }))).toBe('NICHT_AKTIV');
    expect(grundVon(mit(bestand, mid, { austritt: eintrag('2026-11-19') }))).toBeUndefined(); // still a member that day
  });

  it('nothing owed', () => {
    const buchungen = [...bestand.objekte.values()].filter(
      (o) =>
        o.art === 'kontobuchung' &&
        o.bezug.mitgliedschaftId === mid &&
        o.felder.art?.at(-1)?.wert === 'soll',
    );
    const ohne = new Map(bestand.objekte);
    for (const x of buchungen) ohne.delete(x.id);
    expect(grundVon({ ...bestand, objekte: ohne })).toBe('KEIN_OFFENER_BETRAG');
  });

  it('amount above the limit', () => {
    const id = 'buchung:test:gross';
    const o = new Map(bestand.objekte).set(id, {
      id,
      art: 'kontobuchung',
      bezug: { mitgliedschaftId: mid },
      felder: {
        datum: eintrag('2026-11-01'),
        art: eintrag('soll'),
        betragCent: eintrag(100_000_000_000),
      },
    });
    expect(grundVon({ ...bestand, objekte: o })).toBe('BETRAG_ZU_HOCH');
  });

  it('missing account holder name', () => {
    const halter = bestand.objekte.get(bank)?.bezug.personId ?? '';
    expect(
      grundVon(mit(bestand, halter, { vorname: eintrag(null), nachname: eintrag(null) })),
    ).toBe('SCHULDNER_NAME_FEHLT');
  });

  it('an account in the name of someone else carries that name as debtor (GLD-12)', () => {
    const anders = mit(bestand, bank, {
      lautetAuf: eintrag('anderer'),
      kontoinhaberName: eintrag('  Gerda Beispielfrau '),
    });
    const z = lauf(anders).zeilen.find((x) => x.mandatId === mandat);
    expect(z?.posten.schuldnerName).toBe('Gerda Beispielfrau');
    const xml = pain008Erzeugen(lauf(anders).einzug ?? fehlt(), 'pain.008.001.08', { heute: tag });
    expect(xml).toContain('<Nm>Gerda Beispielfrau</Nm>');
    // someone else without a name: excluded, never the member's name in place of the holder's
    const ohneName = mit(bestand, bank, { lautetAuf: eintrag('anderer') });
    expect(grundVon(ohneName)).toBe('SCHULDNER_NAME_FEHLT');
    // the member's own account keeps the member's name, a stray holder name is ignored
    const eigen = mit(bestand, bank, {
      lautetAuf: eintrag('Mitglied'),
      kontoinhaberName: eintrag('Gerda Beispielfrau'),
    });
    expect(lauf(eigen).zeilen.find((x) => x.mandatId === mandat)?.posten.schuldnerName).toBe(
      erste.posten.schuldnerName,
    );
  });

  it('bookings after the day do not count; the balance is the debit minus payments', () => {
    const id = 'buchung:test:neu';
    const o = new Map(bestand.objekte).set(id, {
      id,
      art: 'kontobuchung',
      bezug: { mitgliedschaftId: mid },
      felder: { datum: eintrag('2026-11-10'), art: eintrag('soll'), betragCent: eintrag(1234) },
    });
    const r = lauf({ ...bestand, objekte: o });
    const vorher = erste.posten.betragCent;
    expect(r.zeilen.find((z) => z.mandatId === mandat)?.posten.betragCent).toBe(vorher + 1234);
    const spaeter = new Map(bestand.objekte).set(id, {
      id,
      art: 'kontobuchung',
      bezug: { mitgliedschaftId: mid },
      felder: { datum: eintrag('2026-12-10'), art: eintrag('soll'), betragCent: eintrag(1234) },
    });
    expect(
      lauf({ ...bestand, objekte: spaeter }).zeilen.find((z) => z.mandatId === mandat)?.posten
        .betragCent,
    ).toBe(vorher);
  });
});

describe('without anything to collect', () => {
  it('an empty stock gives no run', () => {
    const r = einzugAusBestand({ objekte: new Map(), protokoll: [] }, tag, { glaeubiger });
    expect(r.einzug).toBeUndefined();
    expect(r.zeilen).toEqual([]);
    expect(r.ausgeschlossen).toEqual([]);
  });
});
