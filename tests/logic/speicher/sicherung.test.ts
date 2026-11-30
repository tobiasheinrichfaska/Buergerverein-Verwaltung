// The backup file: round trip, wrong passphrase, damaged or foreign files, key data preview.
import { describe, expect, it } from 'vitest';
import {
  RUNDEN_MIN,
  SICHERUNG_FORMAT,
  SicherungFehler,
  passphraseStaerke,
  sicherungEckdaten,
  sicherungEntschluesseln,
  sicherungVerschluesseln,
  sicherungsDateiname,
} from '../../../src/logic/speicher/sicherung';
import { standText } from '../../../src/logic/speicher/vereinsstand';
import { beispielstand } from './beispielstand';

const stand = beispielstand();
const PASS = 'ein langer Satz für den Test';
const datei = () => sicherungVerschluesseln(stand, PASS, RUNDEN_MIN);
type Roh = Record<string, unknown>;
const mit = async (aendern: (o: Roh) => void) => {
  const o = JSON.parse(await datei()) as Roh;
  aendern(o);
  return JSON.stringify(o);
};

describe('backup file', () => {
  it('round trip gives the same stock and holds no clear text', async () => {
    const t = await datei();
    expect(JSON.parse(t).format).toBe(SICHERUNG_FORMAT);
    expect(JSON.parse(t).runden).toBeGreaterThanOrEqual(210_000);
    expect(t).not.toContain(stand.datei);
    const zurueck = await sicherungEntschluesseln(t, PASS);
    expect(standText(zurueck)).toBe(standText(stand));
  });

  it('two files of the same stock differ (random salt and iv)', async () => {
    expect(await datei()).not.toBe(await datei());
  });

  it('refuses a short passphrase and too few rounds', async () => {
    await expect(sicherungVerschluesseln(stand, 'kurz')).rejects.toThrow(SicherungFehler);
    await expect(sicherungVerschluesseln(stand, PASS, 1000)).rejects.toThrow(SicherungFehler);
  });

  it('wrong passphrase is reported cleanly', async () => {
    await expect(sicherungEntschluesseln(await datei(), PASS + 'x')).rejects.toThrow(
      /falsche Passphrase/,
    );
  });

  it('a changed ciphertext, header or round count is refused', async () => {
    const t = await datei();
    const ct = (JSON.parse(t) as { ct: string }).ct;
    const anders = ct.startsWith('A') ? 'B' + ct.slice(1) : 'A' + ct.slice(1);
    await expect(sicherungEntschluesseln(await mit((o) => (o.ct = anders)), PASS)).rejects.toThrow(
      SicherungFehler,
    );
    await expect(
      sicherungEntschluesseln(await mit((o) => (o.runden = RUNDEN_MIN + 1)), PASS),
    ).rejects.toThrow(/falsche Passphrase|verändert/);
  });

  it('damaged files are refused with a message', async () => {
    await expect(sicherungEntschluesseln('kein json', PASS)).rejects.toThrow(/keine Sicherung/);
    await expect(sicherungEntschluesseln('[]', PASS)).rejects.toThrow(/keine Sicherung/);
    await expect(sicherungEntschluesseln('{"format":"anders"}', PASS)).rejects.toThrow(
      /keine Sicherung/,
    );
    await expect(sicherungEntschluesseln(await mit((o) => delete o.salt), PASS)).rejects.toThrow(
      /beschädigt/,
    );
    await expect(sicherungEntschluesseln(await mit((o) => (o.iv = '!!!')), PASS)).rejects.toThrow(
      /Base64/,
    );
    await expect(sicherungEntschluesseln(await mit((o) => (o.extra = 1)), PASS)).rejects.toThrow(
      /unbekanntes Feld/,
    );
    await expect(sicherungEntschluesseln(await mit((o) => (o.runden = 5)), PASS)).rejects.toThrow(
      /Rundenzahl/,
    );
    await expect(sicherungEntschluesseln(await mit((o) => (o.ct = '')), PASS)).rejects.toThrow(
      /Längen/,
    );
  });

  it('an unknown version is named', async () => {
    await expect(
      sicherungEntschluesseln(await mit((o) => (o.format = 'bv-sicherung:2')), PASS),
    ).rejects.toThrow(/Version.*bv-sicherung:2/);
  });

  it('key data preview counts the persons', () => {
    const e = sicherungEckdaten(stand);
    const personen = [...stand.abbildung.bestand.objekte.values()].filter(
      (o) => o.art === 'person',
    ).length;
    expect(personen).toBeGreaterThan(0);
    expect(e).toMatchObject({
      datei: stand.datei,
      sicherungAm: stand.sicherungAm,
      uebernommenAm: stand.uebernommenAm,
      personen,
    });
    expect(e.objekte).toBe(stand.abbildung.bestand.objekte.size);
  });

  it('file name carries the day', () => {
    expect(sicherungsDateiname('2026-11-19T10:00:00')).toBe('bv-sicherung-2026-11-19.json');
  });

  it('strength hint', () => {
    expect(passphraseStaerke('abc').stufe).toBe(0);
    expect(passphraseStaerke('aaaaaaaaaaaa').stufe).toBe(0);
    expect(passphraseStaerke('abcdefghij').stufe).toBe(1);
    expect(passphraseStaerke('Abcdefghij1').stufe).toBe(2);
    expect(passphraseStaerke('ein langer Satz aus Wörtern').stufe).toBe(3);
  });
});
