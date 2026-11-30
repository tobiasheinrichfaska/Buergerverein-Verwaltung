import { describe, expect, it } from 'vitest';
import { mitgliederliste } from '../../../src/logic/ansichten/mitgliederliste';
import { objektAnlegen } from '../../../src/logic/modell/bestand';
import { wertAm } from '../../../src/logic/modell/eintraege';
import { hauptmitgliedAustreten, hauptmitgliedWechseln } from '../../../src/logic/modell/familie';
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
