// Backup with document files: round trip, old files without files, tampered bytes.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { artenAm, dokumentAblegen } from '../../../src/logic/dokumente/dokumente';
import { kennungVon } from '../../../src/logic/dokumente/datei';
import { mitgliederliste } from '../../../src/logic/ansichten/mitgliederliste';
import {
  RUNDEN_MIN,
  SicherungFehler,
  SICHERUNG_DATEIEN_MAX_BYTES,
  dateienGroesse,
  dateienZuGross,
  dokumentKennungen,
  sicherungEntschluesseln,
  sicherungInhaltLesen,
  sicherungVerschluesseln,
} from '../../../src/logic/speicher/sicherung';
import { standText, type Vereinsstand } from '../../../src/logic/speicher/vereinsstand';
import { beispielstand } from './beispielstand';

const PASS = 'ein langer Satz für den Test';
const basis = beispielstand();
const tag = '2026-11-19';
const bytes = new TextEncoder().encode('Inhalt des Dokuments');

async function standMitDokument(): Promise<{ stand: Vereinsstand; kennung: string }> {
  const kennung = await kennungVon(bytes);
  const person = mitgliederliste(basis.abbildung.bestand, tag)[0];
  if (!person) throw new Error('no member');
  let n = 0;
  const r = dokumentAblegen(
    basis.abbildung.bestand,
    () => `dok-${++n}`,
    {
      name: 'Test.pdf',
      art: artenAm(basis.abbildung.bestand, tag)[0] ?? 'Sonstiges',
      datum: tag,
      personId: person.personId,
      kennung,
      groesse: bytes.length,
      medientyp: 'application/pdf',
    },
    { am: '2026-11-19T12:00:00', von: 'anna' },
  );
  return {
    stand: { ...basis, abbildung: { ...basis.abbildung, bestand: r.bestand } },
    kennung,
  };
}

afterEach(() => vi.restoreAllMocks());

describe('backup with document files', () => {
  it('round trip brings the files back and the stock stays equal', async () => {
    const { stand, kennung } = await standMitDokument();
    expect(dokumentKennungen(stand)).toEqual([kennung]);
    const t = await sicherungVerschluesseln(stand, PASS, RUNDEN_MIN, [{ kennung, bytes }]);
    expect(t).not.toContain('Inhalt des Dokuments');
    const r = await sicherungInhaltLesen(t, PASS);
    expect(r.meldungen).toEqual([]);
    expect(r.dateien).toHaveLength(1);
    expect(r.dateien[0]?.kennung).toBe(kennung);
    expect([...(r.dateien[0]?.bytes ?? [])]).toEqual([...bytes]);
    expect(standText(r.stand)).toBe(standText(stand));
    expect(standText(await sicherungEntschluesseln(t, PASS))).toBe(standText(stand));
  });

  it('an older file without files stays readable (no files, no messages)', async () => {
    const t = await sicherungVerschluesseln(basis, PASS, RUNDEN_MIN);
    const r = await sicherungInhaltLesen(t, PASS);
    expect(r.dateien).toEqual([]);
    expect(r.meldungen).toEqual([]);
    expect(standText(r.stand)).toBe(standText(basis));
  });

  it('refuses to write a content that does not match its identifier', async () => {
    const { stand, kennung } = await standMitDokument();
    await expect(
      sicherungVerschluesseln(stand, PASS, RUNDEN_MIN, [
        { kennung, bytes: new TextEncoder().encode('manipuliert') },
      ]),
    ).rejects.toThrow(SicherungFehler);
  });

  it('leaves out a file whose bytes were changed in the file, keeps the others', async () => {
    const { stand, kennung } = await standMitDokument();
    const andere = new TextEncoder().encode('zweite Datei');
    const kennung2 = await kennungVon(andere);
    // tamper inside the encryption: swap the bytes of the first file after they passed the writer's check
    const echt = crypto.subtle.encrypt.bind(crypto.subtle);
    vi.spyOn(crypto.subtle, 'encrypt').mockImplementation(((
      a: unknown,
      k: CryptoKey,
      d: BufferSource,
    ) => {
      const o = JSON.parse(new TextDecoder().decode(d as Uint8Array)) as {
        dateien: { kennung: string; daten: string }[];
      };
      const e = o.dateien.find((x) => x.kennung === kennung);
      if (e) e.daten = btoa('manipuliert');
      return echt(a as AesGcmParams, k, new TextEncoder().encode(JSON.stringify(o)));
    }) as typeof crypto.subtle.encrypt);
    const t = await sicherungVerschluesseln(stand, PASS, RUNDEN_MIN, [
      { kennung, bytes },
      { kennung: kennung2, bytes: andere },
    ]);
    vi.restoreAllMocks();
    const r = await sicherungInhaltLesen(t, PASS);
    expect(r.dateien.map((d) => d.kennung)).toEqual([kennung2]);
    expect(r.meldungen).toHaveLength(1);
    expect(r.meldungen[0]).toContain('passt nicht zur Kennung');
  });

  it('SPE-6: a backup with files is refused above 250 MB, before anything is encoded', async () => {
    expect(dateienZuGross(SICHERUNG_DATEIEN_MAX_BYTES)).toBeUndefined();
    expect(dateienZuGross(SICHERUNG_DATEIEN_MAX_BYTES + 1)).toContain('Bitte ohne Dateien sichern');
    expect(SICHERUNG_DATEIEN_MAX_BYTES).toBe(250 * 1024 * 1024);
    const gross = { length: 260 * 1024 * 1024 } as unknown as Uint8Array;
    await expect(
      sicherungVerschluesseln(basis, PASS, RUNDEN_MIN, [{ kennung: 'f'.repeat(64), bytes: gross }]),
    ).rejects.toThrow(/nur bis 250,0 MB/);
    // two files that are below the limit each, but not together
    const teil = { length: 130 * 1024 * 1024 } as unknown as Uint8Array;
    await expect(
      sicherungVerschluesseln(basis, PASS, RUNDEN_MIN, [
        { kennung: 'f'.repeat(64), bytes: teil },
        { kennung: 'e'.repeat(64), bytes: teil },
      ]),
    ).rejects.toThrow(/260,0 MB groß/);
  });

  it('size helper warns from 500 MB', () => {
    expect(dateienGroesse([{ kennung: 'a', bytes }]).stand).toBe('ok');
    const gross = { length: 500 * 1024 * 1024 } as unknown as Uint8Array;
    expect(dateienGroesse([{ kennung: 'a', bytes: gross }]).stand).toBe('warnung');
  });
});
