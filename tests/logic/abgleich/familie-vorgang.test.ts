// The family actions as transactions: equivalence with the direct domain functions, the keys and read
// preconditions, and two devices acting at the same time (one winner in the server order, a plain German
// reason for the other, every arrival order ends with the same fingerprint).
import { describe, expect, it } from 'vitest';
import {
  anwendStandNeu,
  bestandKanonisch,
  eingaengeAnwenden,
  standPruefwert,
  vorgangAnwenden,
  type AnwendKontext,
  type AnwendStand,
} from '../../../src/logic/abgleich/anwenden';
import {
  aufnahmeSchluessel,
  familieAbtrennenVorgang,
  familieAufnehmenVorgang,
  familieEntfernenVorgang,
  hauptmitgliedWechselnVorgang,
  type FachErgebnis,
  type VorgangKontext,
} from '../../../src/logic/abgleich/fachvorgang';
import { ausgangText, type Ausgang, type Vorgang } from '../../../src/logic/abgleich/vorgang';
import { beitragsartAnlegen, beitragszuordnungAnlegen } from '../../../src/logic/modell/beitraege';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';
import { wertAm } from '../../../src/logic/modell/eintraege';
import { angehoerigenAufnehmen, teilnahmenAm } from '../../../src/logic/modell/familie';
import { kanonisch } from '../../../src/logic/modell/kanonisch';
import { mitgliedAnlegen } from '../../../src/logic/modell/mitglied';
import { LEERER_BESTAND, type Bestand, type Eintrag } from '../../../src/logic/modell/typen';

const AM = '2026-11-20T10:00:00';
const TAG = '2026-11-20';
const KT: AnwendKontext = { tag: TAG };
const fest = (n: number) => new Uint8Array(n).fill(9);
const wer = { am: AM, von: 'anna', geraet: 'A' };
const e = (wert: Eintrag['wert']): Eintrag => ({ wert, erfasstAm: AM, quelle: 'app' });
const zaehler = (p: string) => {
  let n = 0;
  return () => `${p}${++n}`;
};
const ctx = (geraet: string, nr = 1): VorgangKontext => ({
  verein: 'v-1',
  geraet,
  nr,
  basis: 0,
  basisKette: '',
  benutzer: 'anna',
  geraetezeit: AM,
  zufall: fest,
});
const objekteVon = (b: Bestand) => kanonisch((bestandKanonisch(b) as { objekte: unknown }).objekte);
const einzeln = (s: AnwendStand, v: Vorgang) => vorgangAnwenden(s, v, s.eingang + 1, KT);
const ausgang = (r: { ergebnisse: readonly { ausgang: Ausgang }[] }) => r.ergebnisse[0]?.ausgang;

function gleichwertig<R>(erg: FachErgebnis<R>, start: Bestand) {
  const r = einzeln(anwendStandNeu(start), erg.vorgang);
  expect(ausgang(r)?.art).toBe('uebernommen');
  expect(objekteVon(r.stand.bestand)).toBe(objekteVon(erg.bestand));
  return r;
}

/**
 * Family F (head Hanna, children Kai and Kim) with a fee assignment and a mandate of Kai, a second
 * membership of Xaver and the free persons Fritz and Gerda.
 */
function verein() {
  const neu = zaehler('s');
  let b: Bestand = LEERER_BESTAND;
  const h = mitgliedAnlegen(
    b,
    neu,
    { nachname: 'Haupt', vorname: 'Hanna', eintritt: '2020-01-01' },
    wer,
  );
  const x = mitgliedAnlegen(
    h.bestand,
    neu,
    { nachname: 'Xaver', vorname: 'X', eintritt: '2020-01-01' },
    wer,
  );
  b = x.bestand;
  const person = (id: string, vorname: string) => {
    b = objektAnlegen(b, id, 'person');
    b = aendern(b, neu(), id, 'vorname', [e(vorname)], wer);
    b = aendern(b, neu(), id, 'nachname', [e('Test')], wer);
  };
  for (const [id, n] of [
    ['p-kai', 'Kai'],
    ['p-kim', 'Kim'],
    ['p-fritz', 'Fritz'],
    ['p-gerda', 'Gerda'],
  ] as const)
    person(id, n);
  for (const kind of ['p-kai', 'p-kim'])
    b = angehoerigenAufnehmen(
      b,
      neu,
      { mitgliedschaftId: h.mitgliedschaftId, personId: kind, rolle: 'kind', ab: '2021-01-01' },
      wer,
    );
  const art = beitragsartAnlegen(
    b,
    neu,
    { code: 'K', bezeichnung: 'Kind', familie: false, betrag: 12, ab: '2020-01-01' },
    wer,
  );
  b = art.bestand;
  b = beitragszuordnungAnlegen(
    b,
    neu,
    {
      mitgliedschaftId: h.mitgliedschaftId,
      beitragsartId: art.id,
      personId: 'p-kai',
      zahlweise: 'j',
      status: 'a',
      seit: '2021-01-01',
    },
    wer,
  ).bestand;
  b = objektAnlegen(b, 'mandat:kai', 'mandat', { personId: 'p-kai' });
  b = aendern(b, neu(), 'mandat:kai', 'referenz', [e('KAI-001')], wer);
  b = aendern(b, neu(), 'mandat:kai', 'datum', [e('2021-02-01')], wer);
  const teilnahme = (personId: string) =>
    [...b.objekte.values()].find(
      (o) =>
        o.art === 'teilnahme' &&
        o.bezug.personId === personId &&
        o.bezug.mitgliedschaftId === h.mitgliedschaftId,
    )?.id ?? '';
  return {
    b,
    neu,
    F: h.mitgliedschaftId,
    X: x.mitgliedschaftId,
    pHanna: h.personId,
    pXaver: x.personId,
    tKai: teilnahme('p-kai'),
    tKim: teilnahme('p-kim'),
    tHanna: h.teilnahmeId,
  };
}

const eingang = (n: number, vorgang: Vorgang) => ({ eingang: n, vorgang });

describe('family: take a person in', () => {
  it('is atomic, equals the direct function and carries its key and reads', async () => {
    const v = verein();
    const p = { mitgliedschaftId: v.F, personId: 'p-fritz', rolle: 'partner', ab: '2026-12-01' };
    const r = await familieAufnehmenVorgang(ctx('A'), v.b, zaehler('a'), p);
    expect(r.vorgang.kopf.atomar).toBe(true);
    expect(r.vorgang.kopf.eindeutig).toEqual(['familie-aufnahme:p-fritz:0']);
    expect(r.vorgang.kopf.voraussetzungen.length).toBe(1);
    gleichwertig(r, v.b);
    expect(teilnahmenAm(r.bestand, v.F, '2026-12-01')).toHaveLength(4);
  });

  it('two devices take the same person into different families: the first in the server order wins, the other is a proposal with a reason', async () => {
    const v = verein();
    const a = await familieAufnehmenVorgang(ctx('A'), v.b, zaehler('a'), {
      mitgliedschaftId: v.F,
      personId: 'p-fritz',
      rolle: 'partner',
      ab: '2026-12-01',
    });
    const c = await familieAufnehmenVorgang(ctx('B'), v.b, zaehler('b'), {
      mitgliedschaftId: v.X,
      personId: 'p-fritz',
      rolle: 'kind',
      ab: '2026-12-01',
    });
    const s0 = anwendStandNeu(v.b);
    const r1 = einzeln(s0, a.vorgang);
    expect(ausgang(r1)?.art).toBe('uebernommen');
    const r2 = einzeln(r1.stand, c.vorgang);
    const aus = ausgang(r2);
    expect(aus?.art).toBe('vorschlag');
    expect(ausgangText(aus as Ausgang)).toMatch(
      /Die Person wurde inzwischen auf einem anderen Gerät/,
    );
    // the loser changed nothing: Fritz is in exactly one family
    const teilnahmen = [...r2.stand.bestand.objekte.values()].filter(
      (o) => o.art === 'teilnahme' && o.bezug.personId === 'p-fritz',
    );
    expect(teilnahmen).toHaveLength(1);
    expect(teilnahmen[0]?.bezug.mitgliedschaftId).toBe(v.F);
    // the other way round the other one wins
    const t1 = einzeln(s0, c.vorgang);
    expect(ausgang(t1)?.art).toBe('uebernommen');
    expect(ausgang(einzeln(t1.stand, a.vorgang))?.art).toBe('vorschlag');
  });

  it('two devices admit two different persons as head of the same membership at once: the later one is a proposal', async () => {
    const v = verein();
    // a day before Hanna's participation began, so the local check sees no head
    const dat = (personId: string) => ({
      mitgliedschaftId: v.F,
      personId,
      rolle: 'haupt',
      ab: '2019-01-01',
    });
    const a = await familieAufnehmenVorgang(ctx('A'), v.b, zaehler('a'), dat('p-fritz'));
    const c = await familieAufnehmenVorgang(ctx('B'), v.b, zaehler('b'), dat('p-gerda'));
    expect(a.vorgang.kopf.eindeutig?.some((k) => k.startsWith('haupt:'))).toBe(true);
    const r1 = einzeln(anwendStandNeu(v.b), a.vorgang);
    expect(ausgang(r1)?.art).toBe('uebernommen');
    const r2 = einzeln(r1.stand, c.vorgang);
    expect(ausgang(r2)?.art).toBe('vorschlag');
    expect(ausgangText(ausgang(r2) as Ausgang)).toMatch(/neues Hauptmitglied/);
    const gerda = [...r2.stand.bestand.objekte.values()].filter(
      (o) => o.art === 'teilnahme' && o.bezug.personId === 'p-gerda',
    );
    expect(gerda).toHaveLength(0);
  });

  it('every arrival order ends with the same fingerprint', async () => {
    const v = verein();
    const a = await familieAufnehmenVorgang(ctx('A'), v.b, zaehler('a'), {
      mitgliedschaftId: v.F,
      personId: 'p-fritz',
      rolle: 'partner',
      ab: '2026-12-01',
    });
    const c = await familieAufnehmenVorgang(ctx('B'), v.b, zaehler('b'), {
      mitgliedschaftId: v.X,
      personId: 'p-fritz',
      rolle: 'kind',
      ab: '2026-12-01',
    });
    const p1 = eingang(1, a.vorgang);
    const p2 = eingang(2, c.vorgang);
    const s0 = anwendStandNeu(v.b);
    const x = eingaengeAnwenden(s0, [p1, p2], () => KT).stand;
    const y = eingaengeAnwenden(s0, [p2, p1, p2, p1], () => KT).stand;
    expect(standPruefwert(x)).toBe(standPruefwert(y));
  });

  it('a person who left a family joins another one later: the next key, no conflict', async () => {
    const v = verein();
    const a = await familieAufnehmenVorgang(ctx('A'), v.b, zaehler('a'), {
      mitgliedschaftId: v.F,
      personId: 'p-fritz',
      rolle: 'partner',
      ab: '2026-12-01',
    });
    const s1 = einzeln(anwendStandNeu(v.b), a.vorgang).stand;
    const tFritz =
      [...s1.bestand.objekte.values()].find(
        (o) => o.art === 'teilnahme' && o.bezug.personId === 'p-fritz',
      )?.id ?? '';
    const aus = await familieEntfernenVorgang(
      ctx('A', 2),
      s1.bestand,
      zaehler('e'),
      tFritz,
      '2026-12-31',
    );
    const s2 = einzeln(s1, aus.vorgang).stand;
    const neuAuf = await familieAufnehmenVorgang(ctx('B'), s2.bestand, zaehler('n'), {
      mitgliedschaftId: v.X,
      personId: 'p-fritz',
      rolle: 'partner',
      ab: '2027-02-01',
    });
    expect(neuAuf.vorgang.kopf.eindeutig).toEqual([aufnahmeSchluessel(s2.bestand, 'p-fritz')]);
    expect(neuAuf.vorgang.kopf.eindeutig[0]).toBe('familie-aufnahme:p-fritz:1');
    expect(ausgang(einzeln(s2, neuAuf.vorgang))?.art).toBe('uebernommen');
  });

  it('refuses what the domain function refuses (nothing is created)', async () => {
    const v = verein();
    await expect(
      familieAufnehmenVorgang(ctx('A'), v.b, zaehler('a'), {
        mitgliedschaftId: v.F,
        personId: 'p-kai',
        rolle: 'kind',
        ab: '2026-12-01',
      }),
    ).rejects.toThrow(/schon zu dieser Mitgliedschaft/);
  });
});

describe('family: leave the family', () => {
  it('is atomic and equals the direct function; the own fee assignment ends with it', async () => {
    const v = verein();
    const r = await familieEntfernenVorgang(ctx('A'), v.b, zaehler('a'), v.tKai, '2026-12-31');
    expect(r.vorgang.kopf.atomar).toBe(true);
    expect(r.vorgang.kopf.voraussetzungen).toHaveLength(1);
    gleichwertig(r, v.b);
    expect(wertAm(r.bestand.objekte.get(v.tKai)?.felder.rolle, '2027-01-01')).toBeNull();
  });

  it('a removal and a split-off of the same dependant at once: the later one is a proposal', async () => {
    const v = verein();
    const a = await familieEntfernenVorgang(ctx('A'), v.b, zaehler('a'), v.tKai, '2026-12-31');
    const c = await familieAbtrennenVorgang(ctx('B'), v.b, zaehler('b'), v.tKai, '2027-01-01');
    const r1 = einzeln(anwendStandNeu(v.b), a.vorgang);
    const r2 = einzeln(r1.stand, c.vorgang);
    expect(ausgang(r2)?.art).toBe('vorschlag');
    expect(ausgangText(ausgang(r2) as Ausgang)).toMatch(
      /Die Rolle in der Familie hat sich inzwischen geändert/,
    );
    // no own membership came into being
    expect(
      [...r2.stand.bestand.objekte.values()].filter((o) =>
        o.id.startsWith('mitgliedschaft:abgetrennt:'),
      ),
    ).toHaveLength(0);
  });
});

describe('family: split off', () => {
  it('equals the direct function; keys: the new number and the participation point; reads of what is copied', async () => {
    const v = verein();
    const r = await familieAbtrennenVorgang(ctx('A'), v.b, zaehler('a'), v.tKai, '2027-01-01');
    expect(r.vorgang.kopf.atomar).toBe(true);
    const nummer = String(
      wertAm(
        r.bestand.objekte.get(r.ergebnis.neu.mitgliedschaftId)?.felder.mitgliedsnummer,
        '2027-01-01',
      ),
    );
    expect(r.vorgang.kopf.eindeutig).toEqual([
      `mitgliedsnummer:${nummer}`,
      'familie-aufnahme:p-kai:1',
    ]);
    // the participation, the mandate's two fields and the assignment's fields are read
    expect(r.vorgang.kopf.voraussetzungen.length).toBeGreaterThanOrEqual(1 + 2 + 3);
    gleichwertig(r, v.b);
  });

  it('two different dependants split off at once with the same next number: the later one gets the next free number', async () => {
    const v = verein();
    const a = await familieAbtrennenVorgang(ctx('A'), v.b, zaehler('a'), v.tKai, '2027-01-01');
    const c = await familieAbtrennenVorgang(ctx('B'), v.b, zaehler('b'), v.tKim, '2027-01-01');
    expect(c.vorgang.kopf.eindeutig[0]).toBe(a.vorgang.kopf.eindeutig[0]);
    const r1 = einzeln(anwendStandNeu(v.b), a.vorgang);
    const r2 = einzeln(r1.stand, c.vorgang);
    const aus = ausgang(r2);
    expect(aus?.art).toBe('nummer-neu');
    if (aus?.art !== 'nummer-neu') throw new Error('x');
    expect(aus.neu).not.toBe(aus.alt);
    const nummern = [...r2.stand.bestand.objekte.values()]
      .filter((o) => o.id.startsWith('mitgliedschaft:abgetrennt:'))
      .map((o) => String(wertAm(o.felder.mitgliedsnummer, '2027-01-01')));
    expect(new Set(nummern).size).toBe(2);
    // convergence in other arrival orders
    const s0 = anwendStandNeu(v.b);
    const x = eingaengeAnwenden(s0, [eingang(1, a.vorgang), eingang(2, c.vorgang)], () => KT).stand;
    const y = eingaengeAnwenden(s0, [eingang(2, c.vorgang), eingang(1, a.vorgang)], () => KT).stand;
    expect(standPruefwert(x)).toBe(standPruefwert(y));
  });

  it('the same dependant split off twice: the second is a proposal, one own membership only', async () => {
    const v = verein();
    const a = await familieAbtrennenVorgang(ctx('A'), v.b, zaehler('a'), v.tKai, '2027-01-01');
    const c = await familieAbtrennenVorgang(ctx('B'), v.b, zaehler('b'), v.tKai, '2027-02-01');
    const r1 = einzeln(anwendStandNeu(v.b), a.vorgang);
    const r2 = einzeln(r1.stand, c.vorgang);
    expect(ausgang(r2)?.art).toBe('vorschlag');
    expect(
      [...r2.stand.bestand.objekte.values()].filter((o) =>
        o.id.startsWith('mitgliedschaft:abgetrennt:'),
      ),
    ).toHaveLength(1);
  });

  it('a change to the mandate meanwhile makes the split-off a proposal (the copy would be stale)', async () => {
    const v = verein();
    const abtrennen = await familieAbtrennenVorgang(
      ctx('A'),
      v.b,
      zaehler('a'),
      v.tKai,
      '2027-01-01',
    );
    const geaendert = await familieAufnehmenVorgang(ctx('B'), v.b, zaehler('b'), {
      mitgliedschaftId: v.X,
      personId: 'p-gerda',
      rolle: 'kind',
      ab: '2026-12-01',
    });
    // an unrelated action first: no conflict
    const r0 = einzeln(anwendStandNeu(v.b), geaendert.vorgang);
    expect(ausgang(einzeln(r0.stand, abtrennen.vorgang))?.art).toBe('uebernommen');
    // the mandate changed on another stock: the read precondition fails
    const anders = aendern(v.b, 'x-1', 'mandat:kai', 'referenz', [e('KAI-002')], wer);
    expect(ausgang(einzeln(anwendStandNeu(anders), abtrennen.vorgang))?.art).toBe('vorschlag');
  });
});

describe('family: change the head', () => {
  it('equals the direct function; reads of both participations, the payer and its note', async () => {
    const v = verein();
    const r = await hauptmitgliedWechselnVorgang(ctx('A'), v.b, zaehler('a'), {
      mitgliedschaftId: v.F,
      neuePersonId: 'p-kai',
      ab: '2027-01-01',
    });
    expect(r.vorgang.kopf.atomar).toBe(true);
    expect(r.vorgang.kopf.voraussetzungen).toHaveLength(4);
    gleichwertig(r, v.b);
    expect(r.ergebnis.hinweise).toEqual([]);
    const haupt = teilnahmenAm(r.bestand, v.F, '2027-01-01').filter(
      (t) => wertAm(t.felder.rolle, '2027-01-01') === 'haupt',
    );
    expect(haupt.map((t) => t.bezug.personId)).toEqual(['p-kai']);
  });

  it('two changes of the head at once never give two heads: the later one is a proposal', async () => {
    const v = verein();
    const a = await hauptmitgliedWechselnVorgang(ctx('A'), v.b, zaehler('a'), {
      mitgliedschaftId: v.F,
      neuePersonId: 'p-kai',
      ab: '2027-01-01',
    });
    const c = await hauptmitgliedWechselnVorgang(ctx('B'), v.b, zaehler('b'), {
      mitgliedschaftId: v.F,
      neuePersonId: 'p-kim',
      ab: '2027-01-01',
    });
    const s0 = anwendStandNeu(v.b);
    const r1 = einzeln(s0, a.vorgang);
    const r2 = einzeln(r1.stand, c.vorgang);
    expect(ausgang(r2)?.art).toBe('vorschlag');
    expect(ausgangText(ausgang(r2) as Ausgang)).toMatch(/hat sich inzwischen geändert/);
    const haupt = (b: Bestand) =>
      teilnahmenAm(b, v.F, '2027-06-01').filter(
        (t) => wertAm(t.felder.rolle, '2027-06-01') === 'haupt',
      );
    expect(haupt(r2.stand.bestand)).toHaveLength(1);
    // the other order: the other one wins, again exactly one head
    const t2 = einzeln(einzeln(s0, c.vorgang).stand, a.vorgang);
    expect(ausgang(t2)?.art).toBe('vorschlag');
    expect(haupt(t2.stand.bestand)).toHaveLength(1);
    // every arrival order, the same fingerprint
    const x = eingaengeAnwenden(s0, [eingang(1, a.vorgang), eingang(2, c.vorgang)], () => KT).stand;
    const y = eingaengeAnwenden(s0, [eingang(2, c.vorgang), eingang(1, a.vorgang)], () => KT).stand;
    expect(standPruefwert(x)).toBe(standPruefwert(y));
  });

  it('leaving of the head: the former head leaves on the day, the new one is head', async () => {
    const v = verein();
    const r = await hauptmitgliedWechselnVorgang(ctx('A'), v.b, zaehler('a'), {
      mitgliedschaftId: v.F,
      neuePersonId: 'p-kim',
      ab: '2027-01-01',
      austreten: true,
    });
    gleichwertig(r, v.b);
    expect(
      teilnahmenAm(r.bestand, v.F, '2027-02-01')
        .map((t) => t.bezug.personId)
        .sort(),
    ).toEqual(['p-kai', 'p-kim']);
  });

  it('refuses a person who is not part of the membership', async () => {
    const v = verein();
    await expect(
      hauptmitgliedWechselnVorgang(ctx('A'), v.b, zaehler('a'), {
        mitgliedschaftId: v.F,
        neuePersonId: 'p-fritz',
        ab: '2027-01-01',
      }),
    ).rejects.toThrow(/nicht zu dieser Mitgliedschaft/);
  });
});
