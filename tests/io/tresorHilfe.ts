// Helpers for the tests: a vault over a memory environment (no browser), already set up and open.
import { memoryEnvironment } from 'local-vault';
import type { Kasten } from '../../src/io/ablage';
import { Tresor, tresorErzeugen } from '../../src/io/tresor';

export const TEST_KENNUNG = 'test';
export const TEST_PASSPHRASE = 'testpassphrase';
export const TEST_RUNDEN = 1000;

export type TestTresor = Tresor & { readonly env: ReturnType<typeof memoryEnvironment> };

/**
 * A vault over a memory environment. By default the first user (`TEST_KENNUNG`) is set up and logged in on
 * first use, so a test that just stores something needs no login; with `ohneBenutzer` the vault stays in the
 * state of a fresh device (nothing set up).
 */
export function testTresor(opt: { readonly ohneBenutzer?: boolean } = {}): TestTresor {
  const env = memoryEnvironment();
  const t = tresorErzeugen(env, {
    minRounds: TEST_RUNDEN,
    vorher: async (v) => {
      const r = await v.startVault();
      if (!opt.ohneBenutzer) await v.setupFirstUser(TEST_KENNUNG, TEST_PASSPHRASE, TEST_RUNDEN);
      return r;
    },
  });
  return Object.assign(t, { env });
}

/** A second vault over the SAME stored data (another page object / another start of the app), logged in. */
export function testTresorAn(env: TestTresor['env']): TestTresor {
  const t = tresorErzeugen(env, {
    minRounds: TEST_RUNDEN,
    vorher: async (v) => {
      const r = await v.startVault();
      await v.loginUser(TEST_KENNUNG, TEST_PASSPHRASE);
      return r;
    },
  });
  return Object.assign(t, { env });
}

/** Every stored record of the vault as bytes (heads, blocks): for „nothing readable at rest“ checks. */
export function rohBytes(env: TestTresor['env']): string[] {
  return [...env.blobs.values()].map((r) => new TextDecoder('latin1').decode(r.ct));
}

export interface Zaehlung {
  /** Names written (`schreiben`) and removed (`entfernen`) through the vault, in order. */
  readonly puts: string[];
  readonly dels: string[];
  /** Number of writes allowed before every further write fails with „Speicher voll (Test)“. */
  bis: number;
}

/** Counts the writes and removals of a vault by name; `bis` makes writes fail (a crash at that point). */
export function zaehlen(t: Tresor): Zaehlung {
  const z: Zaehlung = { puts: [], dels: [], bis: Infinity };
  const schreiben = t.schreiben.bind(t);
  const entfernen = t.entfernen.bind(t);
  t.schreiben = async (name, inhalt) => {
    if (z.puts.length >= z.bis) throw new Error('Speicher voll (Test)');
    z.puts.push(name);
    await schreiben(name, inhalt);
  };
  t.entfernen = async (name) => {
    z.dels.push(name);
    await entfernen(name);
  };
  return z;
}

/** A store whose plain part is empty and unused: only the vault matters (for tests of the encrypted pieces). */
export function kastenAn(tresor: TestTresor): Kasten & { tresor: TestTresor } {
  return {
    tresor,
    get: async () => undefined,
    put: async () => undefined,
    del: async () => undefined,
    holenOderAnlegen: async <T>(_k: string, neu: T) => neu,
  };
}
