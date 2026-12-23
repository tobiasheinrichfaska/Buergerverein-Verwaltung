import { describe, expect, it } from 'vitest';
import { mitgliederliste } from '../../../src/logic/ansichten/mitgliederliste';
import { objektAnlegen } from '../../../src/logic/modell/bestand';
import { wertAm } from '../../../src/logic/modell/eintraege';
import {
  abtrennen,
  angehoerigenAufnehmen,
  angehoerigenEntfernen,
  hauptmitgliedAustreten,
  hauptmitgliedWechseln,
  teilnahmenAm,
  umhaengen,
} from '../../../src/logic/modell/familie';
import { mitgliedAnlegen } from '../../../src/logic/modell/mitglied';
import type { Bestand } from '../../../src/logic/modell/typen';
import { beispielAbbildung } from '../speicher/beispielstand';

const { bestand } = beispielAbbildung();
const wer = { am: '2026-11-19T10:00:00', von: 'anna', geraet: 'pc' };
const AB = '2027-01-01';
const zaehler = () => {
  let n = 0;
  return () => `h${++n}`;
};
const liste = mitgliederliste(bestand, '2026-11-19');
const partner = liste.find((z) => z.rolle === 'partner' && z.aktiv);
const haupt = liste.find(
  (z) => z.rolle === 'haupt' && z.aktiv && z.mitgliedschaftId === partner?.mitgliedschaftId,
);

/** The name as the hint shows it: first and last name, else what is there. */
function name(b: Bestand, personId: string): string {
  const p = b.objekte.get(personId);
  const vor = wertAm(p?.felder.vorname, AB);
  const nach = wertAm(p?.felder.nachname, AB);
  return [vor, nach]
    .filter((x) => typeof x === 'string' && x !== '')
    .join(' ')
    .trim();
}

/** Sample family with a head and a partner; a SEPA mandate hangs on the membership (added if missing). */
function familieMitMandat(withMandate: boolean) {
  if (!haupt || !partner) throw new Error('no family with partner');
  let b = bestand;
  if (withMandate) {
    b = objektAnlegen(b, 'mandat:familie3', 'mandat', {
      mitgliedschaftId: haupt.mitgliedschaftId,
      personId: haupt.personId,
    });
  } else {
    // the sample's mandates are dropped, so the membership has none
    b = {
      ...b,
      objekte: new Map([...b.objekte].filter(([, o]) => o.art !== 'mandat')),
    };
  }
  const alterZahler = wertAm(b.objekte.get(haupt.mitgliedschaftId)?.felder.zahlerPersonId, AB);
  return { b, alterZahler: typeof alterZahler === 'string' ? alterZahler : haupt.personId };
}

describe('payer change: hint about the SEPA mandate', () => {
  it('names both payers and says where the mandate belongs (hauptmitgliedWechseln)', () => {
    if (!haupt || !partner) throw new Error('setup');
    const { b, alterZahler } = familieMitMandat(true);
    const r = hauptmitgliedWechseln(
      b,
      zaehler(),
      haupt.mitgliedschaftId,
      partner.personId,
      AB,
      wer,
    );
    const a = name(b, alterZahler);
    const n = name(b, partner.personId);
    expect(r.hinweise).toEqual([
      `Der Zahler wechselt von ${a} zu ${n}. Das SEPA-Mandat gehört zum Konto von ${a}. Bitte prüfen, ob das Konto auf beide lautet; sonst ein neues Mandat einholen.`,
    ]);
  });

  it('the same hint comes when the head leaves (hauptmitgliedAustreten)', () => {
    if (!haupt || !partner) throw new Error('setup');
    const { b, alterZahler } = familieMitMandat(true);
    const r = hauptmitgliedAustreten(
      b,
      zaehler(),
      haupt.mitgliedschaftId,
      partner.personId,
      AB,
      wer,
    );
    const a = name(b, alterZahler);
    const n = name(b, partner.personId);
    expect(r.hinweise).toEqual([
      `Der Zahler wechselt von ${a} zu ${n}. Das SEPA-Mandat gehört zum Konto von ${a}. Bitte prüfen, ob das Konto auf beide lautet; sonst ein neues Mandat einholen.`,
    ]);
  });

  it('gives no hint when the membership has no mandate', () => {
    if (!haupt || !partner) throw new Error('setup');
    const { b } = familieMitMandat(false);
    const r = hauptmitgliedWechseln(
      b,
      zaehler(),
      haupt.mitgliedschaftId,
      partner.personId,
      AB,
      wer,
    );
    // the payer does change, but there is nothing to hint about
    expect(wertAm(r.bestand.objekte.get(haupt.mitgliedschaftId)?.felder.zahlerPersonId, AB)).toBe(
      partner.personId,
    );
    expect(r.hinweise).toEqual([]);
    const austritt = hauptmitgliedAustreten(
      b,
      zaehler(),
      haupt.mitgliedschaftId,
      partner.personId,
      AB,
      wer,
    );
    expect(austritt.hinweise).toEqual([]);
  });
});

describe('a dependant already planned as the next head', () => {
  if (!haupt || !partner) throw new Error('no family with partner');
  const mid = haupt.mitgliedschaftId;
  const k = zaehler();
  const ziel = mitgliedAnlegen(bestand, k, { nachname: 'Ziel', eintritt: '2026-01-01' }, wer);
  const geplant = hauptmitgliedWechseln(ziel.bestand, k, mid, partner.personId, AB, wer).bestand;
  const teilnahme =
    [...geplant.objekte.values()].find(
      (o) =>
        o.art === 'teilnahme' &&
        o.bezug.mitgliedschaftId === mid &&
        o.bezug.personId === partner.personId,
    )?.id ?? '';
  const aktionen: [string, (b: Bestand) => unknown][] = [
    ['be removed', (b) => angehoerigenEntfernen(b, k, teilnahme, '2026-12-31', wer)],
    ['split off', (b) => abtrennen(b, k, teilnahme, AB, wer)],
    ['be re-hung', (b) => umhaengen(b, k, teilnahme, ziel.mitgliedschaftId, AB, undefined, wer)],
  ];

  it.each(aktionen)('cannot %s: the family would have no head', (_, tun) => {
    expect(() => tun(geplant)).toThrow(/ab dem 01\.01\.2027 als Hauptmitglied vorgemerkt/);
  });

  it.each(aktionen)('can %s once the planned change is taken back', (_, tun) => {
    const zurueck = hauptmitgliedWechseln(geplant, k, mid, haupt.personId, AB, wer).bestand;
    expect(() => tun(zurueck)).not.toThrow();
  });
});

describe('the head who leaves is planned to take over again', () => {
  if (!haupt || !partner) throw new Error('no family with partner');
  const mid = haupt.mitgliedschaftId;
  const k = zaehler();
  const WIEDER = '2027-06-01';
  const hin = hauptmitgliedWechseln(bestand, k, mid, partner.personId, AB, wer).bestand;
  const geplant = hauptmitgliedWechseln(hin, k, mid, haupt.personId, WIEDER, wer).bestand;
  const austreten = (b: Bestand) =>
    hauptmitgliedAustreten(b, k, mid, partner.personId, '2026-12-31', wer);
  const hauptAm = (b: Bestand, tag: string) =>
    teilnahmenAm(b, mid, tag)
      .filter((t) => wertAm(t.felder.rolle, tag) === 'haupt')
      .map((t) => t.bezug.personId);

  it('cannot leave before that day: the family would have no head', () => {
    expect(() => austreten(geplant)).toThrow(/ab dem 01\.06\.2027 als Hauptmitglied vorgemerkt/);
  });

  it('can leave once somebody else is head from that day', () => {
    const zurueck = hauptmitgliedWechseln(geplant, k, mid, partner.personId, WIEDER, wer).bestand;
    const r = austreten(zurueck).bestand;
    expect(hauptAm(r, AB)).toEqual([partner.personId]);
    expect(hauptAm(r, WIEDER)).toEqual([partner.personId]);
  });
});

describe('a head change before one that is planned for another person', () => {
  if (!haupt || !partner) throw new Error('no family with partner');
  const mid = haupt.mitgliedschaftId;
  const k = zaehler();
  const SPAETER = '2027-03-01';
  const mit = angehoerigenAufnehmen(
    objektAnlegen(bestand, 'person:dritte', 'person'),
    k,
    { mitgliedschaftId: mid, personId: 'person:dritte', rolle: 'kind', ab: '2026-01-01' },
    wer,
  );
  const geplant = hauptmitgliedWechseln(mit, k, mid, partner.personId, SPAETER, wer).bestand;
  const hauptAm = (b: Bestand, tag: string) =>
    teilnahmenAm(b, mid, tag)
      .filter((t) => wertAm(t.felder.rolle, tag) === 'haupt')
      .map((t) => t.bezug.personId);
  const vorgemerkt = /ab dem 01\.03\.2027 als Hauptmitglied vorgemerkt/;

  it('is refused: the family would have two heads from the planned day', () => {
    expect(() => hauptmitgliedWechseln(geplant, k, mid, 'person:dritte', AB, wer)).toThrow(
      vorgemerkt,
    );
    expect(() =>
      hauptmitgliedAustreten(geplant, k, mid, 'person:dritte', '2026-12-31', wer),
    ).toThrow(vorgemerkt);
  });

  it('works once the planned change is settled on its day', () => {
    let b = hauptmitgliedWechseln(geplant, k, mid, 'person:dritte', SPAETER, wer).bestand;
    b = hauptmitgliedWechseln(b, k, mid, 'person:dritte', AB, wer).bestand;
    for (const tag of [AB, SPAETER, '2030-01-01'])
      expect(hauptAm(b, tag)).toEqual(['person:dritte']);
  });

  it('the planned person can take over earlier', () => {
    const b = hauptmitgliedWechseln(geplant, k, mid, partner.personId, AB, wer).bestand;
    for (const tag of [AB, SPAETER]) expect(hauptAm(b, tag)).toEqual([partner.personId]);
  });
});
