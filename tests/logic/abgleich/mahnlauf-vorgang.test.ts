// The dunning run as a transaction (#20b): equivalence with the direct function, the uniqueness key per
// membership and stage (a second device that dunned the same one gets a proposal), the reversal once per run.
import { describe, expect, it } from 'vitest';
import {
  anwendStandNeu,
  bestandKanonisch,
  vorgangAnwenden,
  type AnwendKontext,
} from '../../../src/logic/abgleich/anwenden';
import {
  mahnlaufBuchenVorgang,
  mahnlaufRueckgaengigVorgang,
  type VorgangKontext,
} from '../../../src/logic/abgleich/fachvorgang';
import { kanonisch } from '../../../src/logic/modell/kanonisch';
import { aendern, objektAnlegen, type Wer } from '../../../src/logic/modell/bestand';
import { LEERER_BESTAND, type Bestand, type Wert } from '../../../src/logic/modell/typen';
import { mahnkandidaten } from '../../../src/logic/mahnwesen/kandidaten';
import { mahnungen } from '../../../src/logic/mahnwesen/kandidaten';

const AM = '2026-11-20T10:00:00';
const TAG = '2026-11-20';
const wer: Wer = { am: AM, von: 'anna', geraet: 'A' };
const KT: AnwendKontext = { tag: TAG };
const fest = (n: number) => new Uint8Array(n).fill(5);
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
const zaehler = (p: string) => {
  let n = 0;
  return () => `${p}${++n}`;
};
const eintrag = (wert: Wert) => ({ wert, erfasstAm: AM, quelle: 'app' as const });

function mitOffenemPosten(): Bestand {
  const z = zaehler('s');
  let b = LEERER_BESTAND;
  const setze = (id: string, feld: string, wert: Wert) => {
    b = aendern(b, z(), id, feld, [eintrag(wert)], wer);
  };
  b = objektAnlegen(b, 'p', 'person');
  setze('p', 'vorname', 'Erika');
  setze('p', 'nachname', 'Muster');
  b = objektAnlegen(b, 'm1', 'mitgliedschaft');
  setze('m1', 'mitgliedsnummer', '1');
  setze('m1', 'zahlerPersonId', 'p');
  b = objektAnlegen(b, 't1', 'teilnahme', { mitgliedschaftId: 'm1', personId: 'p' });
  setze('t1', 'rolle', 'haupt');
  b = objektAnlegen(b, 'k0', 'kontobuchung', { mitgliedschaftId: 'm1', personId: 'p' });
  setze('k0', 'datum', '2026-01-15');
  setze('k0', 'art', 'soll');
  setze('k0', 'betragCent', 2400);
  setze('k0', 'text', 'Beitrag');
  return b;
}

const objekteVon = (b: Bestand) => kanonisch((bestandKanonisch(b) as { objekte: unknown }).objekte);

describe('dunning run as a transaction', () => {
  it('equals the direct run; the same membership at the same stage on a second device is a proposal', async () => {
    const start = mitOffenemPosten();
    const kandidaten = mahnkandidaten(start, TAG).filter((k) => k.art === 'mahnen');
    expect(kandidaten.length).toBe(1);
    const a = await mahnlaufBuchenVorgang(ctx('A'), start, zaehler('a'), kandidaten, TAG);
    expect(a.vorgang.kopf.atomar).toBe(true);
    expect(a.vorgang.kopf.eindeutig).toEqual([`mahnung:m1:${kandidaten[0]?.stufe}`]);
    const r = vorgangAnwenden(anwendStandNeu(start), a.vorgang, 1, KT);
    expect(r.ergebnisse[0]?.ausgang.art).toBe('uebernommen');
    expect(objekteVon(r.stand.bestand)).toBe(objekteVon(a.bestand));
    expect(mahnungen(r.stand.bestand)).toHaveLength(1);
    // B did the same on the same starting stock: whole transaction a proposal, no second letter
    const b = await mahnlaufBuchenVorgang(ctx('B'), start, zaehler('b'), kandidaten, TAG);
    const r2 = vorgangAnwenden(r.stand, b.vorgang, 2, KT);
    expect(r2.ergebnisse[0]?.ausgang.art).toBe('vorschlag');
    expect(mahnungen(r2.stand.bestand)).toHaveLength(1);
  });

  it('after taking the run back the same stage can be booked again, once', async () => {
    const start = mitOffenemPosten();
    const kandidaten = mahnkandidaten(start, TAG).filter((k) => k.art === 'mahnen');
    const a = await mahnlaufBuchenVorgang(ctx('A'), start, zaehler('a'), kandidaten, TAG);
    let s = vorgangAnwenden(anwendStandNeu(start), a.vorgang, 1, KT).stand;
    const z = await mahnlaufRueckgaengigVorgang(
      ctx('A', 2),
      a.bestand,
      zaehler('r'),
      a.ergebnis.laufId,
      TAG,
    );
    s = vorgangAnwenden(s, z.vorgang, 2, KT).stand;
    const neu = mahnkandidaten(z.bestand, TAG).filter((k) => k.art === 'mahnen');
    expect(neu.map((k) => k.stufe)).toEqual(kandidaten.map((k) => k.stufe));
    const w = await mahnlaufBuchenVorgang(ctx('A', 3), z.bestand, zaehler('w'), neu, TAG);
    const r = vorgangAnwenden(s, w.vorgang, 3, KT);
    expect(r.ergebnisse[0]?.ausgang.art).toBe('uebernommen');
    expect(mahnungen(r.stand.bestand).filter((m) => m.aktiv)).toHaveLength(1);
    // a second device booked the same stage again at the same time: still a proposal
    const w2 = await mahnlaufBuchenVorgang(ctx('B'), z.bestand, zaehler('v'), neu, TAG);
    const r2 = vorgangAnwenden(r.stand, w2.vorgang, 4, KT);
    expect(r2.ergebnisse[0]?.ausgang.art).toBe('vorschlag');
  });

  it('taking the run back: equivalence, once per run', async () => {
    const start = mitOffenemPosten();
    const kandidaten = mahnkandidaten(start, TAG).filter((k) => k.art === 'mahnen');
    const a = await mahnlaufBuchenVorgang(ctx('A'), start, zaehler('a'), kandidaten, TAG);
    const laufId = a.ergebnis.laufId;
    let s = vorgangAnwenden(anwendStandNeu(start), a.vorgang, 1, KT).stand;
    const z1 = await mahnlaufRueckgaengigVorgang(ctx('A', 2), a.bestand, zaehler('r'), laufId, TAG);
    s = vorgangAnwenden(s, z1.vorgang, 2, KT).stand;
    expect(objekteVon(s.bestand)).toBe(objekteVon(z1.bestand));
    expect(mahnungen(s.bestand).filter((m) => m.aktiv)).toHaveLength(0);
    // a second device took the same run back at the same time: a proposal
    const z2 = await mahnlaufRueckgaengigVorgang(ctx('B'), a.bestand, zaehler('q'), laufId, TAG);
    const r = vorgangAnwenden(s, z2.vorgang, 3, KT);
    expect(r.ergebnisse[0]?.ausgang.art).toBe('vorschlag');
  });
});
