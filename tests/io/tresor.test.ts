// Measure 7 of the security review, now by the vault (local-vault, users mode): the data key is bound to the
// passphrase, everything encrypted opens only after a login, a further user needs a logged-in one.
import {
  createDataKey,
  createUserEntry,
  createVault,
  memoryEnvironment,
  parseUsersBundle,
  usersBundle,
} from 'local-vault';
import { describe, expect, it } from 'vitest';
import { GesperrtFehler, bestandLaden, bestandSpeichern } from '../../src/io/ablage';
import { beiSitzungsende } from '../../src/io/tresor';
import { dateiLesen, dateiSpeichern } from '../../src/io/dokumentablage';
import { TRESOR_PRAEFIX, Tresor, TresorFehler } from '../../src/io/tresor';
import { beispielstand } from '../logic/speicher/beispielstand';
import { TEST_RUNDEN, kastenAn, testTresor, testTresorAn } from './tresorHilfe';

const R = TEST_RUNDEN;
const neuerKasten = () => kastenAn(testTresor({ ohneBenutzer: true }));

describe('vault of the device', () => {
  it('the app has no way to read the data key out: the narrow interface hands out bytes and names only', () => {
    expect(Object.getOwnPropertyNames(Tresor.prototype).sort()).toEqual(
      [
        'constructor',
        'zustand',
        'offen',
        'angemeldet',
        'benutzer',
        'hatRing',
        'einrichten',
        'anmelden',
        'benutzerHinzufuegen',
        'passphraseAendern',
        'benutzerEintrag',
        'schliessen',
        'vernichten',
        'beiFremderAenderung',
        'aufgeraeumt',
        'aufraeumenAnstossen',
        'pruefenOffen',
        'schreiben',
        'lesen',
        'lesenText',
        'entfernen',
        'auflisten',
        'groessen',
        'gespeichert',
        'bereit',
      ].sort(),
    );
  });

  it('a fresh device is in the state „setup“, a device with a ring „gesperrt“, a logged-in one „offen“', async () => {
    const k = neuerKasten();
    expect(await k.tresor.zustand()).toBe('setup');
    await k.tresor.einrichten('anna', 'passphrase-eins', R);
    expect(await k.tresor.zustand()).toBe('offen');
    await k.tresor.schliessen();
    expect(await k.tresor.zustand()).toBe('gesperrt');
    expect(await k.tresor.hatRing()).toBe(true);
  });

  it('the stock is stored encrypted and opens only after the login', async () => {
    const k = neuerKasten();
    await k.tresor.einrichten('anna', 'passphrase-eins', R);
    await bestandSpeichern(k, beispielstand());
    expect((await bestandLaden(k)).art).toBe('da');
    await k.tresor.schliessen();
    // without the data key nothing opens
    expect((await bestandLaden(k)).art).toBe('unlesbar');
    expect(await k.tresor.anmelden('anna', 'falsche passphrase')).toBe('falsch');
    expect((await bestandLaden(k)).art).toBe('unlesbar');
    expect(await k.tresor.anmelden('anna', 'passphrase-eins')).toBe('ok');
    expect((await bestandLaden(k)).art).toBe('da');
  });

  it('refuses to write while nobody is logged in, also on a device that was never set up', async () => {
    const k = neuerKasten();
    await expect(bestandSpeichern(k, beispielstand())).rejects.toBeInstanceOf(GesperrtFehler);
    await k.tresor.einrichten('anna', 'passphrase-eins', R);
    await k.tresor.schliessen();
    await expect(bestandSpeichern(k, beispielstand())).rejects.toBeInstanceOf(GesperrtFehler);
    await expect(dateiSpeichern(k, new Uint8Array([1]))).rejects.toBeInstanceOf(GesperrtFehler);
  });

  it('document files open only while logged in', async () => {
    const k = neuerKasten();
    await k.tresor.einrichten('anna', 'passphrase-eins', R);
    const kennung = await dateiSpeichern(k, new TextEncoder().encode('Inhalt A'));
    expect(await dateiLesen(k, kennung)).toBeDefined();
    await k.tresor.schliessen();
    expect(await dateiLesen(k, kennung)).toBeUndefined();
  });

  it('a further user needs a logged-in user (his passphrase); both open the same data', async () => {
    const k = neuerKasten();
    await k.tresor.einrichten('anna', 'passphrase-eins', R);
    await bestandSpeichern(k, beispielstand());
    await expect(
      k.tresor.benutzerHinzufuegen(
        'bea',
        'passphrase-zwei',
        { kennung: 'anna', passphrase: 'falsch falsch' },
        R,
      ),
    ).rejects.toBeInstanceOf(TresorFehler);
    await k.tresor.benutzerHinzufuegen(
      'bea',
      'passphrase-zwei',
      { kennung: 'anna', passphrase: 'passphrase-eins' },
      R,
    );
    await k.tresor.schliessen();
    // nobody is logged in: no further user
    await expect(
      k.tresor.benutzerHinzufuegen(
        'cem',
        'passphrase-drei',
        { kennung: 'anna', passphrase: 'passphrase-eins' },
        R,
      ),
    ).rejects.toThrow();
    expect(await k.tresor.anmelden('cem', 'passphrase-drei')).toBe('kein-eintrag');
    expect(await k.tresor.anmelden('bea', 'passphrase-zwei')).toBe('ok');
    expect((await bestandLaden(k)).art).toBe('da');
  });

  it('a forged entry without the data key opens nothing of the stock', async () => {
    const k = neuerKasten();
    await k.tresor.einrichten('anna', 'passphrase-eins', R);
    await bestandSpeichern(k, beispielstand());
    await k.tresor.schliessen();
    // an attacker writes an entry of their own with a data key they made up into the ring
    const env = k.tresor.env;
    const ring = parseUsersBundle(TRESOR_PRAEFIX, await env.readBundle(), R);
    if (!ring) throw new Error('Ring nicht lesbar');
    const falsch = await createUserEntry(
      TRESOR_PRAEFIX,
      'angreifer',
      'x'.repeat(12),
      await createDataKey(),
      R,
      R,
    );
    await env.writeBundle(usersBundle(TRESOR_PRAEFIX, [...ring.entries, falsch]));
    const fremd = kastenAn(testTresorAn(env));
    await fremd.tresor.benutzer(); // starts it
    expect(await fremd.tresor.anmelden('angreifer', 'x'.repeat(12))).toBe('ok');
    expect((await bestandLaden(fremd)).art).toBe('unlesbar');
  });

  it('a changed passphrase replaces the entry; the old one no longer opens', async () => {
    const k = neuerKasten();
    await k.tresor.einrichten('anna', 'passphrase-eins', R);
    expect(await k.tresor.passphraseAendern('anna', 'falsch falsch', 'neue passphrase', R)).toBe(
      false,
    );
    expect(await k.tresor.passphraseAendern('anna', 'passphrase-eins', 'neue passphrase', R)).toBe(
      true,
    );
    await k.tresor.schliessen();
    expect(await k.tresor.anmelden('anna', 'passphrase-eins')).toBe('falsch');
    expect(await k.tresor.anmelden('anna', 'neue passphrase')).toBe('ok');
  });

  it('refuses a second entry for the same identifier, a too short passphrase (characters, not UTF-16 units)', async () => {
    const k = neuerKasten();
    await expect(k.tresor.einrichten('anna', 'kurz', R)).rejects.toBeInstanceOf(TresorFehler);
    await expect(k.tresor.einrichten('anna', '😀😀😀😀😀', R)).rejects.toBeInstanceOf(TresorFehler);
    await k.tresor.einrichten('anna', 'passphrase-eins', R);
    await expect(
      k.tresor.benutzerHinzufuegen(
        'anna',
        'andere passphrase',
        { kennung: 'anna', passphrase: 'passphrase-eins' },
        R,
      ),
    ).rejects.toBeInstanceOf(TresorFehler);
    // a ring exists: no second set-up
    await expect(k.tresor.einrichten('bea', 'passphrase-zwei', R)).rejects.toBeInstanceOf(
      TresorFehler,
    );
  });

  it('a failed login leaves the vault closed', async () => {
    const k = neuerKasten();
    await k.tresor.einrichten('anna', 'passphrase-eins', R);
    await k.tresor.schliessen();
    expect(await k.tresor.anmelden('anna', 'falsche passphrase')).toBe('falsch');
    await expect(bestandSpeichern(k, beispielstand())).rejects.toBeInstanceOf(GesperrtFehler);
  });

  it('vernichten empties the vault and the ring (a new set-up follows)', async () => {
    const k = neuerKasten();
    await k.tresor.einrichten('anna', 'passphrase-eins', R);
    await bestandSpeichern(k, beispielstand());
    await dateiSpeichern(k, new Uint8Array([9]));
    await k.tresor.vernichten();
    expect([...k.tresor.env.blobs.keys()]).toEqual([]);
    expect(await k.tresor.zustand()).toBe('setup');
    await k.tresor.einrichten('bea', 'passphrase-zwei', R);
    expect(await bestandLaden(k)).toEqual({ art: 'leer' });
  });
});

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('closing the vault (no restart, no reload)', () => {
  it("uses the vault's own close() and never starts it again to close", async () => {
    const vault = createVault(
      { prefix: TRESOR_PRAEFIX, slots: [], mode: 'users', minRounds: R },
      memoryEnvironment(),
    );
    const aufrufe: string[] = [];
    const close = vault.close.bind(vault);
    const start = vault.startVault.bind(vault);
    vault.close = () => (aufrufe.push('close'), close());
    vault.startVault = () => (aufrufe.push('start'), start());
    const t = new Tresor(vault);
    await t.einrichten('anna', 'passphrase-eins', R);
    aufrufe.length = 0;
    await t.schliessen();
    expect(aufrufe).toEqual(['close']);
    expect(t.offen()).toBe(false);
  });

  it('runs the session-end callbacks at once and locks at once; a login afterwards works', async () => {
    const k = neuerKasten();
    await k.tresor.einrichten('anna', 'passphrase-eins', R);
    await k.tresor.schreiben('a', 'eins');
    let gerufen = 0;
    beiSitzungsende(() => gerufen++);
    const vorher = gerufen;
    const p = k.tresor.schliessen(); // not awaited: the callers of logout / idle are synchronous
    expect(gerufen).toBe(vorher + 1); // callbacks first, synchronously
    await expect(k.tresor.lesen('a')).rejects.toBeInstanceOf(GesperrtFehler); // locked before it is done
    await p;
    expect(await k.tresor.zustand()).toBe('gesperrt');
    expect(await k.tresor.anmelden('anna', 'passphrase-eins')).toBe('ok');
    expect(await k.tresor.lesenText('a')).toBe('eins');
    // twice in a row and a login right behind the logout (no await in between) also work
    void k.tresor.schliessen();
    void k.tresor.schliessen();
    expect(await k.tresor.anmelden('anna', 'passphrase-eins')).toBe('ok');
    expect(await k.tresor.lesenText('a')).toBe('eins');
  });

  it('can read the ring anew while closing (after another tab changed the keys)', async () => {
    const a = kastenAn(testTresor({ ohneBenutzer: true }));
    await a.tresor.einrichten('anna', 'passphrase-eins', R);
    const b = testTresorAn(a.tresor.env);
    expect(await b.benutzer()).toEqual(['anna']);
    await a.tresor.benutzerHinzufuegen(
      'cem',
      'passphrase-drei',
      { kennung: 'anna', passphrase: 'passphrase-eins' },
      R,
    );
    await b.schliessen({ ringNeuLesen: true });
    expect(await b.benutzer()).toEqual(['anna', 'cem']);
    expect(await b.zustand()).toBe('gesperrt');
  });
});

describe('sweep of orphaned blocks after the login', () => {
  const waise = (t: ReturnType<typeof testTresor>) => {
    const iv = new Uint8Array(12);
    t.env.blobs.set('~verwaist#0000000000000001#0', { iv, ct: new Uint8Array(20) });
    return '~verwaist#0000000000000001#0';
  };

  it('removes a block without a head once, after the first login and after setting up', async () => {
    const k = neuerKasten();
    const w0 = waise(k.tresor);
    await k.tresor.einrichten('anna', 'passphrase-eins', R);
    await k.tresor.aufgeraeumt();
    expect(k.tresor.env.blobs.has(w0)).toBe(false);
    await k.tresor.schliessen();
    const w1 = waise(k.tresor);
    expect(k.tresor.env.blobs.has(w1)).toBe(true); // closed: nothing swept yet
    expect(await k.tresor.anmelden('anna', 'passphrase-eins')).toBe('ok');
    await k.tresor.aufgeraeumt();
    expect(k.tresor.env.blobs.has(w1)).toBe(false);
  });

  it('never touches a stored document and never disturbs the login when the sweep fails', async () => {
    const vault = createVault(
      { prefix: TRESOR_PRAEFIX, slots: [], mode: 'users', minRounds: R },
      memoryEnvironment(),
    );
    const t = new Tresor(vault);
    await t.einrichten('anna', 'passphrase-eins', R);
    await t.schreiben('dok', new Uint8Array([1, 2, 3]));
    await t.aufgeraeumt();
    expect([...((await t.lesen('dok')) ?? [])]).toEqual([1, 2, 3]);
    await t.schliessen();
    vault.sweepBlobs = () => Promise.reject(new Error('Speicher weg'));
    expect(await t.anmelden('anna', 'passphrase-eins')).toBe('ok');
    await expect(t.aufgeraeumt()).resolves.toBeUndefined();
    expect(t.offen()).toBe(true);
  });
});

describe('another tab changes the device', () => {
  const zweiTabs = async () => {
    const a = testTresor(); // set up and logged in on first use
    await a.zustand();
    const b = testTresorAn(a.env);
    await b.zustand();
    return { a, b };
  };

  it('a wipe in one tab is announced to the other and not back to the sender', async () => {
    const { a, b } = await zweiTabs();
    const vonA: string[] = [];
    const vonB: string[] = [];
    a.beiFremderAenderung((art) => vonA.push(art));
    b.beiFremderAenderung((art) => vonB.push(art));
    await a.vernichten();
    await tick();
    expect(vonB).toEqual(['startAnew']);
    expect(vonA).toEqual([]);
  });

  it('a change of the keys (new user, new passphrase) is announced as „keys“', async () => {
    const { a, b } = await zweiTabs();
    const vonA: string[] = [];
    const vonB: string[] = [];
    a.beiFremderAenderung((art) => vonA.push(art));
    b.beiFremderAenderung((art) => vonB.push(art));
    expect(await a.passphraseAendern('test', 'testpassphrase', 'neue-passphrase-1', R)).toBe(true);
    await tick();
    expect(vonB).toEqual(['keys']);
    expect(vonA).toEqual([]);
  });

  it('the unsubscribe function ends the listening', async () => {
    const { a, b } = await zweiTabs();
    const vonB: string[] = [];
    const ab = b.beiFremderAenderung((art) => vonB.push(art));
    ab();
    await a.vernichten();
    await tick();
    expect(vonB).toEqual([]);
  });
});
