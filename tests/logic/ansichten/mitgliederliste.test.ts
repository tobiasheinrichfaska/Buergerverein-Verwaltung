import { describe, expect, it } from 'vitest';
import { mitgliederliste, suchen } from '../../../src/logic/ansichten/mitgliederliste';
import { wertAm } from '../../../src/logic/modell/eintraege';
import { beispielAbbildung } from '../speicher/beispielstand';

const { bestand } = beispielAbbildung();
const liste = mitgliederliste(bestand, '2026-11-19');

describe('member list', () => {
  it('a row per person in a membership, sorted by name', () => {
    expect(liste).toHaveLength(162); // 160 members + 2 deleted for good
    for (let i = 1; i < liste.length; i++) {
      const a = liste[i - 1];
      const b = liste[i];
      if (!a || !b) continue;
      const vergleich =
        a.nachname.localeCompare(b.nachname, 'de') || a.vorname.localeCompare(b.vorname, 'de');
      expect(vergleich, `${a.nachname} / ${b.nachname}`).toBeLessThanOrEqual(0);
    }
    expect(liste.filter((z) => z.rolle === 'partner').every((z) => z.art === 'familie')).toBe(true);
  });

  it('shows the membership number, the SPG number only when there is none (owner decision 5)', () => {
    for (const z of liste) {
      const m = bestand.objekte.get(z.mitgliedschaftId);
      const nr = m ? wertAm(m.felder.mitgliedsnummer, '2026-11-19') : null;
      const spg = bestand.objekte.get(z.personId)?.bezug.spgMitgliedId ?? '';
      expect(z.nummer).toBe(typeof nr === 'string' && nr !== '' ? nr : spg);
    }
  });

  it('active means entered and not yet left on that day', () => {
    const weg = liste.find((z) => z.austritt !== '' && z.austritt < '2026-11-19');
    expect(weg?.aktiv).toBe(false);
    expect(liste.some((z) => z.aktiv)).toBe(true);
  });

  it('a deleted member is never active and names the day', () => {
    const geloescht = liste.filter((z) => z.geloescht !== '');
    expect(geloescht.map((z) => [z.nummer, z.geloescht])).toEqual(
      expect.arrayContaining([
        ['0000000501', '2023-01-15'],
        ['0000000502', '2023-02-15'],
      ]),
    );
    expect(geloescht.every((z) => !z.aktiv)).toBe(true);
  });

  it('search in number, names and place, ignoring case and umlauts', () => {
    const z = liste[0];
    if (!z) throw new Error('leer');
    expect(suchen(liste, z.nummer)).toContainEqual(z);
    expect(suchen(liste, `${z.nachname.toUpperCase()} ${z.ort}`)).toContainEqual(z);
    expect(suchen(liste, '')).toHaveLength(liste.length);
    const umlaut = liste.find((x) => /[äöüÄÖÜ]/.test(x.nachname));
    if (umlaut) {
      const ohne = umlaut.nachname.normalize('NFD').replace(/\p{M}/gu, '');
      expect(suchen(liste, ohne)).toContainEqual(umlaut);
    }
  });
});
