import { describe, expect, it } from 'vitest';
import { aendern, objektAnlegen, type Wer } from '../../../src/logic/modell/bestand';
import { wertAm } from '../../../src/logic/modell/eintraege';
import { LEERER_BESTAND, type Bestand, type Wert } from '../../../src/logic/modell/typen';
import {
  euro,
  kandidatenAlsCsv,
  mahnkandidaten,
  mahnungen,
  offenePosten,
  tageZwischen,
} from '../../../src/logic/mahnwesen/kandidaten';
import {
  MahnFehler,
  mahnkonfiguration,
  mahnkonfigurationSetzen,
  platzhalterPruefen,
  STANDARD_STUFEN,
  vorlageFuer,
  stufenPruefen,
} from '../../../src/logic/mahnwesen/konfiguration';
import {
  mahnlaeufe,
  mahnlaufBuchen,
  mahnlaufRueckgaengig,
} from '../../../src/logic/mahnwesen/lauf';
import {
  alsText,
  mahnschreiben,
  mahnschreibenFuer,
  uebersprungenText,
  vorlageFuellen,
} from '../../../src/logic/mahnwesen/schreiben';
import { rueckstaende } from '../../../src/logic/beitraege/rueckstaende';
import { beispielAbbildung } from '../speicher/beispielstand';

const wer: Wer = { am: '2026-11-20T10:00:00', von: 'anna', geraet: 'pc' };
const zaehler = () => {
  let n = 0;
  return () => `t${++n}`;
};
const vorlage = (n: number) => vorlageFuer(mahnkonfiguration(LEERER_BESTAND, '2026-01-01'), n);
const eintrag = (wert: Wert) => ({ wert, erfasstAm: wer.am, quelle: 'app' as const });

/** A tiny stock: person `p` (Frau Muster), membership `m1` (Nr. 1) with bookings. */
function bestandMit(
  buchungen: readonly [string, string, number][], // [Tag, art, cent]
  extra: (b: Bestand, z: () => string) => Bestand = (b) => b,
): Bestand {
  const z = zaehler();
  let b = LEERER_BESTAND;
  const setze = (id: string, feld: string, wert: Wert) => {
    b = aendern(b, `s-${z()}`, id, feld, [eintrag(wert)], wer);
  };
  b = objektAnlegen(b, 'p', 'person');
  setze('p', 'vorname', 'Erika');
  setze('p', 'nachname', 'Muster');
  setze('p', 'anrede', 'Frau');
  b = objektAnlegen(b, 'm1', 'mitgliedschaft');
  setze('m1', 'mitgliedsnummer', '1');
  setze('m1', 'zahlerPersonId', 'p');
  b = objektAnlegen(b, 't1', 'teilnahme', { mitgliedschaftId: 'm1', personId: 'p' });
  setze('t1', 'rolle', 'haupt');
  buchungen.forEach(([datum, art, cent], i) => {
    const id = `k${i}`;
    b = objektAnlegen(b, id, 'kontobuchung', { mitgliedschaftId: 'm1', personId: 'p' });
    setze(id, 'datum', datum);
    setze(id, 'art', art);
    setze(id, 'betragCent', cent);
    setze(id, 'text', `Beitrag ${i}`);
  });
  b = objektAnlegen(b, 'verein', 'verein');
  setze('verein', 'name', 'Bürgerverein Beispiel');
  setze('verein', 'iban', 'DE02120300000000202051');
  setze('verein', 'bic', 'BYLADEM1001');
  return extra(b, z);
}

/** Makes `m1` collectable: Zahlart s, bank account with an IBAN, a mandate `md` with reference and day. */
function einziehbar(b: Bestand, z: () => string, referenz = 'M-1'): Bestand {
  let r = aendern(b, `e-${z()}`, 'm1', 'zahlart', [eintrag('s')], wer);
  r = objektAnlegen(r, 'bk', 'bankverbindung', { personId: 'p' });
  r = aendern(r, `e-${z()}`, 'bk', 'iban', [eintrag('DE02120300000000202051')], wer);
  r = objektAnlegen(r, 'md', 'mandat', { mitgliedschaftId: 'm1', bankverbindungId: 'bk' });
  r = aendern(r, `e-${z()}`, 'md', 'referenz', [eintrag(referenz)], wer);
  return aendern(r, `e-${z()}`, 'md', 'datum', [eintrag('2025-12-01')], wer);
}

describe('days and money', () => {
  it('counts whole days across month and year ends', () => {
    expect(tageZwischen('2026-12-31', '2027-01-01')).toBe(1);
    expect(tageZwischen('2026-02-01', '2026-03-01')).toBe(28);
  });
  it('formats euro the German way', () => {
    expect(euro(123456)).toBe('1.234,56 €');
    expect(euro(5)).toBe('0,05 €');
  });
});

describe('open items: payments go to the oldest first', () => {
  it('a payment covers the oldest item and part of the next', () => {
    const b = bestandMit([
      ['2026-01-01', 'soll', 3000],
      ['2026-02-01', 'soll', 3000],
      ['2026-03-01', 'soll', 3000],
      ['2026-02-15', 'zahlung', 4000],
    ]);
    const p = offenePosten(b, 'm1', '2026-06-01');
    expect(p.map((x) => [x.faellig, x.offenCent])).toEqual([
      ['2026-02-01', 2000],
      ['2026-03-01', 3000],
    ]);
  });
  it('a later payment does not count before its day', () => {
    const b = bestandMit([
      ['2026-01-01', 'soll', 3000],
      ['2026-05-01', 'zahlung', 3000],
    ]);
    expect(offenePosten(b, 'm1', '2026-04-30')).toHaveLength(1);
    expect(offenePosten(b, 'm1', '2026-05-01')).toHaveLength(0);
  });
  it('a donation is neither debit nor payment; a credit note pays', () => {
    const b = bestandMit([
      ['2026-01-01', 'soll', 3000],
      ['2026-01-02', 'spende', 9999],
      ['2026-01-03', 'soll', -1000],
    ]);
    expect(offenePosten(b, 'm1', '2026-06-01')[0]?.offenCent).toBe(2000);
  });
});

describe('open items: a reversed fee run', () => {
  it('drops with its counter booking, so an older debt keeps its age', () => {
    const b = bestandMit(
      [
        ['2025-01-01', 'soll', 3000],
        ['2026-01-01', 'soll', 3000],
      ],
      (alt, z) => {
        let r = objektAnlegen(alt, 'st', 'kontobuchung', {
          mitgliedschaftId: 'm1',
          personId: 'p',
          storniertId: 'k1',
        });
        for (const [feld, wert] of [
          ['datum', '2026-01-01'],
          ['art', 'stornoSoll'],
          ['betragCent', 3000],
        ] as const)
          r = aendern(r, `st-${z()}`, 'st', feld, [eintrag(wert)], wer);
        return r;
      },
    );
    expect(offenePosten(b, 'm1', '2026-01-10').map((x) => [x.faellig, x.offenCent])).toEqual([
      ['2025-01-01', 3000],
    ]);
    expect(rueckstaende(b, '2026-01-10').zeilen[0]?.aeltesteForderung).toBe('2025-01-01');
  });
});

describe('levels by days', () => {
  const b = bestandMit([['2026-01-01', 'soll', 3000]]);
  const stufeAm = (tag: string) => mahnkandidaten(b, tag)[0]?.stufe ?? 0;
  it('uses the border days 14 / 28 / 42', () => {
    expect(mahnkandidaten(b, '2026-01-14')).toHaveLength(0); // 13 days
    expect(stufeAm('2026-01-15')).toBe(1); // exactly 14
    expect(stufeAm('2026-01-28')).toBe(1); // 27
    expect(stufeAm('2026-01-29')).toBe(2); // 28
    expect(stufeAm('2026-02-11')).toBe(2); // 41
    expect(stufeAm('2026-02-12')).toBe(3); // 42
    expect(stufeAm('2027-01-01')).toBe(3);
  });
  it('knows age, amount, contact person and deadline', () => {
    const k = mahnkandidaten(b, '2026-01-15')[0];
    expect(k).toMatchObject({
      art: 'mahnen',
      alterTage: 14,
      saldoCent: 3000,
      name: 'Erika Muster',
      mitgliedsnummer: '1',
      stufenBezeichnung: 'Zahlungserinnerung',
      frist: '2026-01-29',
    });
  });
  it('minimum balance: not above 5 € is left alone', () => {
    expect(mahnkandidaten(bestandMit([['2026-01-01', 'soll', 500]]), '2026-06-01')).toHaveLength(0);
    expect(mahnkandidaten(bestandMit([['2026-01-01', 'soll', 501]]), '2026-06-01')).toHaveLength(1);
  });
  it('the age comes from the oldest item still open', () => {
    const c = bestandMit([
      ['2026-01-01', 'soll', 3000],
      ['2026-03-01', 'soll', 3000],
      ['2026-01-10', 'zahlung', 3000],
    ]);
    const k = mahnkandidaten(c, '2026-03-20')[0];
    expect(k?.aeltesteFaelligkeit).toBe('2026-03-01');
    expect(k?.stufe).toBe(1);
  });
});

describe('notes instead of dunning', () => {
  it('a left member and a direct-debit payer get a note', () => {
    const links = bestandMit([['2026-01-01', 'soll', 3000]], (b, z) =>
      aendern(b, `s-${z()}`, 'm1', 'austritt', [eintrag('2026-02-01')], wer),
    );
    const k = mahnkandidaten(links, '2026-06-01')[0];
    expect(k).toMatchObject({ art: 'hinweis', grund: 'ausgetreten' });
    const mandat = bestandMit([['2026-01-01', 'soll', 3000]], einziehbar);
    expect(mahnkandidaten(mandat, '2026-06-01')[0]).toMatchObject({
      art: 'hinweis',
      grund: 'lastschrift',
    });
  });

  // GLD-5 (owner decision 8): only who the direct debit really collects waits for it
  it('a mandate the direct debit cannot use does not stop dunning', () => {
    const mit = (extra: (b: Bestand, z: () => string) => Bestand) =>
      mahnkandidaten(
        bestandMit([['2026-01-01', 'soll', 3000]], (b, z) => extra(einziehbar(b, z), z)),
        '2026-06-01',
      )[0];
    // another Zahlart
    expect(
      mit((b, z) => aendern(b, `s-${z()}`, 'm1', 'zahlart', [eintrag('r')], wer)),
    ).toMatchObject({
      art: 'mahnen',
    });
    // returned debit: the mandate is marked
    expect(
      mit((b, z) =>
        aendern(b, `s-${z()}`, 'md', 'ruecklastschriftAm', [eintrag('2026-03-01')], wer),
      ),
    ).toMatchObject({ art: 'mahnen' });
    // ended mandate
    expect(
      mit((b, z) => aendern(b, `s-${z()}`, 'md', 'beendetAm', [eintrag('2026-03-01')], wer)),
    ).toMatchObject({ art: 'mahnen' });
    // a reference only (no bank account): before GLD-5 this alone gave „Einzug abwarten“
    expect(
      mahnkandidaten(
        bestandMit([['2026-01-01', 'soll', 3000]], (b, z) => {
          const r = objektAnlegen(b, 'md', 'mandat', { mitgliedschaftId: 'm1' });
          return aendern(r, `s-${z()}`, 'md', 'referenz', [eintrag('M-1')], wer);
        }),
        '2026-06-01',
      )[0],
    ).toMatchObject({ art: 'mahnen' });
  });
  it('an item without a day cannot be aged', () => {
    const b = bestandMit([['', 'soll', 3000]]);
    expect(mahnkandidaten(b, '2026-06-01')[0]).toMatchObject({
      art: 'hinweis',
      grund: 'faelligkeit-unbekannt',
    });
  });
  it('notes cannot be booked', () => {
    const b = bestandMit([['2026-01-01', 'soll', 3000]], (x, z) =>
      aendern(x, `s-${z()}`, 'm1', 'austritt', [eintrag('2026-02-01')], wer),
    );
    expect(() =>
      mahnlaufBuchen(b, zaehler(), mahnkandidaten(b, '2026-06-01'), '2026-06-01', wer),
    ).toThrow(MahnFehler);
  });
});

describe('run, no double dunning, undo', () => {
  const b0 = bestandMit([['2026-01-01', 'soll', 3000]]);
  it('books one dunning per candidate with all its fields', () => {
    const r = mahnlaufBuchen(b0, zaehler(), mahnkandidaten(b0, '2026-01-15'), '2026-01-15', wer);
    const m = mahnungen(r.bestand);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({
      stufe: 1,
      datum: '2026-01-15',
      betragCent: 3000,
      frist: '2026-01-29',
      aktiv: true,
      laufId: r.laufId,
      mitgliedschaftId: 'm1',
    });
    expect(r.bestand.objekte.get(r.mahnungIds[0] ?? '')?.art).toBe('mahnung');
    // the debt itself is untouched: no booking was made
    expect(offenePosten(r.bestand, 'm1', '2026-01-15')).toHaveLength(1);
    expect(mahnlaeufe(r.bestand)).toEqual([
      { laufId: r.laufId, datum: '2026-01-15', anzahl: 1, aktiv: 1, summeCent: 3000 },
    ]);
  });
  it('the same level is not dunned twice; the next one waits for the deadline', () => {
    const r = mahnlaufBuchen(b0, zaehler(), mahnkandidaten(b0, '2026-01-15'), '2026-01-15', wer);
    expect(mahnkandidaten(r.bestand, '2026-01-20')).toHaveLength(0);
    expect(mahnkandidaten(r.bestand, '2026-01-28')).toHaveLength(0); // age 27, still level 1
    // level 2 is due at 28 days but the deadline of level 1 runs until 29.01.
    expect(mahnkandidaten(r.bestand, '2026-01-29')[0]).toMatchObject({
      art: 'hinweis',
      grund: 'frist-laeuft',
      stufe: 2,
    });
    expect(mahnkandidaten(r.bestand, '2026-01-30')[0]).toMatchObject({ art: 'mahnen', stufe: 2 });
  });
  it('a stale list is refused (all or nothing)', () => {
    const liste = mahnkandidaten(b0, '2026-01-15');
    const r = mahnlaufBuchen(b0, zaehler(), liste, '2026-01-15', wer);
    expect(() => mahnlaufBuchen(r.bestand, zaehler(), liste, '2026-01-15', wer)).toThrow(
      /veraltet/,
    );
    expect(() => mahnlaufBuchen(b0, zaehler(), [...liste, ...liste], '2026-01-15', wer)).toThrow(
      /doppelt/,
    );
    expect(() => mahnlaufBuchen(b0, zaehler(), [], '2026-01-15', wer)).toThrow(MahnFehler);
  });
  it('undoing ends the run without deleting and frees the member', () => {
    const r = mahnlaufBuchen(b0, zaehler(), mahnkandidaten(b0, '2026-01-15'), '2026-01-15', wer);
    const z = zaehler();
    const u = mahnlaufRueckgaengig(r.bestand, z, r.laufId, '2026-01-16', wer);
    expect(mahnungen(u)).toHaveLength(1);
    expect(mahnungen(u)[0]?.aktiv).toBe(false);
    const feld = u.objekte.get(r.mahnungIds[0] ?? '')?.felder.gebucht;
    expect(feld?.[0]?.gueltigBis).toBe('2026-01-15');
    expect(wertAm(feld, '2026-01-14')).toBe(true);
    expect(mahnkandidaten(u, '2026-01-16')[0]?.art).toBe('mahnen');
    expect(mahnlaeufe(u)[0]).toMatchObject({ anzahl: 1, aktiv: 0, summeCent: 0 });
    expect(() => mahnlaufRueckgaengig(u, z, r.laufId, '2026-01-17', wer)).toThrow(MahnFehler);
  });
  it('undoing on the day of the run works', () => {
    const r = mahnlaufBuchen(b0, zaehler(), mahnkandidaten(b0, '2026-01-15'), '2026-01-15', wer);
    const u = mahnlaufRueckgaengig(r.bestand, zaehler(), r.laufId, '2026-01-15', wer);
    expect(mahnungen(u)[0]?.aktiv).toBe(false);
  });
  it('a new debt after full payment starts again at level 1', () => {
    const r = mahnlaufBuchen(b0, zaehler(), mahnkandidaten(b0, '2026-01-15'), '2026-01-15', wer);
    let b = r.bestand;
    const z = zaehler();
    for (const [id, feld, wert] of [
      ['kz', 'datum', '2026-02-01'],
      ['kz', 'art', 'zahlung'],
      ['kz', 'betragCent', 3000],
      ['ks', 'datum', '2026-06-01'],
      ['ks', 'art', 'soll'],
      ['ks', 'betragCent', 3000],
    ] as [string, string, Wert][]) {
      if (!b.objekte.has(id)) b = objektAnlegen(b, id, 'kontobuchung', { mitgliedschaftId: 'm1' });
      b = aendern(b, `x-${z()}`, id, feld, [eintrag(wert)], wer);
    }
    expect(mahnkandidaten(b, '2026-06-16')[0]).toMatchObject({ art: 'mahnen', stufe: 1 });
  });
});

describe('settings', () => {
  it('defaults', () => {
    const k = mahnkonfiguration(bestandMit([]), '2026-01-01');
    expect(k.stufen).toEqual(STANDARD_STUFEN);
    expect(k.mindestbetragCent).toBe(500);
    expect(k.stufen.map((s) => s.gebuehrCent)).toEqual([0, 0, 0]);
  });
  it('stores levels, minimum and templates with validity and reads them back', () => {
    const b = bestandMit([]);
    const k = mahnkonfiguration(b, '2026-01-01');
    const stufen = k.stufen.map((s, i) =>
      i === 0 ? { ...s, nachTagen: 10, gebuehrCent: 250 } : s,
    );
    const neu = mahnkonfigurationSetzen(
      b,
      zaehler(),
      {
        stufen,
        mindestbetragCent: 1000,
        vorlagen: { 1: { betreff: 'Hallo {{name}}', text: 'Betrag {{betrag}} bis {{frist}}' } },
      },
      '2026-03-01',
      wer,
    );
    const vorher = mahnkonfiguration(neu, '2026-02-28');
    const nachher = mahnkonfiguration(neu, '2026-03-01');
    expect(vorher.stufen[0]?.nachTagen).toBe(14);
    expect(nachher.stufen[0]).toMatchObject({ nachTagen: 10, gebuehrCent: 250 });
    expect(nachher.mindestbetragCent).toBe(1000);
    expect(nachher.vorlagen[1]?.betreff).toBe('Hallo {{name}}');
    expect(neu.objekte.get('auswertung:mahnwesen')?.art).toBe('auswertung');
  });
  it('refuses wrong levels and templates', () => {
    const b = bestandMit([]);
    const ok = { stufen: STANDARD_STUFEN, mindestbetragCent: 500, vorlagen: {} };
    const setze = (k: typeof ok) => mahnkonfigurationSetzen(b, zaehler(), k, '2026-01-01', wer);
    expect(() => setze({ ...ok, mindestbetragCent: -1 })).toThrow(MahnFehler);
    expect(() =>
      setze({
        ...ok,
        stufen: [
          { stufe: 1, bezeichnung: 'a', nachTagen: 5, fristTage: 1, gebuehrCent: 0 },
          { stufe: 2, bezeichnung: 'b', nachTagen: 5, fristTage: 1, gebuehrCent: 0 },
        ],
      }),
    ).toThrow(/größer/);
    expect(() => stufenPruefen([])).toThrow(MahnFehler);
    expect(() =>
      setze({ ...ok, vorlagen: { 1: { betreff: 'x', text: 'Hallo {{vorname}}' } } }),
    ).toThrow(/unbekannter Platzhalter/);
  });
  it('an unusable stored value falls back to the default', () => {
    let b = bestandMit([]);
    b = objektAnlegen(b, 'auswertung:mahnwesen', 'auswertung');
    b = aendern(b, 'u1', 'auswertung:mahnwesen', 'stufen', [eintrag('{kaputt')], wer);
    b = aendern(b, 'u2', 'auswertung:mahnwesen', 'mindestbetragCent', [eintrag(-5)], wer);
    const k = mahnkonfiguration(b, '2026-01-01');
    expect(k.stufen).toEqual(STANDARD_STUFEN);
    expect(k.mindestbetragCent).toBe(500);
  });
  it('a changed level changes the candidates', () => {
    const b = bestandMit([['2026-01-01', 'soll', 3000]]);
    const stufen = STANDARD_STUFEN.map((s) => (s.stufe === 1 ? { ...s, nachTagen: 3 } : s));
    const neu = mahnkonfigurationSetzen(
      b,
      zaehler(),
      { stufen, mindestbetragCent: 500, vorlagen: {} },
      '2026-01-01',
      wer,
    );
    expect(mahnkandidaten(neu, '2026-01-04')[0]?.stufe).toBe(1);
    expect(mahnkandidaten(b, '2026-01-04')).toHaveLength(0);
  });
});

describe('placeholders and letters', () => {
  it('checks placeholders strictly', () => {
    expect(platzhalterPruefen('{{name}} {{ betrag }}')).toEqual(['name', 'betrag']);
    expect(() => platzhalterPruefen('{{nam}}')).toThrow(/unbekannter Platzhalter/);
    expect(() => platzhalterPruefen('{{name')).toThrow(/geschlossen/);
    expect(() => platzhalterPruefen('name}}')).toThrow(MahnFehler);
    expect(() => vorlageFuellen('{{x}}', {})).toThrow(MahnFehler);
    expect(vorlageFuellen('A {{name}}', { name: 'B' })).toBe('A B');
  });
  const b0 = bestandMit([
    ['2026-01-01', 'soll', 3000],
    ['2026-02-01', 'soll', 1500],
  ]);
  const r = mahnlaufBuchen(b0, zaehler(), mahnkandidaten(b0, '2026-03-01'), '2026-03-01', wer);
  it('writes a letter with greeting, amount, items, deadline and bank details', () => {
    const s = mahnschreiben(r.bestand, r.mahnungIds[0] ?? '', vorlage(3), '2026-03-01');
    expect(s.text).toContain('Sehr geehrte Frau Muster');
    expect(s.text).toContain('45,00 €');
    expect(s.text).toContain('- 01.01.2026  Beitrag 0  30,00 €');
    expect(s.text).toContain('- 01.02.2026  Beitrag 1  15,00 €');
    expect(s.text).toContain('IBAN DE02120300000000202051');
    expect(s.text).toContain('bis zum 15.03.2026');
    expect(s.text).not.toContain('{{');
    expect(s.betreff).toBe('2. Mahnung zur Mitgliedsnummer 1');
    expect(s.dateiname).toBe('Mahnung-1-Erika-Muster.txt');
  });
  it('prints a fee only when set; the fee is not booked', () => {
    const stufen = STANDARD_STUFEN.map((s) => ({ ...s, gebuehrCent: 250 }));
    const mitGebuehr = mahnkonfigurationSetzen(
      b0,
      zaehler(),
      { stufen, mindestbetragCent: 500, vorlagen: {} },
      '2026-01-01',
      wer,
    );
    const l = mahnlaufBuchen(
      mitGebuehr,
      zaehler(),
      mahnkandidaten(mitGebuehr, '2026-03-01'),
      '2026-03-01',
      wer,
    );
    const [s] = mahnschreibenFuer(l.bestand, l.mahnungIds, '2026-03-01').briefe;
    expect(s?.text).toContain('Mahngebühr: 2,50 €');
    expect(s?.text).toContain('Zu zahlen: 47,50 €');
    expect(offenePosten(l.bestand, 'm1', '2026-03-01').reduce((a, p) => a + p.offenCent, 0)).toBe(
      4500,
    );
  });
  it('the greeting uses the Briefanrede when there is one; direct-debit hint when a mandate exists', () => {
    let b = r.bestand;
    b = aendern(b, 'ba', 'p', 'briefanrede', [eintrag('Liebe Erika,')], wer);
    b = einziehbar(b, zaehler(), 'M-77');
    const s = mahnschreiben(b, r.mahnungIds[0] ?? '', vorlage(1), '2026-03-01');
    expect(s.text.startsWith('Liebe Erika,')).toBe(true);
    expect(s.text).toContain('Referenz M-77');
    // after a returned debit the letter does not promise a collection (GLD-5)
    const markiert = aendern(b, 'rm', 'md', 'ruecklastschriftAm', [eintrag('2026-02-20')], wer);
    expect(
      mahnschreiben(markiert, r.mahnungIds[0] ?? '', vorlage(1), '2026-03-01').text,
    ).not.toContain('Referenz M-77');
  });
  it('refuses a letter when nothing is open any more', () => {
    let b = r.bestand;
    b = objektAnlegen(b, 'kz', 'kontobuchung', { mitgliedschaftId: 'm1' });
    b = aendern(b, 'z1', 'kz', 'art', [eintrag('zahlung')], wer);
    b = aendern(b, 'z2', 'kz', 'betragCent', [eintrag(4500)], wer);
    b = aendern(b, 'z3', 'kz', 'datum', [eintrag('2026-03-02')], wer);
    expect(() => mahnschreiben(b, r.mahnungIds[0] ?? '', vorlage(1), '2026-03-02')).toThrow(
      /gegenstandslos/,
    );
  });
  it('a member who paid after the run gets no letter, the others still do (GLD-8)', () => {
    const zwei = bestandMit([['2026-01-01', 'soll', 3000]], (x) => {
      let y = objektAnlegen(x, 'p2', 'person');
      y = aendern(y, 'q1', 'p2', 'nachname', [eintrag('Beispiel')], wer);
      y = objektAnlegen(y, 'm2', 'mitgliedschaft');
      y = aendern(y, 'q2', 'm2', 'mitgliedsnummer', [eintrag('2')], wer);
      y = aendern(y, 'q3', 'm2', 'zahlerPersonId', [eintrag('p2')], wer);
      y = objektAnlegen(y, 'k2', 'kontobuchung', { mitgliedschaftId: 'm2', personId: 'p2' });
      y = aendern(y, 'q4', 'k2', 'datum', [eintrag('2026-01-01')], wer);
      y = aendern(y, 'q5', 'k2', 'art', [eintrag('soll')], wer);
      return aendern(y, 'q6', 'k2', 'betragCent', [eintrag(2000)], wer);
    });
    const lauf = mahnlaufBuchen(
      zwei,
      zaehler(),
      mahnkandidaten(zwei, '2026-03-01'),
      '2026-03-01',
      wer,
    );
    expect(lauf.mahnungIds).toHaveLength(2);
    let b = objektAnlegen(lauf.bestand, 'kz', 'kontobuchung', { mitgliedschaftId: 'm1' });
    b = aendern(b, 'z1', 'kz', 'art', [eintrag('zahlung')], wer);
    b = aendern(b, 'z2', 'kz', 'betragCent', [eintrag(3000)], wer);
    b = aendern(b, 'z3', 'kz', 'datum', [eintrag('2026-03-02')], wer);
    const r2 = mahnschreibenFuer(b, lauf.mahnungIds, '2026-03-02');
    expect(r2.briefe.map((s) => s.mitgliedsnummer)).toEqual(['2']);
    expect(r2.uebersprungen).toEqual([
      expect.objectContaining({ mitgliedsnummer: '1', grund: expect.stringMatching(/bezahlt/) }),
    ]);
    expect(uebersprungenText(r2.uebersprungen)).toBe(
      'Ohne Schreiben: Nr. 1 (inzwischen bezahlt, keine Posten mehr offen).',
    );
    expect(uebersprungenText([])).toBe('');
  });
  it('the collective file holds every letter', () => {
    const { briefe } = mahnschreibenFuer(r.bestand, r.mahnungIds, '2026-03-01');
    const t = alsText(briefe);
    expect(t).toContain('An: Erika Muster (Nr. 1)');
    expect(t.split('\f')).toHaveLength(1);
    expect(alsText([...briefe, ...briefe]).split('\f')).toHaveLength(2);
  });
});

describe('CSV', () => {
  it('defuses formulas and marks notes', () => {
    const b = bestandMit([['2026-01-01', 'soll', 3000]], (x, z) =>
      aendern(x, `s-${z()}`, 'p', 'vorname', [eintrag('=HYPERLINK("x")')], wer),
    );
    const csv = kandidatenAlsCsv(mahnkandidaten(b, '2026-02-01'));
    expect(csv.split('\r\n')[0]).toContain('Mitgliedsnummer;Name');
    expect(csv).toContain(`"'=HYPERLINK`);
    expect(csv).toContain(';30,00;01.01.2026;31;1. Mahnung;0,00;15.02.2026;Mahnen;');
  });
});

describe('example backup', () => {
  const { bestand } = beispielAbbildung();
  it('finds candidates, books a run, writes letters and undoes it', () => {
    const tag = '2026-11-20';
    const liste = mahnkandidaten(bestand, tag);
    const zuMahnen = liste.filter((k) => k.art === 'mahnen');
    expect(liste.length).toBeGreaterThan(0);
    for (const k of liste) {
      expect(k.saldoCent).toBeGreaterThan(500);
      expect(k.stufe).toBeGreaterThanOrEqual(0);
    }
    expect(zuMahnen.length).toBeGreaterThan(0);
    const z = zaehler();
    const r = mahnlaufBuchen(bestand, z, zuMahnen, tag, wer);
    expect(mahnungen(r.bestand)).toHaveLength(zuMahnen.length);
    expect(mahnkandidaten(r.bestand, tag).filter((k) => k.art === 'mahnen')).toHaveLength(0);
    const { briefe } = mahnschreibenFuer(r.bestand, r.mahnungIds, tag);
    expect(briefe).toHaveLength(zuMahnen.length);
    for (const s of briefe) expect(s.text).not.toContain('{{');
    const u = mahnlaufRueckgaengig(r.bestand, z, r.laufId, tag, wer);
    expect(mahnkandidaten(u, tag).filter((k) => k.art === 'mahnen')).toHaveLength(zuMahnen.length);
  });
});
