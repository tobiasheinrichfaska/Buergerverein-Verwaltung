import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  entschluessele,
  FORMAT,
  generiere,
  imRepo,
  MIN_RUNDEN,
  oeffentlichAus,
  paarPasst,
  verschluessele,
  type SchluesselDatei,
} from '../../scripts/freigabe-schluessel.mjs';

const PW = 'ein-sehr-langes-testwort-1';
let paar: Awaited<ReturnType<typeof generiere>>;
let datei: SchluesselDatei;

beforeAll(async () => {
  paar = await generiere();
  datei = await verschluessele(paar.privat, paar.oeffentlich, PW);
});

const kopie = (): SchluesselDatei => JSON.parse(JSON.stringify(datei)) as SchluesselDatei;

describe('release key file', () => {
  it('round trip gives the same keys, which belong together', async () => {
    const r = await entschluessele(datei, PW);
    expect(r.privat).toEqual(paar.privat);
    expect(r.oeffentlich).toEqual(paar.oeffentlich);
    expect(await paarPasst(r.privat, r.oeffentlich)).toBe(true);
  });

  it('has the agreed shape', () => {
    expect(datei.format).toBe(FORMAT);
    expect(datei.runden).toBeGreaterThanOrEqual(600000);
    expect(Buffer.from(datei.salt, 'base64')).toHaveLength(16);
    expect(Buffer.from(datei.iv, 'base64')).toHaveLength(12);
  });

  it('keeps the private value out of the file in clear', () => {
    const text = JSON.stringify(datei);
    expect(text).not.toContain(paar.privat.d as string);
    expect(datei.oeffentlich).not.toHaveProperty('d');
    expect(oeffentlichAus(datei)).toEqual(paar.oeffentlich);
  });

  it('refuses a wrong passphrase', async () => {
    await expect(entschluessele(datei, 'ein-ganz-anderes-testwort')).rejects.toThrow();
  });

  it('refuses tampered ciphertext, format and rounds', async () => {
    const c = kopie();
    const roh = Buffer.from(c.chiffrat, 'base64');
    roh[0] = (roh[0] ?? 0) ^ 1;
    c.chiffrat = roh.toString('base64');
    await expect(entschluessele(c, PW)).rejects.toThrow();

    const f = kopie();
    f.format = 'bv-freigabeschluessel:2';
    await expect(entschluessele(f, PW)).rejects.toThrow();

    const r = kopie();
    r.runden += 1; // right size, but bound as authenticated data
    await expect(entschluessele(r, PW)).rejects.toThrow();
  });

  it('refuses rounds below the minimum when reading and when writing', async () => {
    const r = kopie();
    r.runden = MIN_RUNDEN - 1;
    await expect(entschluessele(r, PW)).rejects.toThrow(/Runden/);
    expect(() => oeffentlichAus(r)).toThrow();
    await expect(verschluessele(paar.privat, paar.oeffentlich, PW, 1000)).rejects.toThrow();
  });

  it('refuses a short passphrase', async () => {
    await expect(verschluessele(paar.privat, paar.oeffentlich, 'kurz')).rejects.toThrow();
  });

  it('detects a public key that does not match the private one', async () => {
    const anderes = await generiere();
    expect(await paarPasst(paar.privat, anderes.oeffentlich)).toBe(false);
  });
});

describe('place of the file', () => {
  it('knows the work tree of this repo (when it is a git checkout)', () => {
    const wurzel = join(import.meta.dirname, '..', '..');
    let git = true;
    try {
      execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: wurzel, stdio: 'ignore' });
    } catch {
      git = false;
    }
    expect(imRepo(join(wurzel, 'schluessel.json'))).toBe(git);
  });

  it('allows a folder outside any work tree', () => {
    const d = mkdtempSync(join(tmpdir(), 'bv-key-'));
    try {
      expect(imRepo(join(d, 'k.json'))).toBe(false);
    } finally {
      rmSync(d, { recursive: true });
    }
  });
});
