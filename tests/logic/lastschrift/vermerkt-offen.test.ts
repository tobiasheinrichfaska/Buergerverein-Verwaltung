// GLD-1: an amount noted as collected and not yet booked as paid is not collected again, until a booked
// payment settles it or the user releases it explicitly.
import { describe, expect, it } from 'vitest';
import {
  anwendStandNeu,
  vorgangAnwenden,
  type AnwendStand,
} from '../../../src/logic/abgleich/anwenden';
import {
  einzugFreigebenVorgang,
  einzugVermerkenVorgang,
  type VorgangKontext,
} from '../../../src/logic/abgleich/fachvorgang';
import type { Vorgang } from '../../../src/logic/abgleich/vorgang';
import { ausschlussGruppen, verlaufAufbereiten } from '../../../src/logic/ansichten/einzugAnsicht';
import { zahlungErfassen, zahlungStornieren } from '../../../src/logic/beitraege/zahlungen';
import { einzugAusBestand } from '../../../src/logic/lastschrift/einzug';
import {
  bisherEingezogen,
  einzugFreigeben,
  einzugStaende,
  einzugsverlauf,
  einzugVermerken,
  freigebbarePosten,
  VERMERK_ALT_TAGE,
  vermerkAlt,
} from '../../../src/logic/lastschrift/verlauf';
import {
  aenderungenExportieren,
  austauschLesen,
  austauschText,
  paketAlsVorschlaegeEinspielen,
} from '../../../src/logic/abgleich/austausch';
import {
  aendern,
  BestandFehler,
  objektAnlegen,
  offeneVorschlaege,
  vorschlagBestaetigen,
} from '../../../src/logic/modell/bestand';
import { istFeldname } from '../../../src/logic/modell/eintraege';
import type { Bestand, Tag, Wert } from '../../../src/logic/modell/typen';
import { AKTION_SEITE } from '../../../src/logic/rechte/aktionen';
import { IBAN_A } from 'sepa-lastschrift/testhilfen';
import { beispielAbbildung } from '../speicher/beispielstand';

const { bestand } = beispielAbbildung();
const glaeubiger = { name: 'Beispielverein', iban: IBAN_A, glaeubigerId: 'DE98ZZZ09999999999' };
const wer = { am: '2026-11-19T10:00:00', von: 'tester' };
const zaehler = (p = 't') => {
  let n = 0;
  return () => `${p}${++n}`;
};
const neu = zaehler();
const lauf = (b: Bestand, tag: Tag = '2026-12-15') => einzugAusBestand(b, tag, { glaeubiger });
const angaben = { ausfuehrungsdatum: '2026-11-23', dateiname: 'einzug-2026-11-23.xml' };

const erster = lauf(bestand, '2026-11-19');
const z = erster.zeilen[0] as (typeof erster.zeilen)[number];
const mid = z.mitgliedschaftId;
const cent = z.posten.betragCent;
const vermerkt = einzugVermerken(bestand, neu, erster, angaben, wer);

const zeileVon = (b: Bestand, tag?: Tag) =>
  lauf(b, tag).zeilen.find((x) => x.mitgliedschaftId === mid);
const grundVon = (b: Bestand) =>
  lauf(b).ausgeschlossen.find((x) => x.mitgliedschaftId === mid)?.grund;
const zahlen = (b: Bestand, betragCent: number, datum: Tag) =>
  zahlungErfassen(b, neu, { mitgliedschaftId: mid, datum, betragCent, text: 'Bank' }, wer);
const fordern = (
  b: Bestand,
  betragCent: number,
  datum: Tag = '2026-12-01',
  art = 'soll',
): Bestand => {
  const id = `buchung:test:${neu()}`;
  let r = objektAnlegen(b, id, 'kontobuchung', { mitgliedschaftId: mid });
  const felder: [string, Wert][] = [
    ['datum', datum],
    ['art', art],
    ['betragCent', betragCent],
  ];
  for (const [feld, wert] of felder)
    r = aendern(r, neu(), id, feld, [{ wert, erfasstAm: wer.am, quelle: 'app' }], wer);
  return r;
};
const freigeben = (b: Bestand, ids: readonly string[] = [mid]) =>
  einzugFreigeben(b, neu, vermerkt.id, ids, { am: '2026-11-25T08:00:00', von: 'kassier' }).bestand;

describe('noted and not yet paid: not collected again', () => {
  it('a second run without any payment collects none of the noted memberships', () => {
    const zweiter = lauf(vermerkt.bestand);
    expect(zweiter.zeilen).toEqual([]);
    expect(zweiter.einzug).toBeUndefined();
    const raus = zweiter.ausgeschlossen.filter((a) => a.grund === 'BEREITS_EINGEREICHT');
    expect(raus).toHaveLength(erster.zeilen.length);
    expect(raus.find((a) => a.mitgliedschaftId === mid)?.text).toContain('23.11.2026');
    expect(zweiter.zurueckgehalten).toHaveLength(erster.zeilen.length);
    expect(ausschlussGruppen(raus)[0]?.stufe).toBe('warnung');
  });

  it('a full payment from the execution day on settles the note', () => {
    const b = zahlen(vermerkt.bestand, cent, '2026-11-23').bestand;
    expect(grundVon(b)).toBe('KEIN_OFFENER_BETRAG');
    expect(zeileVon(fordern(b, 500))?.posten.betragCent).toBe(500);
  });

  it('new charges since the note are collected, the noted part is not', () => {
    const r = lauf(fordern(vermerkt.bestand, 700));
    expect(r.zeilen.map((x) => [x.mitgliedschaftId, x.posten.betragCent])).toEqual([[mid, 700]]);
    const h = r.zurueckgehalten.find((x) => x.mitgliedschaftId === mid);
    expect(h).toMatchObject({ zurueckCent: cent, einzugCent: 700 });
  });

  it('a partly paid note keeps holding the rest', () => {
    const b = fordern(zahlen(vermerkt.bestand, 100, '2026-11-24').bestand, 700);
    const r = lauf(b);
    expect(zeileVon(b)?.posten.betragCent).toBe(700);
    expect(r.zurueckgehalten.find((x) => x.mitgliedschaftId === mid)?.zurueckCent).toBe(cent - 100);
  });

  it('a payment before the execution day is not the collection: the note stays open', () => {
    const b = fordern(zahlen(vermerkt.bestand, cent, '2026-11-20').bestand, 700);
    // balance 700, the debit of `cent` is still to come
    const r = lauf(b);
    expect(r.zurueckgehalten.find((x) => x.mitgliedschaftId === mid)?.zurueckCent).toBe(cent);
    expect(zeileVon(b)?.posten.betragCent).toBe(700 > cent ? 700 - cent : undefined);
  });

  it('one payment settles only one of two notes, the older first', () => {
    const b1 = fordern(vermerkt.bestand, 700);
    const zweiter = einzugVermerken(
      b1,
      neu,
      lauf(b1),
      { ausfuehrungsdatum: '2026-12-07', dateiname: 'b.xml' },
      wer,
    );
    const b = zahlen(zweiter.bestand, cent, '2026-12-08').bestand;
    const v = verlaufAufbereiten(b, '2026-12-15', '2026-12-15');
    const posten = (id: string) =>
      v.find((e) => e.id === id)?.posten.find((p) => p.mitgliedschaftId === mid);
    expect(posten(vermerkt.id)?.offenCent).toBe(0);
    expect(posten(zweiter.id)?.offenCent).toBe(700);
    expect(zeileVon(b)).toBeUndefined();
  });

  // NA-2: the collection's money is still on its way; the member paid a fee that arose after the note
  it('a payment that only covers a charge arisen after the execution day does not settle the note', () => {
    const b = zahlen(fordern(vermerkt.bestand, 2000, '2026-11-25', 'gebuehr'), 2000, '2026-11-26');
    expect(grundVon(b.bestand)).toBe('BEREITS_EINGEREICHT');
    expect(zeileVon(b.bestand)).toBeUndefined();
    const r = lauf(b.bestand);
    expect(r.zurueckgehalten.find((x) => x.mitgliedschaftId === mid)?.zurueckCent).toBe(cent);
  });

  it('only what a payment brings beyond such a new charge settles the note', () => {
    const neuB = fordern(vermerkt.bestand, 2000, '2026-11-25', 'gebuehr');
    expect(grundVon(zahlen(neuB, 2000 + cent, '2026-11-26').bestand)).toBe('KEIN_OFFENER_BETRAG');
    const teil = zahlen(neuB, 2000 + 100, '2026-11-26').bestand;
    expect(lauf(teil).zurueckgehalten.find((x) => x.mitgliedschaftId === mid)?.zurueckCent).toBe(
      cent - 100,
    );
    expect(zeileVon(teil)).toBeUndefined();
  });

  it('a charge reversed by a run reversal does not absorb the payment', () => {
    const b = zahlen(
      fordern(fordern(vermerkt.bestand, 2000, '2026-11-25'), 2000, '2026-11-25', 'stornoSoll'),
      cent,
      '2026-11-26',
    );
    expect(grundVon(b.bestand)).toBe('KEIN_OFFENER_BETRAG');
  });

  it('a reversed payment (returned debit) does not collect again by itself', () => {
    const bezahlt = zahlen(vermerkt.bestand, cent, '2026-11-23');
    const b = zahlungStornieren(bezahlt.bestand, neu, bezahlt.id, '2026-11-30', wer).bestand;
    expect(grundVon(b)).toBe('BEREITS_EINGEREICHT');
    const r = lauf(b);
    expect(r.zurueckgehalten.find((x) => x.mitgliedschaftId === mid)?.storniert).toBe(true);
    // released, it is collected again; the mandate was used, so as a follow-up
    const frei = freigeben(b);
    expect(zeileVon(frei)).toMatchObject({ sequenztyp: 'RCUR' });
    expect(zeileVon(frei)?.posten.betragCent).toBe(cent);
  });
});

// NA-3: a note never expires by itself; after 8 weeks it is shown as old, and the hint leads to the bank
describe('old notes', () => {
  const posten = (b: Bestand, heute: Tag) =>
    verlaufAufbereiten(b, '2026-12-15', heute)
      .find((e) => e.id === vermerkt.id)
      ?.posten.find((p) => p.mitgliedschaftId === mid);

  it('are old only after 8 weeks from the execution day', () => {
    expect(VERMERK_ALT_TAGE).toBe(56);
    expect(vermerkAlt('2026-11-23', '2027-01-18')).toBe(false);
    expect(vermerkAlt('2026-11-23', '2027-01-19')).toBe(true);
    expect(posten(vermerkt.bestand, '2027-01-18')).toMatchObject({ alt: false });
    expect(posten(vermerkt.bestand, '2027-01-18')?.status).not.toContain('alt');
    expect(posten(vermerkt.bestand, '2027-01-19')).toMatchObject({ alt: true });
    expect(posten(vermerkt.bestand, '2027-01-19')?.status).toContain('alt, bitte prüfen');
  });

  it('a settled or released item is never old', () => {
    const bezahlt = zahlen(vermerkt.bestand, cent, '2026-11-23').bestand;
    expect(posten(bezahlt, '2027-06-01')).toMatchObject({ alt: false, status: 'Zahlung gebucht' });
    expect(posten(freigeben(vermerkt.bestand), '2027-06-01')).toMatchObject({ alt: false });
  });

  it('still hold the amount back however old they are', () => {
    expect(
      lauf(vermerkt.bestand, '2027-06-01').ausgeschlossen.find((x) => x.mitgliedschaftId === mid)
        ?.grund,
    ).toBe('BEREITS_EINGEREICHT');
  });

  it('the hint sends the user to the bank and to „Wieder freigeben“, never to booking', () => {
    const raus = lauf(vermerkt.bestand).ausgeschlossen.filter(
      (a) => a.grund === 'BEREITS_EINGEREICHT',
    );
    const text = ausschlussGruppen(raus)[0]?.erklaerung ?? '';
    expect(text).toContain('Bank');
    expect(text).toContain('„Wieder freigeben“');
    expect(text).not.toMatch(/buchen/i);
  });
});

describe('einzugFreigeben', () => {
  it('releases one membership only, with user and time in the history', () => {
    const b = freigeben(vermerkt.bestand);
    expect(zeileVon(b)?.posten.betragCent).toBe(cent);
    expect(lauf(b).zeilen).toHaveLength(1);
    const p = verlaufAufbereiten(b, '2026-12-15', '2026-12-15')[0]?.posten.find(
      (x) => x.mitgliedschaftId === mid,
    );
    expect(p?.status).toContain('wieder freigegeben am 25.11.2026 von kassier');
    expect(p?.freigebbar).toBe(false);
  });

  it('a never submitted file does not count as use of the mandate', () => {
    const ids = einzugsverlauf(vermerkt.bestand).flatMap((e) =>
      e.posten.map((p) => p.mitgliedschaftId),
    );
    const b = freigeben(vermerkt.bestand, ids);
    expect(bisherEingezogen(b).size).toBe(0);
    const ohneId = (l: typeof erster.zeilen) =>
      l.map((x) => ({ ...x, posten: { ...x.posten, endeZuEndeId: '' } }));
    const wieder = lauf(b, '2026-11-19').zeilen;
    expect(ohneId(wieder)).toEqual(ohneId(erster.zeilen));
    // the end-to-end id counts the earlier note: a payment of the first file is never this one's
    for (const [i, x] of wieder.entries())
      expect(x.posten.endeZuEndeId).toBe(`${erster.zeilen[i]?.posten.endeZuEndeId}-1`);
    // and the same run can be noted again
    expect(() => einzugVermerken(b, neu, erster, angaben, wer)).not.toThrow();
  });

  it('refuses unknown, settled and already released items', () => {
    expect(() => einzugFreigeben(bestand, neu, 'einzug:nix', [mid], wer)).toThrow(BestandFehler);
    expect(() => freigeben(vermerkt.bestand, [])).toThrow(BestandFehler);
    expect(() => freigeben(vermerkt.bestand, ['mitgliedschaft:nix'])).toThrow(BestandFehler);
    expect(() => freigeben(zahlen(vermerkt.bestand, cent, '2026-11-23').bestand)).toThrow(
      BestandFehler,
    );
    expect(() => freigeben(freigeben(vermerkt.bestand))).toThrow(BestandFehler);
  });

  it('needs the same right as noting', () => {
    expect(AKTION_SEITE['einzug-freigeben']).toEqual(AKTION_SEITE['einzug-vermerken']);
  });
});

// NA-1: the exchange file accepts plain identifiers as field names only
describe('release button and release check use the same state (NA-7)', () => {
  it('a payment after a past cut-off day: no button offered, and the release refuses', () => {
    // paid on 2026-12-01; the page looks at the cut-off day 2026-11-25
    const bezahlt = zahlen(vermerkt.bestand, cent, '2026-12-01').bestand;
    const posten = verlaufAufbereiten(bezahlt, '2026-11-25', '2026-12-02')
      .find((e) => e.id === vermerkt.id)
      ?.posten.find((p) => p.mitgliedschaftId === mid);
    expect(posten?.freigebbar).toBe(false);
    expect(freigebbarePosten(bezahlt).has(`${vermerkt.id}|${mid}`)).toBe(false);
    expect(() => freigeben(bezahlt)).toThrow(BestandFehler);
    // on that day the item is still shown as open (the history of the day), only the button follows now
    expect(posten?.offenCent).toBe(cent);
    // unpaid: the button is there and the release goes through
    expect(freigebbarePosten(vermerkt.bestand).has(`${vermerkt.id}|${mid}`)).toBe(true);
    expect(() => freigeben(vermerkt.bestand)).not.toThrow();
  });
});

describe('a reversal counts from its own day on (NA-9)', () => {
  it('on a day before the reversal the payment still settles the note', () => {
    const z1 = zahlen(vermerkt.bestand, cent, '2026-11-25');
    const st = zahlungStornieren(z1.bestand, neu, z1.id, '2026-12-10', wer).bestand;
    const offenAm = (tag: Tag) =>
      einzugStaende(st, tag)
        .find((e) => e.id === vermerkt.id)
        ?.posten.find((p) => p.mitgliedschaftId === mid);
    expect(offenAm('2026-12-01')?.offenCent).toBe(0);
    expect(offenAm('2026-12-01')?.zahlungStorniert).toBeFalsy();
    // from the reversal day on the note is open again
    expect(offenAm('2026-12-10')?.offenCent).toBe(cent);
  });
});

describe('with the exchange file', () => {
  it('a release goes through export and strict reading and takes effect on the other device', async () => {
    const frei = freigeben(vermerkt.bestand);
    const text = austauschText(await aenderungenExportieren(frei, undefined, 'A', wer.am));
    const paket = await austauschLesen(text);
    const ein = paketAlsVorschlaegeEinspielen(bestand, paket, wer);
    expect(ein.abgelehnt).toEqual([]);
    let b = ein.bestand;
    for (const v of offeneVorschlaege(b)) b = vorschlagBestaetigen(b, v.id, `ok-${v.id}`, wer);
    expect(einzugsverlauf(b)[0]?.freigaben.has(mid)).toBe(true);
    expect(zeileVon(b)?.posten.betragCent).toBe(cent);
  });

  it('every field a note or a release writes is a valid field name', () => {
    const b = freigeben(vermerkt.bestand);
    const felder = b.protokoll.slice(bestand.protokoll.length).map((a) => a.feld);
    expect(felder.length).toBeGreaterThan(0);
    expect(felder.filter((f) => !istFeldname(f))).toEqual([]);
  });

  it('writing a field name the exchange file would refuse fails at once', () => {
    for (const feld of ['frei:mitgliedschaft:1', 'a-b', '1a', '__proto__', ''])
      expect(() =>
        aendern(
          vermerkt.bestand,
          neu(),
          vermerkt.id,
          feld,
          [{ wert: true, erfasstAm: wer.am, quelle: 'app' }],
          wer,
        ),
      ).toThrow(BestandFehler);
  });
});

describe('with the sync', () => {
  const ctx = (geraet: string, nr: number): VorgangKontext => ({
    verein: 'v-1',
    geraet,
    nr,
    basis: 0,
    basisKette: '',
    benutzer: 'tester',
    geraetezeit: wer.am,
    zufall: (n) => new Uint8Array(n).fill(7),
  });
  const anwenden = (s: AnwendStand, v: Vorgang) =>
    vorgangAnwenden(s, v, s.eingang + 1, { tag: '2026-11-25' });

  it('note, release and the same run noted again reach a second device', async () => {
    const a = await einzugVermerkenVorgang(ctx('A', 1), bestand, zaehler('a'), erster, angaben);
    const ids = erster.zeilen.map((x) => x.mitgliedschaftId);
    const id = String(einzugsverlauf(a.bestand)[0]?.id);
    const f = await einzugFreigebenVorgang(ctx('A', 2), a.bestand, zaehler('f'), id, ids);
    const n = await einzugVermerkenVorgang(ctx('A', 3), f.bestand, zaehler('n'), erster, angaben);
    expect(n.vorgang.kopf.eindeutig[0]).toBe(`${a.vorgang.kopf.eindeutig[0]}#1`);
    let s = anwendStandNeu(bestand);
    for (const [i, v] of [a.vorgang, f.vorgang, n.vorgang].entries()) {
      const r = anwenden(s, v);
      expect(r.ergebnisse[0]?.ausgang.art).toBe('uebernommen');
      s = r.stand;
      expect(lauf(s.bestand).zeilen.length).toBe(i === 1 ? ids.length : 0);
    }
  });
  // NA-4: two devices that did not see each other's note collect the same member on different days
  it('two offline devices noting the same member on different days: the second becomes a proposal', async () => {
    const a = await einzugVermerkenVorgang(ctx('A', 1), bestand, zaehler('a'), erster, angaben);
    const b = await einzugVermerkenVorgang(ctx('B', 1), bestand, zaehler('b'), erster, {
      ausfuehrungsdatum: '2026-11-24',
      dateiname: 'einzug-2026-11-24.xml',
    });
    const s1 = anwenden(anwendStandNeu(bestand), a.vorgang);
    expect(s1.ergebnisse[0]?.ausgang.art).toBe('uebernommen');
    const s2 = anwenden(s1.stand, b.vorgang);
    const ausgang = s2.ergebnisse[0]?.ausgang;
    expect(ausgang?.art).toBe('vorschlag');
    expect(ausgang && 'grund' in ausgang ? ausgang.grund : '').toContain('anderen Gerät');
    expect(einzugsverlauf(s2.stand.bestand)).toHaveLength(1);
    expect(b.vorgang.kopf.eindeutig).toContain(`einzug-posten:${mid}:0`);
  });

  it('after a release the member can be noted again, from another device too', async () => {
    const a = await einzugVermerkenVorgang(ctx('A', 1), bestand, zaehler('a'), erster, angaben);
    const id = String(einzugsverlauf(a.bestand)[0]?.id);
    const f = await einzugFreigebenVorgang(ctx('A', 2), a.bestand, zaehler('f'), id, [mid]);
    let s = anwendStandNeu(bestand);
    for (const v of [a.vorgang, f.vorgang]) s = anwenden(s, v).stand;
    // device B has caught up and notes a later run with the released member
    const spaeter = lauf(s.bestand, '2026-11-26');
    expect(spaeter.zeilen.map((x) => x.mitgliedschaftId)).toEqual([mid]);
    const b = await einzugVermerkenVorgang(ctx('B', 1), s.bestand, zaehler('b'), spaeter, {
      ausfuehrungsdatum: '2026-11-30',
      dateiname: 'einzug-2026-11-30.xml',
    });
    expect(b.vorgang.kopf.eindeutig).toContain(`einzug-posten:${mid}:1`);
    expect(anwenden(s, b.vorgang).ergebnisse[0]?.ausgang.art).toBe('uebernommen');
  });
});
