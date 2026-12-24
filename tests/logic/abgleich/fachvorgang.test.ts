// Z5: the domain actions as transactions. For every helper: the transaction applied to a second stock
// (`vorgangAnwenden`) gives the same objects as the direct domain function (equivalence), and a second
// device that did the same thing at the same time gets the outcome the merge model names.
import { readFileSync } from 'node:fs';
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
  austrittErfassenVorgang,
  austrittZuruecknehmenVorgang,
  beitragslaufVorgang,
  einzugVermerkenVorgang,
  laufGrund,
  laufRueckgaengigVorgang,
  laufEinstellungAusGrund,
  laufUebernehmen,
  leseVoraussetzung,
  mandatAnlegenVorgang,
  mitgliedAnlegenVorgang,
  personenZusammenfuehrenVorgang,
  umhaengenVorgang,
  vorgangAusAktion,
  vorschlagBestaetigenVorgang,
  vorschlagVerwerfenVorgang,
  zahlungErfassenVorgang,
  zahlungStornierenVorgang,
  type FachErgebnis,
  type VorgangKontext,
} from '../../../src/logic/abgleich/fachvorgang';
import { vorschlagsListe } from '../../../src/logic/abgleich/vorschlaege';
import {
  ABWEICHEND_GRUND,
  abweichendeAbgelehnt,
  ausgangEintragNeu,
  ausgangGesendet,
  ausgangUebernehmen,
  ausgangZeilen,
} from '../../../src/logic/abgleich/ausgangsliste';
import {
  ausgangText,
  vorgangKennung,
  type Ausgang,
  type Vorgang,
} from '../../../src/logic/abgleich/vorgang';
import { ausstehendBereinigen } from '../../../src/logic/speicher/anwendstand';
import { zusammengefuehrtHinweise } from '../../../src/logic/ansichten/zusammengefuehrtHinweis';
import { einzugAusBestand } from '../../../src/logic/lastschrift/einzug';
import { mitgliederliste } from '../../../src/logic/ansichten/mitgliederliste';
import {
  beitragsartAnlegen,
  beitragszuordnungAnlegen,
  satzAendern,
} from '../../../src/logic/modell/beitraege';
import { aendern, objektAnlegen, offeneVorschlaege } from '../../../src/logic/modell/bestand';
import { wertAm } from '../../../src/logic/modell/eintraege';
import { angehoerigenAufnehmen, teilnahmenAm } from '../../../src/logic/modell/familie';
import { kanonisch } from '../../../src/logic/modell/kanonisch';
import { mitgliedAnlegen } from '../../../src/logic/modell/mitglied';
import { LEERER_BESTAND, type Bestand, type Eintrag } from '../../../src/logic/modell/typen';
import { beispielAbbildung } from '../speicher/beispielstand';

const AM = '2026-11-20T10:00:00';
const TAG = '2026-11-20';
const KT: AnwendKontext = { tag: TAG };
const fest = (n: number) => new Uint8Array(n).fill(7);
const wer = { am: AM, von: 'anna', geraet: 'A' };
const e = (wert: Eintrag['wert']): Eintrag => ({ wert, erfasstAm: AM, quelle: 'app' });

function zaehler(praefix = 'z') {
  let n = 0;
  return () => `${praefix}${++n}`;
}

const ctx = (geraet: string, nr = 1, benutzer = 'anna'): VorgangKontext => ({
  verein: 'v-1',
  geraet,
  nr,
  basis: 0,
  basisKette: '',
  benutzer,
  geraetezeit: AM,
  zufall: fest,
});

const objekteVon = (b: Bestand) => kanonisch((bestandKanonisch(b) as { objekte: unknown }).objekte);
const einzeln = (s: AnwendStand, v: Vorgang) => vorgangAnwenden(s, v, s.eingang + 1, KT);
const ausgang = (r: { ergebnisse: readonly { ausgang: Ausgang }[] }) => r.ergebnisse[0]?.ausgang;

/** The equivalence: applying the transaction to a copy of the starting stock gives the same objects. */
function gleichwertig<R>(erg: FachErgebnis<R>, start: Bestand, vorbelegt: string[] = []) {
  const r = einzeln(anwendStandNeu(start, vorbelegt), erg.vorgang);
  expect(ausgang(r)?.art).toBe('uebernommen');
  expect(objekteVon(r.stand.bestand)).toBe(objekteVon(erg.bestand));
  return r;
}

/** Two members with one fee type (24 €/year, yearly) assigned to both. */
function klein() {
  const neu = zaehler('k');
  let b: Bestand = LEERER_BESTAND;
  const m1 = mitgliedAnlegen(
    b,
    neu,
    { nachname: 'Eins', vorname: 'Anna', eintritt: '2020-01-01' },
    wer,
  );
  const m2 = mitgliedAnlegen(
    m1.bestand,
    neu,
    { nachname: 'Zwei', vorname: 'Bert', eintritt: '2020-01-01' },
    wer,
  );
  b = m2.bestand;
  const art = beitragsartAnlegen(
    b,
    neu,
    { code: 'E', bezeichnung: 'Einzel', familie: false, betrag: 24, ab: '2020-01-01' },
    wer,
  );
  b = art.bestand;
  const zuordnungen: string[] = [];
  for (const m of [m1, m2]) {
    const z = beitragszuordnungAnlegen(
      b,
      neu,
      {
        mitgliedschaftId: m.mitgliedschaftId,
        beitragsartId: art.id,
        zahlweise: 'j',
        status: 'a',
        seit: '2020-01-01',
      },
      wer,
    );
    b = z.bestand;
    zuordnungen.push(z.id);
  }
  return { b, neu, m1, m2, art: art.id, zuordnungen };
}

const LAUF = { jahr: 2027, zeitraum: 'jahr', stichtag: '2027-01-01' } as const;
const summeSoll = (b: Bestand) =>
  [...b.objekte.values()]
    .filter((o) => o.art === 'kontobuchung' && o.bezug.laufId !== undefined && !o.bezug.storniertId)
    .reduce((s, o) => s + Number(wertAm(o.felder.betragCent, '2027-12-31') ?? 0), 0);

describe('Z5: member', () => {
  it('equivalence; the number is the uniqueness key; not atomic', async () => {
    const { b, neu } = klein();
    const r = await mitgliedAnlegenVorgang(ctx('A'), b, neu, {
      nachname: 'Drei',
      vorname: 'Cora',
      eintritt: '2026-11-20',
    });
    expect(r.ergebnis.mitgliedsnummer).toBe('3');
    expect(r.vorgang.kopf.eindeutig).toEqual(['mitgliedsnummer:3']);
    expect(r.vorgang.kopf.atomar).toBe(false);
    expect(r.vorgang.kopf.seite).toBe('mitglieder');
    gleichwertig(r, b);
  });

  it('the same number on two devices: the later one gets the next free number (nummer-neu)', async () => {
    const { b } = klein();
    const daten = { nachname: 'Neu', eintritt: '2026-11-20' };
    const a = await mitgliedAnlegenVorgang(ctx('A'), b, zaehler('a'), daten);
    const bb = await mitgliedAnlegenVorgang(ctx('B'), b, zaehler('b'), daten);
    expect(a.ergebnis.mitgliedsnummer).toBe(bb.ergebnis.mitgliedsnummer);
    let s = anwendStandNeu(b);
    const r1 = einzeln(s, a.vorgang);
    s = r1.stand;
    const r2 = einzeln(s, bb.vorgang);
    expect(ausgang(r1)?.art).toBe('uebernommen');
    expect(ausgang(r2)).toEqual({ art: 'nummer-neu', alt: '3', neu: '4' });
    expect(ausgangText(ausgang(r2) as Ausgang)).toMatch(/Nummer neu vergeben: 4 \(deine Nummer 3 /);
    const nummer = wertAm(
      r2.stand.bestand.objekte.get(bb.ergebnis.mitgliedschaftId)?.felder.mitgliedsnummer,
      TAG,
    );
    expect(nummer).toBe('4');
    // both members exist, nothing became a proposal
    expect(offeneVorschlaege(r2.stand.bestand)).toHaveLength(0);
  });

  it('leaving: equivalence, atomic; take back: equivalence', async () => {
    const { b, neu, m1 } = klein();
    const x = await austrittErfassenVorgang(ctx('A'), b, neu, m1.mitgliedschaftId, {
      austritt: '2026-12-31',
      kuendigungAm: '2026-11-20',
      grund: 'Umzug',
    });
    expect(x.vorgang.kopf.atomar).toBe(true);
    gleichwertig(x, b);
    const y = await austrittZuruecknehmenVorgang(ctx('A', 2), x.bestand, neu, m1.mitgliedschaftId);
    const s = einzeln(anwendStandNeu(b), x.vorgang).stand;
    const r = einzeln(s, y.vorgang);
    expect(ausgang(r)?.art).toBe('uebernommen');
    expect(objekteVon(r.stand.bestand)).toBe(objekteVon(y.bestand));
  });

  it('leaving of a family: taken back on another device alike; a refusal makes no transaction', async () => {
    const { b, neu, m1 } = klein();
    const mid = m1.mitgliedschaftId;
    const auf = (x: Bestand, personId: string, ab: string) =>
      angehoerigenAufnehmen(
        objektAnlegen(x, personId, 'person'),
        neu,
        { mitgliedschaftId: mid, personId, rolle: 'partner', ab },
        wer,
      );
    const start = auf(b, 'person:p', '2026-01-01');
    const x = await austrittErfassenVorgang(ctx('A'), start, neu, mid, { austritt: '2026-12-31' });
    const y = await austrittZuruecknehmenVorgang(ctx('A', 2), x.bestand, neu, mid);
    const r = einzeln(einzeln(anwendStandNeu(start), x.vorgang).stand, y.vorgang);
    expect(ausgang(r)?.art).toBe('uebernommen');
    expect(objekteVon(r.stand.bestand)).toBe(objekteVon(y.bestand));
    // the other device knows the leaving from the applied transaction, and refuses alike
    const geaendert = auf(einzeln(anwendStandNeu(start), x.vorgang).stand.bestand, 'person:q', TAG);
    await expect(austrittZuruecknehmenVorgang(ctx('B'), geaendert, neu, mid)).rejects.toThrow(
      /Aufnahme von person:q/,
    );
  });
});

describe('Z5: mandate, payment, reversal', () => {
  function mitBank() {
    const { b, neu, m1 } = klein();
    let x = objektAnlegen(b, 'bank-1', 'bankverbindung', { personId: m1.personId });
    x = aendern(x, 'bk-1', 'bank-1', 'iban', [e('DE89370400440532013000')], wer);
    return { b: x, neu, m1 };
  }

  it('mandate: equivalence, the reference is the key, a duplicate gets the next running number', async () => {
    const { b, m1 } = mitBank();
    const daten = {
      mitgliedschaftId: m1.mitgliedschaftId,
      bankverbindungId: 'bank-1',
      referenz: 'BV-1-1',
      datum: '2026-11-20',
    } as const;
    const a = await mandatAnlegenVorgang(ctx('A'), b, zaehler('a'), daten);
    expect(a.vorgang.kopf.eindeutig).toEqual(['mandatsreferenz:bv-1-1']);
    gleichwertig(a, b);
    const c = await mandatAnlegenVorgang(ctx('B'), b, zaehler('b'), daten);
    const s1 = einzeln(anwendStandNeu(b), a.vorgang).stand;
    const r = einzeln(s1, c.vorgang);
    expect(ausgang(r)).toEqual({ art: 'nummer-neu', alt: 'BV-1-1', neu: 'BV-1-2' });
    const referenzen = [...r.stand.bestand.objekte.values()]
      .filter((o) => o.art === 'mandat')
      .map((o) => wertAm(o.felder.referenz, TAG))
      .sort();
    expect(referenzen).toEqual(['BV-1-1', 'BV-1-2']);
  });

  it('payment: equivalence; reversal once per booking (second device: whole transaction a proposal)', async () => {
    const { b, neu, m1 } = klein();
    const z = await zahlungErfassenVorgang(ctx('A'), b, neu, {
      mitgliedschaftId: m1.mitgliedschaftId,
      datum: '2027-01-05',
      betragCent: 2400,
      text: 'Beitrag',
    });
    gleichwertig(z, b);
    const s = einzeln(anwendStandNeu(b), z.vorgang).stand;
    const a = await zahlungStornierenVorgang(
      ctx('A', 2),
      z.bestand,
      zaehler('a'),
      z.ergebnis.id,
      '2027-01-06',
    );
    const c = await zahlungStornierenVorgang(
      ctx('B'),
      z.bestand,
      zaehler('b'),
      z.ergebnis.id,
      '2027-01-06',
    );
    expect(a.vorgang.kopf.eindeutig).toEqual([`storno:${z.ergebnis.id}`]);
    const r1 = einzeln(s, a.vorgang);
    expect(ausgang(r1)?.art).toBe('uebernommen');
    expect(objekteVon(r1.stand.bestand)).toBe(objekteVon(a.bestand));
    const r2 = einzeln(r1.stand, c.vorgang);
    expect(ausgang(r2)?.art).toBe('vorschlag');
    // no second counter booking
    const gegen = [...r2.stand.bestand.objekte.values()].filter(
      (o) => o.bezug.stornoVon !== undefined,
    );
    expect(gegen).toHaveLength(1);
  });
});

describe('Z5: fee run', () => {
  it('equivalence; atomic, keys soll:<assignment>:<period>, preconditions rate and assignment', async () => {
    const { b, neu, zuordnungen, art } = klein();
    const r = await beitragslaufVorgang(ctx('A'), b, neu, LAUF);
    expect(r.ergebnis.gebucht).toBe(2);
    expect(r.vorgang.kopf.atomar).toBe(true);
    expect([...r.vorgang.kopf.eindeutig].sort()).toEqual(
      zuordnungen.map((z) => `soll:${z}:2027-J`).sort(),
    );
    expect(r.vorgang.kopf.grund).toBe(laufGrund(LAUF));
    const gelesen = r.vorgang.kopf.voraussetzungen.map((v) => `${v.objektId}.${v.feld}`);
    expect(gelesen).toContain(`${art}.betragJahr`);
    for (const z of zuordnungen) expect(gelesen).toContain(`${z}.zahlweise`);
    gleichwertig(r, b);
    expect(summeSoll(r.bestand)).toBe(4800);
  });

  it('the reason can be read back for recalculating', () => {
    expect(laufEinstellungAusGrund(laufGrund(LAUF))).toEqual(LAUF);
    const m = { jahr: 2027, zeitraum: 'monat:5', stichtag: '2027-05-01' } as const;
    expect(laufEinstellungAusGrund(laufGrund(m))).toEqual(m);
    expect(laufEinstellungAusGrund('Neues Mitglied')).toBeUndefined();
    expect(laufEinstellungAusGrund(undefined)).toBeUndefined();
  });

  it('the same run on two devices: the second one is a whole proposal (Z-12), nothing booked twice', async () => {
    const { b } = klein();
    const a = await beitragslaufVorgang(ctx('A'), b, zaehler('a'), LAUF);
    const c = await beitragslaufVorgang(ctx('B'), b, zaehler('b'), LAUF);
    const s1 = einzeln(anwendStandNeu(b), a.vorgang).stand;
    const r = einzeln(s1, c.vorgang);
    expect(ausgang(r)?.art).toBe('vorschlag');
    expect(r.stand.gruppen.has('B:1')).toBe(true);
    expect(summeSoll(r.stand.bestand)).toBe(4800);
    expect(offeneVorschlaege(r.stand.bestand).length).toBeGreaterThan(0);
  });

  it('a rate changed meanwhile: the run is a proposal; „Übernehmen“ calculates anew and writes a new transaction (Z-13)', async () => {
    const { b, neu, art } = klein();
    // A raises the rate from 2027
    const satz = await vorgangAusAktion(
      ctx('A'),
      b,
      (x, w) => satzAendern(x, neu, art, 36, '2027-01-01', w),
      { seite: 'beitragsarten' },
    );
    // B books with the old rate
    const alt = await beitragslaufVorgang(ctx('B'), b, zaehler('b'), LAUF);
    expect(summeSoll(alt.bestand)).toBe(4800);
    let s = einzeln(anwendStandNeu(b), satz.vorgang).stand;
    const r = einzeln(s, alt.vorgang);
    s = r.stand;
    expect(ausgang(r)).toMatchObject({ art: 'vorschlag' });
    expect(ausgang(r)).toMatchObject({ grund: expect.stringMatching(/betragJahr.*geändert/) });
    expect(summeSoll(s.bestand)).toBe(0);

    // B's list shows reason and group
    const zeilen = vorschlagsListe(s.bestand, TAG, s.gruppen);
    expect(zeilen.length).toBeGreaterThan(0);
    for (const z of zeilen) {
      expect(z.vorgang).toBe('B:1');
      expect(z.gruppe).toBe(true);
      expect(z.eingang).toBe(2);
      expect(z.konfliktGrund).toMatch(/betragJahr/);
      expect(z.konfliktGrund).not.toMatch(/Beitragslauf/);
      // the settings of the run travel with the proposal: the page offers „Neu berechnen und übernehmen“
      expect(z.laufGrund).toBe(alt.vorgang.kopf.grund);
      expect(laufEinstellungAusGrund(z.laufGrund)).toBeDefined();
      expect(z.absenderGeprueft).toBe(true);
    }

    // „Übernehmen“: new run on the stock as it is now, then the old group is refused
    const u = await laufUebernehmen(ctx('B', 2), s.bestand, zaehler('u'), alt.vorgang.kopf);
    if (!u.neuerLauf) throw new Error('no new run');
    expect(u.verwerfen.vorgang.kopf.nr).toBe(3);
    expect(u.verwerfen.vorgang.kopf.art).toBe('entscheidung');
    const r2 = einzeln(s, u.neuerLauf.vorgang);
    expect(ausgang(r2)?.art).toBe('uebernommen');
    expect(summeSoll(r2.stand.bestand)).toBe(7200); // 2 × 36 €
    const r3 = einzeln(r2.stand, u.verwerfen.vorgang);
    expect(ausgang(r3)?.art).toBe('uebernommen');
    expect(offeneVorschlaege(r3.stand.bestand)).toHaveLength(0);
    expect(objekteVon(r3.stand.bestand)).toBe(objekteVon(u.bestand));
  });

  it('„Übernehmen“ refuses what is no run and what is decided; with everything booked meanwhile it only refuses', async () => {
    const { b } = klein();
    const a = await beitragslaufVorgang(ctx('A'), b, zaehler('a'), LAUF);
    const c = await beitragslaufVorgang(ctx('B'), b, zaehler('b'), LAUF);
    const s = einzeln(einzeln(anwendStandNeu(b), a.vorgang).stand, c.vorgang).stand;
    await expect(
      laufUebernehmen(ctx('B', 2), s.bestand, zaehler('u'), { ...c.vorgang.kopf, grund: 'x' }),
    ).rejects.toThrow(/kein Beitragslauf/);
    const u = await laufUebernehmen(ctx('B', 2), s.bestand, zaehler('u'), c.vorgang.kopf);
    expect(u.neuerLauf).toBeUndefined();
    expect(u.verwerfen.vorgang.kopf.nr).toBe(2);
    const r = einzeln(s, u.verwerfen.vorgang);
    expect(offeneVorschlaege(r.stand.bestand)).toHaveLength(0);
    await expect(
      laufUebernehmen(ctx('B', 3), r.stand.bestand, zaehler('v'), c.vorgang.kopf),
    ).rejects.toThrow(/schon entschieden/);
  });

  it('reversing a run: equivalence, one storno key per booking; twice at once = whole proposal (Z-14)', async () => {
    const { b, neu } = klein();
    const lauf = await beitragslaufVorgang(ctx('A'), b, neu, LAUF);
    const s0 = einzeln(anwendStandNeu(b), lauf.vorgang).stand;
    const a = await laufRueckgaengigVorgang(
      ctx('A', 2),
      lauf.bestand,
      zaehler('a'),
      lauf.ergebnis.laufId,
    );
    const c = await laufRueckgaengigVorgang(
      ctx('B'),
      lauf.bestand,
      zaehler('b'),
      lauf.ergebnis.laufId,
    );
    expect(a.vorgang.kopf.eindeutig).toHaveLength(2);
    expect(a.vorgang.kopf.atomar).toBe(true);
    const r1 = einzeln(s0, a.vorgang);
    expect(ausgang(r1)?.art).toBe('uebernommen');
    expect(objekteVon(r1.stand.bestand)).toBe(objekteVon(a.bestand));
    const r2 = einzeln(r1.stand, c.vorgang);
    expect(ausgang(r2)?.art).toBe('vorschlag');
    const gegen = [...r2.stand.bestand.objekte.values()].filter(
      (o) => o.bezug.storniertId !== undefined,
    );
    expect(gegen).toHaveLength(2);
  });

  it('a run of 110 memberships (over 500 parts) is one transaction with content blocks (#19)', async () => {
    const neu = zaehler('g');
    let b: Bestand = LEERER_BESTAND;
    const art = beitragsartAnlegen(
      b,
      neu,
      { code: 'E', bezeichnung: 'Einzel', familie: false, betrag: 24, ab: '2020-01-01' },
      wer,
    );
    b = art.bestand;
    for (let i = 0; i < 110; i++) {
      const m = mitgliedAnlegen(b, neu, { nachname: `N${i}`, eintritt: '2020-01-01' }, wer);
      b = beitragszuordnungAnlegen(
        m.bestand,
        neu,
        {
          mitgliedschaftId: m.mitgliedschaftId,
          beitragsartId: art.id,
          zahlweise: 'j',
          status: 'a',
          seit: '2020-01-01',
        },
        wer,
      ).bestand;
    }
    const r = await beitragslaufVorgang(ctx('A'), b, neu, LAUF);
    expect(r.ergebnis.gebucht).toBe(110);
    expect(r.vorgang.kopf.blocks?.length).toBeGreaterThan(1);
    expect(r.vorgang.kopf.eindeutig).toEqual([]);
    gleichwertig(r, b);
  });
});

describe('Z5: merge persons, family, collection run', () => {
  it('merge: equivalence, atomic, preconditions of both persons; the opposite merge is a whole proposal (Z-15)', async () => {
    const { b, m1, m2 } = klein();
    const p1 = m1.personId;
    const p2 = m2.personId;
    const a = await personenZusammenfuehrenVorgang(ctx('A'), b, zaehler('a'), p2, p1);
    expect(a.vorgang.kopf.atomar).toBe(true);
    expect(a.vorgang.kopf.seite).toBe('dubletten');
    expect(a.vorgang.kopf.voraussetzungen.map((v) => `${v.objektId}.${v.feld}`).sort()).toEqual(
      [p1, p2].flatMap((p) => [`${p}.keineDublette`, `${p}.zusammengefuehrtMit`]).sort(),
    );
    gleichwertig(a, b);
    const c = await personenZusammenfuehrenVorgang(ctx('B'), b, zaehler('b'), p1, p2);
    const s1 = einzeln(anwendStandNeu(b), a.vorgang).stand;
    const r = einzeln(s1, c.vorgang);
    expect(ausgang(r)?.art).toBe('vorschlag');
    expect(r.stand.gruppen.has('B:1')).toBe(true);
    // no half copy: the dropped person of B's merge (p1) is not marked
    expect(r.stand.bestand.objekte.get(p2)?.felder.zusammengefuehrtMit).toBeUndefined();
  });

  it('family: re-hanging a dependant is atomic and equivalent', async () => {
    const { bestand } = beispielAbbildung();
    const liste = mitgliederliste(bestand, '2026-11-19');
    const haupt = liste.find((z) => z.rolle === 'partner' && z.aktiv);
    const hauptZ = liste.find(
      (z) => z.rolle === 'haupt' && z.aktiv && z.mitgliedschaftId === haupt?.mitgliedschaftId,
    );
    const einzelne = liste.filter((z) => z.rolle === 'haupt' && z.art === 'einzel' && z.aktiv);
    if (!haupt || !hauptZ || einzelne.length < 3) throw new Error('setup');
    const n = zaehler('f');
    const kind = einzelne[0];
    const ziel = einzelne[2];
    if (!kind || !ziel) throw new Error('setup');
    const b = angehoerigenAufnehmen(
      bestand,
      n,
      {
        mitgliedschaftId: hauptZ.mitgliedschaftId,
        personId: kind.personId,
        rolle: 'kind',
        ab: '2026-12-01',
      },
      wer,
    );
    const t = [...b.objekte.values()].find(
      (o) =>
        o.art === 'teilnahme' &&
        o.bezug.personId === kind.personId &&
        o.bezug.mitgliedschaftId === hauptZ.mitgliedschaftId,
    );
    if (!t) throw new Error('setup');
    const r = await umhaengenVorgang(ctx('A'), b, n, t.id, ziel.mitgliedschaftId, '2027-01-01');
    expect(r.vorgang.kopf.atomar).toBe(true);
    gleichwertig(r, b);
    expect(teilnahmenAm(r.bestand, ziel.mitgliedschaftId, '2027-01-01')).toHaveLength(2);
  });

  it('collection run noted: equivalence; the same run twice = proposal', async () => {
    const { bestand } = beispielAbbildung();
    const glaeubiger = {
      name: 'Beispielverein',
      iban: 'DE89370400440532013000',
      glaeubigerId: 'DE98ZZZ09999999999',
    };
    const lauf = einzugAusBestand(bestand, '2026-11-19', { glaeubiger });
    const angaben = { ausfuehrungsdatum: '2026-11-23', dateiname: 'einzug.xml' };
    const a = await einzugVermerkenVorgang(ctx('A'), bestand, zaehler('a'), lauf, angaben);
    // the run's key, then one per collected membership (none noted before: `:0`)
    expect(a.vorgang.kopf.eindeutig).toHaveLength(1 + lauf.zeilen.length);
    expect(a.vorgang.kopf.eindeutig[0]).toMatch(/^einzug:2026-11-23:[0-9a-f]{16}$/);
    expect(a.vorgang.kopf.eindeutig.slice(1)).toEqual(
      lauf.zeilen.map((z) => `einzug-posten:${z.mitgliedschaftId}:0`).sort(),
    );
    const s = anwendStandNeu(bestand);
    const r1 = einzeln(s, a.vorgang);
    expect(ausgang(r1)?.art).toBe('uebernommen');
    expect(objekteVon(r1.stand.bestand)).toBe(objekteVon(a.bestand));
    const c = await einzugVermerkenVorgang(ctx('B'), bestand, zaehler('b'), lauf, angaben);
    const r2 = einzeln(r1.stand, c.vorgang);
    expect(ausgang(r2)?.art).toBe('vorschlag');
    expect(r2.stand.bestand.objekte.size).toBe(r1.stand.bestand.objekte.size);
  });
});

describe('Z5: decisions on proposals', () => {
  /** A changes a field, B changes it at the same time: B becomes a proposal. */
  async function mitVorschlag() {
    const { b } = klein();
    const pid = [...b.objekte.values()].find((o) => o.art === 'person')?.id ?? '';
    const ab = (n: string) => ({ ...ctx(n), nr: 1 });
    const a = await vorgangAusAktion(
      ab('A'),
      b,
      (x, w) => aendern(x, 'a-1', pid, 'nachname', [e('Alpha')], w),
      { seite: 'mitglieder' },
    );
    const c = await vorgangAusAktion(
      ab('B'),
      b,
      (x, w) => aendern(x, 'b-1', pid, 'nachname', [e('Beta')], w),
      { seite: 'mitglieder' },
    );
    let s = einzeln(anwendStandNeu(b), a.vorgang).stand;
    const r = einzeln(s, c.vorgang);
    expect(ausgang(r)?.art).toBe('vorschlag');
    s = r.stand;
    const vorschlag = offeneVorschlaege(s.bestand)[0];
    if (!vorschlag) throw new Error('no proposal');
    return { s, pid, vorschlag };
  }

  it('confirm (edited): a transaction of kind entscheidung with the proposal as reference; equivalence', async () => {
    const { s, pid, vorschlag } = await mitVorschlag();
    const bearbeitet = [e('Gamma')];
    const d = await vorschlagBestaetigenVorgang(
      ctx('C'),
      s.bestand,
      zaehler('d'),
      vorschlag.id,
      bearbeitet,
    );
    expect(d.vorgang.kopf.art).toBe('entscheidung');
    expect(d.vorgang.kopf.bezugVorschlag).toBe(vorschlag.id);
    expect(d.vorgang.kopf.seite).toBe('vorschlaege');
    const r = einzeln(s, d.vorgang);
    expect(ausgang(r)?.art).toBe('uebernommen');
    expect(wertAm(r.stand.bestand.objekte.get(pid)?.felder.nachname, TAG)).toBe('Gamma');
    expect(objekteVon(r.stand.bestand)).toBe(objekteVon(d.bestand));
    expect(offeneVorschlaege(r.stand.bestand)).toHaveLength(0);
  });

  it('refuse: no parts, the reference only; a second decision on it is „gleich“', async () => {
    const { s, vorschlag } = await mitVorschlag();
    const d = await vorschlagVerwerfenVorgang(ctx('C'), s.bestand, vorschlag.id);
    expect(d.vorgang.kopf.art).toBe('entscheidung');
    expect(d.vorgang.teile).toHaveLength(0);
    expect(d.vorgang.kopf.bezugVorschlag).toBe(vorschlag.id);
    const r = einzeln(s, d.vorgang);
    expect(ausgang(r)?.art).toBe('uebernommen');
    const d2 = await vorschlagVerwerfenVorgang(ctx('D'), s.bestand, vorschlag.id);
    expect(ausgang(einzeln(r.stand, d2.vorgang))?.art).toBe('gleich');
  });

  it('every device ends with the same fingerprint when the packages arrive in other orders', async () => {
    const { b, neu, m1 } = klein();
    const v1 = await zahlungErfassenVorgang(ctx('A'), b, neu, {
      mitgliedschaftId: m1.mitgliedschaftId,
      datum: '2027-01-05',
      betragCent: 100,
      text: 'x',
    });
    const v2 = await beitragslaufVorgang(ctx('B'), b, zaehler('b'), LAUF);
    const p1 = { eingang: 1, vorgang: v1.vorgang };
    const p2 = { eingang: 2, vorgang: v2.vorgang };
    const s0 = anwendStandNeu(b);
    const x = eingaengeAnwenden(s0, [p1, p2], () => KT).stand;
    const y = eingaengeAnwenden(
      eingaengeAnwenden(s0, [p2, p2], () => KT).stand,
      [p2, p1, p2, p1],
      () => KT,
    ).stand;
    expect(standPruefwert(x)).toBe(standPruefwert(y));
  });
});

describe('Z5: the read precondition helper', () => {
  it('an absent field counts as empty', () => {
    const { b, m1 } = klein();
    const a = leseVoraussetzung(b, m1.personId, 'gibtEsNicht');
    const c = leseVoraussetzung(b, 'unbekannt', 'x');
    expect(a.pruef).toBe(c.pruef);
    expect(leseVoraussetzung(b, m1.personId, 'nachname').pruef).not.toBe(a.pruef);
  });
});

describe('Z5: the list „Meine Änderungen“', () => {
  it('entries follow the outcomes; a final outcome stays', async () => {
    const { b, neu } = klein();
    const a = await mitgliedAnlegenVorgang(ctx('A'), b, neu, { nachname: 'X', eintritt: TAG });
    let liste = [ausgangEintragNeu(a.vorgang, 'Neues Mitglied')];
    expect(ausgangZeilen(liste)[0]).toMatchObject({
      art: 'gesendet',
      text: 'gesendet',
      beachten: false,
    });
    liste = ausgangGesendet(liste, 'A:1', 7);
    expect(ausgangZeilen(liste)[0]?.text).toBe('gesendet (Eingang 7)');
    const r = einzeln(anwendStandNeu(b), a.vorgang);
    liste = ausgangUebernehmen(liste, r.ergebnisse);
    expect(ausgangZeilen(liste)[0]).toMatchObject({ art: 'uebernommen', text: 'übernommen' });
    // delivered twice: the second answer is „gleich“ and must not overwrite
    const nochmal = vorgangAnwenden(r.stand, a.vorgang, 2, KT);
    expect(ausgang(nochmal)?.art).toBe('gleich');
    liste = ausgangUebernehmen(liste, nochmal.ergebnisse);
    expect(ausgangZeilen(liste)[0]?.art).toBe('uebernommen');
  });
});

describe('ABG-10: an own pending transaction the server holds with another content', () => {
  it('is shown as „abgelehnt“ with the reason, not with the outcome of the other one', async () => {
    const { b, neu } = klein();
    const eigen = await mitgliedAnlegenVorgang(ctx('A'), b, neu, { nachname: 'X', eintritt: TAG });
    // a copied device store wrote another transaction under the same number, and the server took that one
    const fremd = await mitgliedAnlegenVorgang(ctx('A'), b, neu, { nachname: 'Y', eintritt: TAG });
    expect(vorgangKennung(fremd.vorgang.kopf)).toBe(vorgangKennung(eigen.vorgang.kopf));
    const r = einzeln(anwendStandNeu(b), fremd.vorgang);
    const { abweichend, ausstehend } = ausstehendBereinigen(r.stand, [eigen.vorgang]);
    expect(abweichend).toEqual(['A:1']);
    expect(ausstehend).toEqual([]);
    const liste = ausgangUebernehmen(
      [ausgangEintragNeu(eigen.vorgang, 'Neues Mitglied')],
      abweichendeAbgelehnt(r.ergebnisse, abweichend),
    );
    expect(ausgangZeilen(liste)[0]).toMatchObject({ art: 'abgelehnt', beachten: true });
    expect(ausgangZeilen(liste)[0]?.text).toContain(ABWEICHEND_GRUND);
  });
  it('the machine passes the dropped ones on to „Meine Änderungen“', () => {
    const s = readFileSync('src/io/abgleich/maschine.ts', 'utf8');
    expect(s).toMatch(
      /ausstehendBereinigen\(a, ausstehend\);\s+await ausgangErgebnisse\(this\.kasten, abweichendeAbgelehnt\(ergebnisse, abweichend\)\);/,
    );
  });
});

describe('Z5: note on a merged person (Z-16)', () => {
  it('a change after the merge, written to the dropped person or its address, is listed until transferred', async () => {
    const { b, neu, m1, m2 } = klein();
    // addresses for the dropped person (m1's person) and a name
    let x = objektAnlegen(b, 'anschrift-1', 'anschrift', { personId: m1.personId, art: 'haupt' });
    x = aendern(x, 'as-1', 'anschrift-1', 'strasse', [e('Alt 1')], wer);
    const merge = await personenZusammenfuehrenVorgang(ctx('A'), x, neu, m2.personId, m1.personId);
    // B did not know of the merge: changes the address and the name of the dropped person
    const spaet = await vorgangAusAktion(
      ctx('B'),
      x,
      (y, w) => {
        let r = aendern(y, 'sp-1', 'anschrift-1', 'strasse', [e('Alt 1'), e('Neu 2')], w);
        r = aendern(r, 'sp-2', m1.personId, 'vorname', [e('Anja')], w);
        return r;
      },
      { seite: 'mitglieder' },
    );
    let s = anwendStandNeu(x);
    s = einzeln(s, merge.vorgang).stand;
    expect(zusammengefuehrtHinweise(s.bestand, TAG)).toEqual([]);
    const r = einzeln(s, spaet.vorgang);
    expect(ausgang(r)?.art).toBe('uebernommen'); // vorher stimmt am Quellobjekt (Z-16)
    s = r.stand;
    const hinweise = zusammengefuehrtHinweise(s.bestand, TAG);
    expect(hinweise.map((h) => `${h.quelleId}.${h.feld}`).sort()).toEqual(
      ['anschrift-1.strasse', `${m1.personId}.vorname`].sort(),
    );
    for (const h of hinweise) {
      expect(h.text).toMatch(/Änderung an zusammengeführter Person/);
      expect(h.text).toMatch(/auf die Kopie übertragen\?/);
    }
    const hAdr = hinweise.find((h) => h.quelleId === 'anschrift-1');
    expect(s.bestand.objekte.get(hAdr?.zielId ?? '')?.bezug.kopiertVon).toBe('anschrift-1');
    expect(hAdr?.zielId).not.toBe('anschrift-1');
    expect(hinweise.find((h) => h.feld === 'vorname')?.zielId).toBe(m2.personId);

    // transferred: the note goes away
    let t = s.bestand;
    for (const h of hinweise) {
      const q = t.objekte.get(h.quelleId);
      t = aendern(t, `ue-${h.aenderungId}`, h.zielId, h.feld, q?.felder[h.feld] ?? [], wer);
    }
    expect(zusammengefuehrtHinweise(t, TAG)).toEqual([]);
  });

  it('no note without a merge', () => {
    const { b } = klein();
    expect(zusammengefuehrtHinweise(b, TAG)).toEqual([]);
  });
});
