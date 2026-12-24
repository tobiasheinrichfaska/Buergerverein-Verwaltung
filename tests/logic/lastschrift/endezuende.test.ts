// Owner decision 2026-11-28 „Einzug“: payments from the bank statement are matched to the noted collection by
// the end-to-end id of the direct debit; without a sure match the amount is held back, never collected twice.
// The three money scenarios of the audit (R3-1 to R3-3, audit report of round 3) and the returns.
import { describe, expect, it } from 'vitest';
import { anwendStandNeu, vorgangAnwenden } from '../../../src/logic/abgleich/anwenden';
import {
  einzugVermerkenVorgang,
  ruecklastschriftBuchenVorgang,
  zahlungErfassenVorgang,
  type VorgangKontext,
} from '../../../src/logic/abgleich/fachvorgang';
import {
  aenderungenExportieren,
  austauschLesen,
  austauschText,
} from '../../../src/logic/abgleich/austausch';
import { saldoCent } from '../../../src/logic/ansichten/mitgliedDetail';
import { camtLesen } from '../../../src/logic/beitraege/camt';
import {
  kontoauszugLesen,
  zahlungenZuordnen,
  zahlungErfassen,
} from '../../../src/logic/beitraege/zahlungen';
import { einzugAusBestand } from '../../../src/logic/lastschrift/einzug';
import {
  ruecklastschriftBuchen,
  ruecklastschriftFinden,
  ruecklastschriftZeile,
} from '../../../src/logic/lastschrift/ruecklastschrift';
import {
  bisherEingezogen,
  einzugStaende,
  einzugsverlauf,
  einzugVermerken,
} from '../../../src/logic/lastschrift/verlauf';
import { mahnkandidaten } from '../../../src/logic/mahnwesen/kandidaten';
import { aendern, BestandFehler, objektAnlegen } from '../../../src/logic/modell/bestand';
import { istFeldname } from '../../../src/logic/modell/eintraege';
import type { Bestand, Tag, Wert } from '../../../src/logic/modell/typen';
import { IBAN_A } from 'sepa-lastschrift/testhilfen';
import { beispielAbbildung } from '../speicher/beispielstand';

const { bestand } = beispielAbbildung();
const glaeubiger = { name: 'Beispielverein', iban: IBAN_A, glaeubigerId: 'DE98ZZZ09999999999' };
const wer = { am: '2026-11-19T10:00:00', von: 'tester' };
const zaehler = (p = 'e') => {
  let n = 0;
  return () => `${p}${++n}`;
};
const neu = zaehler();
const lauf = (b: Bestand, tag: Tag = '2026-12-15') => einzugAusBestand(b, tag, { glaeubiger });

// note A: cut-off day 19.11., executed 23.11.
const erster = lauf(bestand, '2026-11-19');
const z = erster.zeilen[0] as (typeof erster.zeilen)[number];
const mid = z.mitgliedschaftId;
const cent = z.posten.betragCent;
const e2eA = z.posten.endeZuEndeId ?? '';
const angabenA = { ausfuehrungsdatum: '2026-11-23', dateiname: 'a.xml' };
const vermerkt = einzugVermerken(bestand, neu, erster, angabenA, wer);

const zahlen = (b: Bestand, betragCent: number, datum: Tag, e2e?: string) =>
  zahlungErfassen(
    b,
    neu,
    {
      mitgliedschaftId: mid,
      datum,
      betragCent,
      text: 'Bank',
      ...(e2e !== undefined ? { endeZuEndeId: e2e } : {}),
    },
    wer,
  );
const fordern = (b: Bestand, betragCent: number, datum: Tag, art = 'gebuehr'): Bestand => {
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
const zeileVon = (b: Bestand, tag?: Tag) =>
  lauf(b, tag).zeilen.find((x) => x.mitgliedschaftId === mid);
const gehalten = (b: Bestand, tag?: Tag) =>
  lauf(b, tag).zurueckgehalten.find((x) => x.mitgliedschaftId === mid)?.zurueckCent ?? 0;

describe('the end-to-end id', () => {
  it('is stored on the note with the cut-off day, and on the payment', () => {
    const e = einzugsverlauf(vermerkt.bestand)[0];
    expect(e?.stichtag).toBe('2026-11-19');
    expect(e?.posten.find((p) => p.mitgliedschaftId === mid)?.endeZuEndeId).toBe(e2eA);
    const p = zahlen(vermerkt.bestand, cent, '2026-11-28', e2eA);
    expect(p.bestand.objekte.get(p.id)?.felder.endeZuEndeId?.at(-1)?.wert).toBe(e2eA);
  });

  it('a later note of the same membership gets another id', () => {
    const b = fordern(vermerkt.bestand, 700, '2026-11-25');
    const id = zeileVon(b, '2026-11-26')?.posten.endeZuEndeId ?? '';
    expect(id).toMatch(/^BV-\S+-\d{8}-1$/);
    expect(id.length).toBeLessThanOrEqual(35);
  });

  it('a note whose id waits in another note is refused', () => {
    const b = fordern(vermerkt.bestand, 700, '2026-11-25');
    const kopie = { ...lauf(b, '2026-11-26') };
    const falsch = {
      ...kopie,
      zeilen: kopie.zeilen.map((x) => ({ ...x, posten: { ...x.posten, endeZuEndeId: e2eA } })),
    };
    expect(() =>
      einzugVermerken(b, neu, falsch, { ausfuehrungsdatum: '2026-12-05', dateiname: 'b.xml' }, wer),
    ).toThrow(/End-to-End-Referenz/);
  });
});

describe('R3-1: a new fee, then the collection money', () => {
  // note 30 € executed 23.11., fee 7 € on 25.11., the collection's money booked on 28.11.
  const mitGebuehr = fordern(vermerkt.bestand, 700, '2026-11-25');

  it('with the end-to-end id the fee is collected (before the fix: never)', () => {
    const b = zahlen(mitGebuehr, cent, '2026-11-28', e2eA).bestand;
    expect(gehalten(b)).toBe(0);
    expect(zeileVon(b)?.posten.betragCent).toBe(700);
  });

  it('without a reference the rule holds the doubtful amount back, it never collects twice', () => {
    const b = zahlen(mitGebuehr, cent, '2026-11-28').bestand;
    const offen = saldoCent(
      [...b.objekte.values()].filter(
        (o) => o.art === 'kontobuchung' && o.bezug.mitgliedschaftId === mid,
      ),
      '2026-12-15',
    );
    expect(offen).toBe(700);
    expect(zeileVon(b)).toBeUndefined();
    expect(gehalten(b)).toBe(700);
  });
});

describe('R3-2: the money of A booked during the lead time of B', () => {
  // A 30 € (23.11.); claim 7 € on 25.11.; run B on 26.11. over 7 €, executed 05.12.
  const b1 = fordern(vermerkt.bestand, 700, '2026-11-25', 'soll');
  const laufB = lauf(b1, '2026-11-26');
  const zB = laufB.zeilen.find((x) => x.mitgliedschaftId === mid);
  const notB = einzugVermerken(
    b1,
    neu,
    laufB,
    { ausfuehrungsdatum: '2026-12-05', dateiname: 'b.xml' },
    wer,
  );
  const stand = (b: Bestand, id: string) =>
    einzugStaende(b, '2027-01-15')
      .find((e) => e.id === id)
      ?.posten.find((p) => p.mitgliedschaftId === mid)?.offenCent;
  const naechstesJahr = (b: Bestand) =>
    zeileVon(fordern(b, 3000, '2027-01-01', 'soll'), '2027-01-15')?.posten.betragCent;

  it('B collects only the new claim', () => {
    expect(zB?.posten.betragCent).toBe(700);
  });

  it('with the end-to-end ids: B settled, the next year collected in full (before: 23 instead of 30 €)', () => {
    let b = zahlen(notB.bestand, cent, '2026-11-30', e2eA).bestand;
    b = zahlen(b, 700, '2026-12-07', zB?.posten.endeZuEndeId ?? '').bestand;
    expect(stand(b, notB.id)).toBe(0);
    expect(stand(b, vermerkt.id)).toBe(0);
    expect(naechstesJahr(b)).toBe(3000);
  });

  it('without references the rule gets it right too: B takes its claim out on its cut-off day', () => {
    let b = zahlen(notB.bestand, cent, '2026-11-30').bestand;
    b = zahlen(b, 700, '2026-12-07').bestand;
    expect(stand(b, notB.id)).toBe(0);
    expect(naechstesJahr(b)).toBe(3000);
  });
});

describe('R3-3: a claim between the cut-off day and the execution day', () => {
  // cut-off day 19.11., fee 7 € on 21.11. (not in A), executed 23.11.; the member transfers 7 € on 25.11.
  const b = zahlen(fordern(vermerkt.bestand, 700, '2026-11-21'), 700, '2026-11-25').bestand;

  it('the transfer pays the fee, the note keeps waiting: nothing is collected twice (before: 7 € again)', () => {
    expect(zeileVon(b)).toBeUndefined();
    expect(gehalten(b)).toBe(cent);
  });

  it('the collection money with its id then settles the note', () => {
    const r = zahlen(b, cent, '2026-11-28', e2eA).bestand;
    expect(gehalten(r)).toBe(0);
    expect(zeileVon(r)).toBeUndefined();
  });
});

describe('a payment with an id settles only its own item', () => {
  it('the money of a released item settles no other note', () => {
    // the user released A too early; A's money comes after all, while B waits
    const ids = einzugsverlauf(vermerkt.bestand).flatMap((e) =>
      e.posten.map((p) => p.mitgliedschaftId),
    );
    const frei = aendern(
      vermerkt.bestand,
      neu(),
      vermerkt.id,
      `frei_${ids.indexOf(mid)}`,
      [{ wert: true, erfasstAm: wer.am, quelle: 'app' }],
      wer,
    );
    const b1 = fordern(frei, 700, '2026-11-25', 'soll');
    const laufB = lauf(b1, '2026-11-26');
    const notB = einzugVermerken(
      b1,
      neu,
      laufB,
      { ausfuehrungsdatum: '2026-12-05', dateiname: 'b.xml' },
      wer,
    );
    const b = zahlen(notB.bestand, cent, '2026-12-08', e2eA).bestand;
    expect(gehalten(b)).toBeGreaterThan(0);
  });

  it('a damaged note without ids and cut-off day is held back and settled by the rule', () => {
    const alt = (s: string) =>
      JSON.stringify(
        (JSON.parse(s) as Record<string, unknown>[]).map((p) => {
          const kopie = { ...p };
          delete kopie.e2e;
          return kopie;
        }),
      );
    const o = vermerkt.bestand.objekte.get(vermerkt.id);
    if (!o) throw new Error('kein Vermerk');
    const json = String(o.felder.mitgliedschaften?.at(-1)?.wert);
    const ohne: Bestand = {
      ...vermerkt.bestand,
      objekte: new Map(vermerkt.bestand.objekte).set(vermerkt.id, {
        ...o,
        felder: {
          ausfuehrungsdatum: o.felder.ausfuehrungsdatum ?? [],
          dateiname: o.felder.dateiname ?? [],
          summeCent: o.felder.summeCent ?? [],
          mitgliedschaften: [{ wert: alt(json), erfasstAm: wer.am, quelle: 'app' }],
        },
      }),
    };
    expect(einzugsverlauf(ohne)[0]?.stichtag).toBeUndefined();
    expect(gehalten(ohne)).toBe(cent);
    expect(gehalten(zahlen(ohne, cent, '2026-11-23').bestand)).toBe(0);
  });
});

describe('the bank statement', () => {
  const camt = (zeilen: string) =>
    camtLesen(
      `<?xml version="1.0"?><Document><BkToCstmrStmt><Stmt><Acct><Id><IBAN>${IBAN_A}</IBAN></Id></Acct>${zeilen}</Stmt></BkToCstmrStmt></Document>`,
    );
  const eintrag = (dc: 'CRDT' | 'DBIT', betrag: string, e2e: string, extra = '') =>
    `<Ntry><Amt Ccy="EUR">${betrag}</Amt><CdtDbtInd>${dc}</CdtDbtInd><BookgDt><Dt>2026-11-28</Dt></BookgDt><AcctSvcrRef>R-${e2e}-${dc}</AcctSvcrRef><NtryDtls><TxDtls><Refs><EndToEndId>${e2e}</EndToEndId></Refs>${extra}</TxDtls></NtryDtls></Ntry>`;
  const euro = (c: number) => (c / 100).toFixed(2);

  it('a credit with the id of a noted item proposes its membership surely', () => {
    const a = camt(eintrag('CRDT', euro(cent), e2eA));
    const zu = zahlungenZuordnen(vermerkt.bestand, a, '2026-11-28')[0];
    expect(zu?.vorschlag?.mitgliedschaftId).toBe(mid);
    expect(zu?.vorschlag?.gruende).toContain('lastschrift');
    expect(zu?.sicherheit).toBe('hoch');
  });

  it('a CSV takes the id from the column „Kundenreferenz (End-to-End)“ or from EREF+ in the purpose', () => {
    const csv = kontoauszugLesen(
      `Buchungstag;Betrag;Verwendungszweck;Kundenreferenz (End-to-End)\n28.11.2026;30,00;Beitrag;${e2eA}\n28.11.2026;7,00;EREF+${e2eA}-1 MREF+X;\n28.11.2026;5,00;Spende;\n`,
    );
    expect(csv.fehler).toEqual([]);
    expect(csv.zeilen.map((x) => x.endToEndId)).toEqual([e2eA, `${e2eA}-1`, undefined]);
  });

  it('a return flagged as reversal (DBIT, RvslInd) is a return, not an incoming payment', () => {
    const a = camtLesen(
      `<?xml version="1.0"?><Document><BkToCstmrStmt><Stmt>${eintrag(
        'DBIT',
        euro(cent),
        e2eA,
      ).replace(
        '</CdtDbtInd>',
        '</CdtDbtInd><RvslInd>true</RvslInd>',
      )}</Stmt></BkToCstmrStmt></Document>`,
    );
    expect(a.zeilen[0]?.betragCent).toBe(-cent);
    const bezahlt = zahlen(vermerkt.bestand, cent, '2026-11-28', e2eA).bestand;
    expect(zahlungenZuordnen(bezahlt, a, '2026-11-30')[0]?.vorschlag).toBeUndefined();
    const zeile = a.zeilen[0] as (typeof a.zeilen)[number];
    expect(ruecklastschriftZeile(bezahlt, zeile)?.suche.ok).toBe(true);
  });

  it('reads the charges of a return when the bank states them', () => {
    const a = camt(
      eintrag(
        'DBIT',
        euro(cent + 300),
        e2eA,
        '<Chrgs><Amt Ccy="EUR">3.00</Amt></Chrgs><RtrInf><Rsn><Cd>AC04</Cd></Rsn></RtrInf>',
      ),
    );
    expect(a.zeilen[0]).toMatchObject({ ruecklastschrift: true, gebuehrCent: 300 });
    const ohne = camt(
      eintrag('DBIT', euro(cent), e2eA, '<RtrInf><Rsn><Cd>MD06</Cd></Rsn></RtrInf>'),
    );
    expect(ohne.zeilen[0]?.gebuehrCent).toBeUndefined();
  });
});

describe('a returned debit', () => {
  const bezahlt = zahlen(vermerkt.bestand, cent, '2026-11-28', e2eA);
  const rueck = { endeZuEndeId: e2eA, datum: '2026-12-02', gebuehrCent: 300, grund: 'AC04' };

  it('reverses the payment, books the fee, ends the item and marks the mandate', () => {
    const r = ruecklastschriftBuchen(bezahlt.bestand, neu, rueck, wer);
    const neue = [...r.bestand.objekte.values()].filter(
      (o) => o.art === 'kontobuchung' && !bezahlt.bestand.objekte.has(o.id),
    );
    expect(neue.map((o) => o.felder.art?.at(-1)?.wert).sort()).toEqual(['gebuehr', 'soll']);
    expect(neue.find((o) => o.bezug.stornoVon === bezahlt.id)).toBeDefined();
    const e = einzugStaende(r.bestand, '2026-12-15').find((x) => x.id === vermerkt.id);
    expect(e?.posten.find((p) => p.mitgliedschaftId === mid)).toMatchObject({
      offenCent: 0,
      ruecklastschrift: '2026-12-02',
    });
    expect(r.bestand.objekte.get(z.mandatId)?.felder.ruecklastschriftAm?.at(-1)?.wert).toBe(
      '2026-12-02',
    );
    // decision 9: not collected blindly again; decision 8: dunned instead
    const run = lauf(r.bestand);
    expect(run.zeilen.some((x) => x.mitgliedschaftId === mid)).toBe(false);
    expect(run.ausgeschlossen.find((x) => x.mitgliedschaftId === mid)?.grund).toBe(
      'MANDAT_RUECKLASTSCHRIFT',
    );
    const k = mahnkandidaten(r.bestand, '2027-03-01').find((x) => x.mitgliedschaftId === mid);
    expect(k?.grund).not.toBe('lastschrift');
    // owner decision 29: a returned debit was presented, so it still counts as use of the mandate
    expect(bisherEingezogen(r.bestand).has(z.mandatId)).toBe(true);
  });

  it('is booked once only', () => {
    const r = ruecklastschriftBuchen(bezahlt.bestand, neu, rueck, wer);
    expect(() => ruecklastschriftBuchen(r.bestand, neu, rueck, wer)).toThrow(BestandFehler);
    expect(ruecklastschriftFinden(r.bestand, e2eA).ok).toBe(false);
  });

  it('afterwards the credit row of the same collection needs „trotzdem“, in both orders', () => {
    const gutschrift = {
      zeilen: [
        {
          zeile: 2,
          datum: '2026-11-28',
          betragCent: cent,
          verwendungszweck: 'Beitrag',
          name: '',
          iban: '',
          endToEndId: e2eA,
        },
      ],
      fehler: [],
    };
    const zu = (b: Bestand) => zahlungenZuordnen(b, gutschrift, '2026-12-15')[0];
    expect(zu(vermerkt.bestand)?.schonGebucht).toBe(false);
    // return booked first (statement read newest first), and payment then return
    for (const b of [vermerkt.bestand, bezahlt.bestand]) {
      const r = ruecklastschriftBuchen(b, neu, rueck, wer);
      expect(zu(r.bestand)?.schonGebucht).toBe(true);
      expect(zu(r.bestand)?.schonText).toMatch(/Rücklastschrift gebucht/);
      expect(zu(r.bestand)?.bereitsGebucht).toBeUndefined();
    }
  });

  it('without the payment booked yet it ends the item and marks the mandate, nothing to reverse', () => {
    const r = ruecklastschriftBuchen(vermerkt.bestand, neu, { ...rueck, gebuehrCent: 0 }, wer);
    expect(gehalten(r.bestand)).toBe(0);
    const neue = [...r.bestand.objekte.values()].filter(
      (o) => o.art === 'kontobuchung' && !vermerkt.bestand.objekte.has(o.id),
    );
    expect(neue).toEqual([]);
  });

  it('an id nobody knows books nothing: no sure match', () => {
    expect(() =>
      ruecklastschriftBuchen(
        bezahlt.bestand,
        neu,
        { ...rueck, endeZuEndeId: 'BV-9-20261123' },
        wer,
      ),
    ).toThrow(/weder einen vermerkten Einzug/);
    expect(() =>
      ruecklastschriftBuchen(bezahlt.bestand, neu, { ...rueck, gebuehrCent: -1 }, wer),
    ).toThrow(BestandFehler);
  });

  it('the page view says what booking does and takes the fee from the statement', () => {
    const v = ruecklastschriftZeile(bezahlt.bestand, {
      datum: '2026-12-02',
      betragCent: -(cent + 300),
      endToEndId: e2eA,
      ruecklastschrift: true,
      gebuehrCent: 300,
    });
    expect(v?.suche.ok).toBe(true);
    expect(v?.gebuehrCent).toBe(300);
    expect(v?.text).toContain('storniert');
    expect(ruecklastschriftZeile(bezahlt.bestand, { datum: '2026-12-02', betragCent: 500 })).toBe(
      undefined,
    );
    // an outgoing row that is no return of ours
    expect(
      ruecklastschriftZeile(bezahlt.bestand, { datum: '2026-12-02', betragCent: -500 }),
    ).toBeUndefined();
  });
});

describe('a placeholder is no end-to-end id', () => {
  it('camt and CSV rows carry none', () => {
    const camt = camtLesen(
      `<?xml version="1.0"?><Document><BkToCstmrStmt><Stmt><Ntry><Amt Ccy="EUR">30.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><BookgDt><Dt>2026-11-28</Dt></BookgDt><NtryDtls><TxDtls><Refs><EndToEndId>NOTPROVIDED</EndToEndId></Refs></TxDtls></NtryDtls></Ntry></Stmt></BkToCstmrStmt></Document>`,
    );
    expect(camt.zeilen[0]?.endToEndId).toBe('');
    const csv = kontoauszugLesen(
      'Buchungstag;Betrag;Verwendungszweck;Kundenreferenz (End-to-End)\n28.11.2026;30,00;Beitrag;NOTPROVIDED\n28.11.2026;30,00;EREF+BV-1;NONREF\n28.11.2026;30,00;EREF+NONREF;\n',
    );
    expect(csv.zeilen.map((x) => x.endToEndId)).toEqual([undefined, 'BV-1', undefined]);
  });

  it('offers no return for it, even when an old payment stores it', () => {
    const alt = zahlen(vermerkt.bestand, cent, '2026-11-28');
    const b = aendern(
      alt.bestand,
      neu(),
      alt.id,
      'endeZuEndeId',
      [{ wert: 'NOTPROVIDED', erfasstAm: wer.am, quelle: 'app' }],
      wer,
    );
    expect(ruecklastschriftFinden(b, 'NOTPROVIDED').ok).toBe(false);
    const zeile = { datum: '2026-12-02', betragCent: -8810, endToEndId: 'NOTPROVIDED' };
    expect(ruecklastschriftZeile(b, zeile)).toBeUndefined();
    const neue = zahlen(vermerkt.bestand, cent, '2026-11-28', 'NOTPROVIDED');
    expect(neue.bestand.objekte.get(neue.id)?.felder.endeZuEndeId).toBeUndefined();
  });
});

describe('with the sync and the exchange file', () => {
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

  it('note, payment with its id and the return reach a second device unchanged', async () => {
    const a = await einzugVermerkenVorgang(ctx('A', 1), bestand, zaehler('a'), erster, angabenA);
    const p = await zahlungErfassenVorgang(ctx('A', 2), a.bestand, zaehler('p'), {
      mitgliedschaftId: mid,
      datum: '2026-11-28',
      betragCent: cent,
      text: 'Bank',
      endeZuEndeId: e2eA,
    });
    const r = await ruecklastschriftBuchenVorgang(ctx('A', 3), p.bestand, zaehler('r'), {
      endeZuEndeId: e2eA,
      datum: '2026-12-02',
      gebuehrCent: 300,
    });
    expect(r.vorgang.kopf.eindeutig).toContain(`ruecklastschrift:${e2eA}`);
    let s = anwendStandNeu(bestand);
    for (const v of [a.vorgang, p.vorgang, r.vorgang]) {
      const x = vorgangAnwenden(s, v, s.eingang + 1, { tag: '2026-12-02' });
      expect(x.ergebnisse[0]?.ausgang.art).toBe('uebernommen');
      s = x.stand;
    }
    expect(lauf(s.bestand).ausgeschlossen.find((x) => x.mitgliedschaftId === mid)?.grund).toBe(
      'MANDAT_RUECKLASTSCHRIFT',
    );
    // a second device booking the same return collides
    const zweit = await ruecklastschriftBuchenVorgang(ctx('B', 1), p.bestand, zaehler('q'), {
      endeZuEndeId: e2eA,
      datum: '2026-12-03',
      gebuehrCent: 300,
    });
    expect(
      vorgangAnwenden(s, zweit.vorgang, s.eingang + 1, { tag: '2026-12-03' }).ergebnisse[0]?.ausgang
        .art,
    ).toBe('vorschlag');
  });

  it('every field the return writes is a valid field name and survives the exchange file', async () => {
    const bezahlt = zahlen(vermerkt.bestand, cent, '2026-11-28', e2eA);
    const r = ruecklastschriftBuchen(
      bezahlt.bestand,
      neu,
      { endeZuEndeId: e2eA, datum: '2026-12-02', gebuehrCent: 300 },
      wer,
    );
    const felder = r.bestand.protokoll.slice(bestand.protokoll.length).map((x) => x.feld);
    expect(felder).toEqual(
      expect.arrayContaining(['endeZuEndeId', 'stichtag', 'ruecklastschriftAm']),
    );
    expect(felder.filter((f) => !istFeldname(f))).toEqual([]);
    const text = austauschText(await aenderungenExportieren(r.bestand, undefined, 'A', wer.am));
    await expect(austauschLesen(text)).resolves.toBeDefined();
  });
});
