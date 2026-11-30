// Document files in the backup: export from one device, restore on another.
import { testTresor } from './tresorHilfe';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Kasten } from '../../src/io/ablage';
import {
  dateiLesen,
  dateiSpeichern,
  dateienEinspielen,
  dateienFuerSicherung,
  dateienGroesseVorab,
  gespeicherteKennungen,
} from '../../src/io/dokumentablage';
import { dokumentEntfernen } from '../../src/logic/dokumente/dokumente';
import { objektAnlegen } from '../../src/logic/modell/bestand';
import {
  RUNDEN_MIN,
  gebrauchteDokumentKennungen,
  sicherungInhaltLesen,
  sicherungVerschluesseln,
} from '../../src/logic/speicher/sicherung';
import { beispielstand } from '../logic/speicher/beispielstand';

function mapKasten(): Kasten {
  const m = new Map<string, unknown>();
  return {
    tresor: testTresor(),
    get: (k) => Promise.resolve(m.get(k)),
    put: (k, v) => {
      m.set(k, v);
      return Promise.resolve();
    },
    del: (k) => {
      m.delete(k);
      return Promise.resolve();
    },
    holenOderAnlegen: (k, neu) => {
      if (!m.has(k)) m.set(k, neu);
      return Promise.resolve(m.get(k));
    },
  };
}
const text = (s: string) => new TextEncoder().encode(s);

describe('document files in the backup (io)', () => {
  it('round trip between two devices; only named files are stored', async () => {
    const a = mapKasten();
    const k1 = await dateiSpeichern(a, text('eins'));
    const k2 = await dateiSpeichern(a, text('zwei (nicht genannt)'));
    const { dateien, meldungen } = await dateienFuerSicherung(a, [k1, k2]);
    expect(meldungen).toEqual([]);
    const t = await sicherungVerschluesseln(
      beispielstand(),
      'ein langer Satz für den Test',
      RUNDEN_MIN,
      dateien,
    );
    const gelesen = await sicherungInhaltLesen(t, 'ein langer Satz für den Test');
    expect(gelesen.dateien).toHaveLength(2);
    const b = mapKasten();
    const r = await dateienEinspielen(b, gelesen.dateien, [k1]);
    expect(r).toEqual({ eingespielt: 1, meldungen: [] });
    expect(await gespeicherteKennungen(b)).toEqual([k1]);
    expect(await dateiLesen(b, k1)).toEqual(text('eins'));
  });

  it('an error on one file is reported and the rest goes on', async () => {
    const b = mapKasten();
    const gut = text('gut');
    const ok = await dateiSpeichern(mapKasten(), gut);
    const zuGross = new Uint8Array(10 * 1024 * 1024 + 1);
    const r = await dateienEinspielen(
      b,
      [
        { kennung: 'b'.repeat(64), bytes: zuGross },
        { kennung: ok, bytes: gut },
      ],
      ['b'.repeat(64), ok],
    );
    expect(r.eingespielt).toBe(1);
    expect(r.meldungen).toHaveLength(1);
    expect(await dateiLesen(b, ok)).toEqual(gut);
  });

  it('SPE-8: a content that is not on the device is skipped when backing up, and the count is said', async () => {
    const a = mapKasten();
    const da = await dateiSpeichern(a, text('da'));
    expect(await dateienFuerSicherung(a, ['c'.repeat(64)])).toEqual({
      dateien: [],
      meldungen: ['1 Dokument hat seine Datei nicht auf diesem Gerät: sie fehlt in der Sicherung.'],
    });
    const r = await dateienFuerSicherung(a, ['c'.repeat(64), da, 'd'.repeat(64)]);
    expect(r.dateien.map((d) => d.kennung)).toEqual([da]);
    expect(r.meldungen).toEqual([
      '2 Dokumente haben ihre Datei nicht auf diesem Gerät: sie fehlen in der Sicherung.',
    ]);
  });

  it('R5B-2: a removed document whose file was freed is no gap; a document in force without file is', async () => {
    const a = mapKasten();
    const wer = { am: '2026-11-28T10:00:00', von: 'anna', geraet: 'pc' };
    const weg = 'c'.repeat(64);
    const fehlt = 'd'.repeat(64);
    const s0 = beispielstand();
    let b = objektAnlegen(s0.abbildung.bestand, 'dokument:weg', 'dokument', { kennung: weg });
    b = objektAnlegen(b, 'dokument:fehlt', 'dokument', { kennung: fehlt });
    let n = 0;
    b = dokumentEntfernen(b, () => `r${++n}`, 'dokument:weg', '2026-11-27', wer);
    const s = { ...s0, abbildung: { ...s0.abbildung, bestand: b } };
    const gebraucht = gebrauchteDokumentKennungen(s, '2026-11-28');
    expect([...gebraucht]).toEqual([fehlt]);
    expect((await dateienFuerSicherung(a, [weg], gebraucht)).meldungen).toEqual([]);
    expect((await dateienFuerSicherung(a, [weg, fehlt], gebraucht)).meldungen).toEqual([
      '1 Dokument hat seine Datei nicht auf diesem Gerät: sie fehlt in der Sicherung.',
    ]);
    expect(readFileSync('src/ui/seiten/Sicherung.tsx', 'utf8')).toMatch(
      /dateienFuerSicherung\(\s*ablage,\s*kennungen,\s*gebrauchteDokumentKennungen\(stand, heute\(\)\),?\s*\)/,
    );
  });

  it('SPE-6: the size of the files is known before any is read, and the page refuses too large ones', async () => {
    const a = mapKasten();
    const k1 = await dateiSpeichern(a, text('eins'));
    const k2 = await dateiSpeichern(a, text('zwei!'));
    const vorab = await dateienGroesseVorab(a, [k1, k2, k1, 'e'.repeat(64)]);
    expect(vorab).toBeGreaterThanOrEqual(9);
    expect(vorab).toBeLessThan(1024);
    const seite = readFileSync('src/ui/seiten/Sicherung.tsx', 'utf8');
    expect(seite).toMatch(
      /dateienZuGross\(await dateienGroesseVorab\(ablage, kennungen\)\)[\s\S]{0,160}return;[\s\S]{0,120}dateienFuerSicherung/,
    );
    expect(seite).toContain('Ohne Dateien sichern');
    expect(seite).toContain('onClick={() => void los(false)}');
  });
});
