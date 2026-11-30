import { describe, expect, it } from 'vitest';
import { mitgliedDetail } from '../../../src/logic/ansichten/mitgliedDetail';
import { mitgliederliste } from '../../../src/logic/ansichten/mitgliederliste';
import { objektAnlegen } from '../../../src/logic/modell/bestand';
import { wertAm } from '../../../src/logic/modell/eintraege';
import {
  hauptmitgliedAustreten,
  hauptmitgliedWechseln,
  zahlerwechselAbfrage,
} from '../../../src/logic/modell/familie';
import { LAUTET_AUF, ZAHLERWECHSEL_VERMERKE } from '../../../src/logic/modell/kontoinhaber';
import type { Bestand } from '../../../src/logic/modell/typen';
import { feldPruefen } from '../../../src/logic/pruefung/feld';
import { beispielAbbildung } from '../speicher/beispielstand';

const { bestand } = beispielAbbildung();
const wer = { am: '2026-11-19T10:00:00', von: 'anna', geraet: 'pc' };
const AB = '2027-01-01';
const zaehler = () => {
  let n = 0;
  return () => `k${++n}`;
};
const liste = mitgliederliste(bestand, '2026-11-19');
const partner = liste.find((z) => z.rolle === 'partner' && z.aktiv);
const haupt = liste.find(
  (z) => z.rolle === 'haupt' && z.aktiv && z.mitgliedschaftId === partner?.mitgliedschaftId,
);

function mitMandat(mit: boolean): Bestand {
  if (!haupt) throw new Error('setup');
  if (mit)
    return objektAnlegen(bestand, 'mandat:kto', 'mandat', {
      mitgliedschaftId: haupt.mitgliedschaftId,
      personId: haupt.personId,
    });
  return {
    ...bestand,
    objekte: new Map([...bestand.objekte].filter(([, o]) => o.art !== 'mandat')),
  };
}

describe('bank account: whom it belongs to', () => {
  it('has the fields lautetAuf and kontoinhaberName in the detail view, empty without an entry', () => {
    const bank = [...bestand.objekte.values()].find((o) => o.art === 'bankverbindung');
    const pid = bank?.bezug.personId;
    if (!pid) throw new Error('setup');
    const d = mitgliedDetail(bestand, pid, '2026-11-19');
    const felder = d?.banken.flatMap((x) => x.felder.map((f) => f.feld));
    expect(felder).toContain('lautetAuf');
    expect(felder).toContain('kontoinhaberName');
  });
  it('is not filled by the SPG import', () => {
    for (const o of bestand.objekte.values()) {
      if (o.art === 'bankverbindung') {
        expect(o.felder.lautetAuf).toBeUndefined();
        expect(o.felder.kontoinhaberName).toBeUndefined();
      }
    }
  });
  it('checks the values of lautetAuf', () => {
    for (const w of LAUTET_AUF)
      expect(feldPruefen('bankverbindung', 'lautetAuf', w)?.ok).toBe(true);
    expect(feldPruefen('bankverbindung', 'lautetAuf', 'Nachbar')?.ok).toBe(false);
    expect(feldPruefen('bankverbindung', 'lautetAuf', '')).toBeUndefined();
  });
});

describe('payer change needs a confirmation', () => {
  it('asks only when the payer changes and a mandate exists', () => {
    if (!haupt || !partner) throw new Error('setup');
    const a = zahlerwechselAbfrage(mitMandat(true), haupt.mitgliedschaftId, partner.personId, AB);
    expect(a?.text).toMatch(/^Das Konto lautet auf .+\. Bestätigen:/);
    expect(a?.optionen).toEqual([...ZAHLERWECHSEL_VERMERKE]);
    expect(
      zahlerwechselAbfrage(mitMandat(false), haupt.mitgliedschaftId, partner.personId, AB),
    ).toBeUndefined();
  });
  it('returns bestaetigungNoetig and stores the note when the user confirmed', () => {
    if (!haupt || !partner) throw new Error('setup');
    const b = mitMandat(true);
    const ohne = hauptmitgliedWechseln(
      b,
      zaehler(),
      haupt.mitgliedschaftId,
      partner.personId,
      AB,
      wer,
    );
    expect(ohne.bestaetigungNoetig?.optionen.length).toBe(2);
    const mit = hauptmitgliedWechseln(
      b,
      zaehler(),
      haupt.mitgliedschaftId,
      partner.personId,
      AB,
      wer,
      'partner',
      ZAHLERWECHSEL_VERMERKE[1],
    );
    expect(mit.bestaetigungNoetig).toBeUndefined();
    const m = mit.bestand.objekte.get(haupt.mitgliedschaftId);
    expect(wertAm(m?.felder.zahlerwechselVermerk, AB)).toBe(ZAHLERWECHSEL_VERMERKE[1]);
    expect(m?.felder.zahlerwechselVermerk?.[0]?.gueltigAb).toBe(AB);
  });
  it('also works when the head leaves', () => {
    if (!haupt || !partner) throw new Error('setup');
    const r = hauptmitgliedAustreten(
      mitMandat(true),
      zaehler(),
      haupt.mitgliedschaftId,
      partner.personId,
      AB,
      wer,
      ZAHLERWECHSEL_VERMERKE[0],
    );
    expect(r.bestaetigungNoetig).toBeUndefined();
    const m = r.bestand.objekte.get(haupt.mitgliedschaftId);
    expect(wertAm(m?.felder.zahlerwechselVermerk, AB)).toBe(ZAHLERWECHSEL_VERMERKE[0]);
  });
  it('stores no note without a mandate', () => {
    if (!haupt || !partner) throw new Error('setup');
    const r = hauptmitgliedWechseln(
      mitMandat(false),
      zaehler(),
      haupt.mitgliedschaftId,
      partner.personId,
      AB,
      wer,
      'partner',
      ZAHLERWECHSEL_VERMERKE[0],
    );
    expect(r.bestaetigungNoetig).toBeUndefined();
    expect(
      r.bestand.objekte.get(haupt.mitgliedschaftId)?.felder.zahlerwechselVermerk,
    ).toBeUndefined();
  });
});
