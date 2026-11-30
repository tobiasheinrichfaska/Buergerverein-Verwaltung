// The vault of this device: everything the app keeps encrypted (the stock in blocks, the document files, the
// outbox, the club key) lives as blobs of ONE `local-vault` instance in users mode. The vault holds the
// data key (random, wrapped per user by the user's passphrase, PBKDF2-SHA-256) and never hands it out: the
// app has no key of its own to carry around. A login opens the vault, a logout or the end of the session
// closes it; without an open vault nothing encrypted can be read or written.
//
// The vault prefix `bvv` is part of the encrypted data (it is authenticated data of every piece): NEVER
// change it in a released app. It must not be the word start of another prefix of this site (`bv-ablage`
// is another database and starts with `bv-`, not `bvv-`).
import {
  browserEnvironment,
  createVault,
  type ExternalChange,
  type StartResult,
  type Vault,
  resolveTexts,
  type VaultEnvironment,
  type VaultTexts,
} from 'local-vault';
import { tresorSchreibenPruefen } from './schreibsperre';

export const TRESOR_PRAEFIX = 'bvv';
/** PBKDF2 rounds of a user's wrapping of the data key. */
export const TRESOR_RUNDEN = 600_000;

export class GesperrtFehler extends Error {
  constructor() {
    super('Gesperrt: erst anmelden – die Daten sind mit der Passphrase verschlüsselt.');
  }
}

/** A stored piece cannot be opened (another key, changed, a block missing). */
export class UnlesbarFehler extends Error {}

/** The vault refused something (a reason in German, for the screen). */
export class TresorFehler extends Error {}

export type TresorZustand = 'setup' | 'gesperrt' | 'offen';
export type TresorAnmeldung = 'ok' | 'kein-eintrag' | 'falsch';
/** What another window did to the device: it gave up the device's data, or it changed the keys (users). */
export type FremdeAenderung = ExternalChange['kind'];

/** German texts of the vault's messages that can reach a user (the vault's defaults are English). */
const TEXTE: Partial<VaultTexts> = {
  notStarted: 'Der Tresor ist noch nicht gestartet.',
  notOpen: 'Gesperrt: erst anmelden – die Daten sind mit der Passphrase verschlüsselt.',
  slotUnreadable:
    'Ein gespeichertes Stück ist nicht zu öffnen (anderer Schlüssel oder beschädigt).',
  notSavedUnreadable: 'Nicht gespeichert: das vorhandene Stück ist nicht zu öffnen.',
  notSaved: (grund: string) => `Nicht gespeichert: ${grund}`,
  dataUnreadable: 'Die gespeicherten Daten sind nicht zu öffnen.',
  keyDamaged: 'Der Schlüsselbund dieses Geräts ist beschädigt.',
  keyMismatch: 'Der Schlüssel passt nicht zu den gespeicherten Daten.',
  storageUnreachable: (grund: string) => `Der Speicher des Geräts ist nicht erreichbar: ${grund}`,
  wrongCurrentPassword: 'Die Passphrase stimmt nicht.',
  passwordTooShort: (min: number) => `Die Passphrase braucht mindestens ${min} Zeichen.`,
  passwordsDiffer: 'Die Passphrasen sind nicht gleich.',
  indexedDbUnavailable: 'IndexedDB ist in diesem Browser nicht verfügbar.',
  vaultUnreachable: 'Der Tresor dieses Geräts ist nicht erreichbar.',
  vaultNotStored: 'Der Tresor konnte nicht gespeichert werden.',
  vaultBlocked: 'IndexedDB blockiert – andere Fenster der App schließen.',
  invalidRounds: (min: number, max: number) =>
    `Die Rundenzahl muss zwischen ${min} und ${max} liegen.`,
  ringChanged:
    'Der Schlüsselbund wurde inzwischen anderswo geändert – bitte noch einmal versuchen.',
  alreadySetUp: 'Auf diesem Gerät gibt es schon einen Schlüsselbund.',
  invalidUser: 'Die Kennung ist ungültig.',
  userExists: 'Für diese Kennung gibt es schon einen Schlüssel.',
  unknownUser: 'Für diese Kennung gibt es keinen Schlüssel.',
  cannotRemoveSelf: 'Der angemeldete Benutzer kann sich nicht selbst entfernen.',
  lastUser: 'Der letzte Benutzer kann nicht entfernt werden.',
  entryUnreadable: 'Der Schlüsseleintrag ist nicht lesbar.',
};

// ---- end of a session: things that hold derived material end (the worker) -------------------------------
const beiEnde = new Set<() => void>();
/** Called whenever the session ends (logout, lock, wipe): things that hold derived material end. */
export function beiSitzungsende(f: () => void): void {
  beiEnde.add(f);
}
function sitzungsendeMelden(): void {
  for (const f of beiEnde) f();
}

export interface TresorOptionen {
  /** Runs once before the first use (production: the vault's own start; tests: also sets a user up). */
  readonly vorher?: (vault: Vault) => Promise<unknown>;
}

/**
 * The narrow interface the app uses: blobs by name, the logins, close and wipe. One instance per device
 * store (`Kasten.tresor`); tests bring their own over a memory environment.
 */
export class Tresor {
  private start: Promise<unknown> | undefined;
  /** The last sweep of orphaned blocks (best effort, never rejects). */
  private aufraeumen: Promise<void> = Promise.resolve();
  private readonly vault: Vault;
  private readonly vorher: (vault: Vault) => Promise<unknown>;

  constructor(vault: Vault, opt: TresorOptionen = {}) {
    this.vault = vault;
    this.vorher = opt.vorher ?? ((v) => v.startVault());
  }

  private bereit(): Promise<unknown> {
    this.start ??= this.vorher(this.vault).catch((e: unknown) => {
      this.start = undefined; // a failed start is tried again
      throw e;
    });
    return this.start;
  }

  /** Reads the stored ring (once); what the login screen has to do next. */
  async zustand(): Promise<TresorZustand> {
    const r = (await this.bereit()) as StartResult | undefined;
    if (r?.kind === 'error') throw new TresorFehler(r.error);
    if (this.vault.isVaultOpen()) return 'offen';
    return this.vault.users().length === 0 ? 'setup' : 'gesperrt';
  }

  /** Is a user logged in (the vault open)? */
  offen(): boolean {
    return this.vault.isVaultOpen();
  }

  /** The logged-in user as the vault knows him. */
  angemeldet(): string | undefined {
    return this.vault.currentUser();
  }

  /** The users of the ring (known also while locked, after `zustand`). */
  async benutzer(): Promise<readonly string[]> {
    await this.bereit();
    return this.vault.users();
  }

  /** Is there a ring (somebody set up)? */
  async hatRing(): Promise<boolean> {
    await this.bereit();
    return this.vault.users().length > 0;
  }

  private static ergebnis(r: StartResult | false): TresorAnmeldung {
    if (r === false) return 'falsch';
    if (r.kind === 'error') throw new TresorFehler(r.error);
    return 'ok';
  }

  /** The first user: makes the data key, wraps it for him, opens. */
  async einrichten(kennung: string, passphrase: string, runden = TRESOR_RUNDEN): Promise<void> {
    await this.bereit();
    const r = await this.vault.setupFirstUser(kennung, passphrase, runden);
    if (r.kind === 'error') throw new TresorFehler(r.error);
    this.aufraeumenAnstossen();
  }

  /** Login: opens the vault with the user's passphrase. */
  async anmelden(kennung: string, passphrase: string): Promise<TresorAnmeldung> {
    await this.bereit();
    const k = kennung.normalize('NFC');
    if (!this.vault.users().some((u) => u.normalize('NFC') === k)) return 'kein-eintrag';
    const ergebnis = Tresor.ergebnis(await this.vault.loginUser(kennung, passphrase));
    if (ergebnis === 'ok') this.aufraeumenAnstossen();
    return ergebnis;
  }

  /**
   * Once the vault is open: removes the blocks an interrupted write left behind. Best effort, in the
   * background (it waits for writes in other windows): a failure never disturbs the login.
   */
  private aufraeumenAnstossen(): void {
    this.aufraeumen = this.vault.sweepBlobs().then(
      () => undefined,
      () => undefined,
    );
  }

  /** Resolves when the last sweep after a login is over (tests; never rejects). */
  aufgeraeumt(): Promise<void> {
    return this.aufraeumen;
  }

  /** A logged-in user creates a further user; `durch` is his own passphrase (asked again, never kept). */
  async benutzerHinzufuegen(
    kennung: string,
    passphrase: string,
    durch: { readonly kennung: string; readonly passphrase: string },
    runden = TRESOR_RUNDEN,
  ): Promise<void> {
    await this.bereit();
    const grund = await this.vault.addUser(
      kennung,
      passphrase,
      { user: durch.kennung, passphrase: durch.passphrase },
      runden,
    );
    if (grund !== undefined) throw new TresorFehler(grund);
  }

  /** A user's own new passphrase; `false` when the old one is wrong. */
  async passphraseAendern(
    kennung: string,
    alt: string,
    neu: string,
    runden = TRESOR_RUNDEN,
  ): Promise<boolean> {
    await this.bereit();
    const grund = await this.vault.changeUserPassphrase(kennung, alt, neu, runden);
    if (grund === undefined) return true;
    if (grund === this.vault.texts.wrongCurrentPassword) return false;
    throw new TresorFehler(grund);
  }

  /** The user's entry as text, for the hand-over; the vault keeps its own format. */
  benutzerEintrag(kennung: string): string | undefined {
    return this.vault.userEntry(kennung);
  }

  /**
   * Logout, lock, end of the session: the things holding derived material end at once (synchronously, so a
   * caller that does not wait still has them ended), the vault locks at once (every read and write throws from
   * here on), what is on its way is stored first, then the data key leaves memory. Wait for the result before
   * relying on it being done; `anmelden` and every blob call wait for it themselves. It does not reload the
   * page. `ringNeuLesen`: afterwards the stored ring is read anew (another window changed the users).
   */
  schliessen(opt: { readonly ringNeuLesen?: boolean } = {}): Promise<void> {
    sitzungsendeMelden();
    const zu = this.vault.close();
    const danach: Promise<unknown> = zu.then(() =>
      opt.ringNeuLesen === true ? this.vault.startVault() : undefined,
    );
    // a failed close or re-read must not wedge the next login: it is tried again at the next use
    this.start = danach.catch(() => {
      this.start = undefined;
      return undefined;
    });
    return zu.then(
      () => undefined,
      () => undefined,
    );
  }

  /**
   * Called when another window of the app (same device, same vault) gave up the device's data or changed the
   * keys. The vault does not close itself and nothing of its own is announced back: the app decides what to
   * do (see `io/fremdaenderung.ts`). Returns the function that ends the listening.
   */
  beiFremderAenderung(bei: (art: FremdeAenderung) => void): () => void {
    return this.vault.onExternalChange((c) => bei(c.kind));
  }

  /**
   * Deletes everything encrypted on this device and the ring (deadline, block by the club): stock, documents,
   * outbox, club key, all users' entries. Nothing outside the vault is touched.
   */
  async vernichten(): Promise<void> {
    sitzungsendeMelden();
    await this.vault.startAnew();
    this.start = Promise.resolve(undefined);
  }

  // ---- blobs, only with the vault open ----------------------------------------------------------------

  private pruefenOffen(): void {
    if (!this.vault.isVaultOpen()) throw new GesperrtFehler();
  }

  /** Stores the bytes (or a text as UTF-8) under `name`; rejects while this tab only reads. */
  async schreiben(name: string, inhalt: Uint8Array | string): Promise<void> {
    await this.bereit();
    tresorSchreibenPruefen();
    this.pruefenOffen();
    await this.vault.putBytes(
      name,
      typeof inhalt === 'string' ? new TextEncoder().encode(inhalt) : inhalt,
    );
  }

  /** The bytes; `undefined` when there is none; throws `UnlesbarFehler` for one that cannot be opened. */
  async lesen(name: string): Promise<Uint8Array | undefined> {
    await this.bereit();
    this.pruefenOffen();
    try {
      return await this.vault.getBytes(name);
    } catch (e) {
      if (e instanceof Error && e.message === this.vault.texts.slotUnreadable)
        throw new UnlesbarFehler(e.message);
      throw e;
    }
  }

  /** The text under `name`; `undefined` when there is none; `UnlesbarFehler` when it cannot be opened or read. */
  async lesenText(name: string): Promise<string | undefined> {
    const b = await this.lesen(name);
    if (b === undefined) return undefined;
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(b);
    } catch {
      throw new UnlesbarFehler('Das gespeicherte Stück ist kein gültiger Text.');
    }
  }

  async entfernen(name: string): Promise<void> {
    await this.bereit();
    tresorSchreibenPruefen();
    this.pruefenOffen();
    await this.vault.removeBytes(name);
  }

  /** Names beginning with `vorsilbe`, sorted. */
  async auflisten(vorsilbe = ''): Promise<string[]> {
    await this.bereit();
    this.pruefenOffen();
    return this.vault.listBytes(vorsilbe);
  }

  /** Names with their plain size in bytes. */
  async groessen(vorsilbe = ''): Promise<{ name: string; size: number }[]> {
    await this.bereit();
    this.pruefenOffen();
    return this.vault.listBytesInfo(vorsilbe);
  }

  /** Resolves when everything written so far is stored. */
  gespeichert(): Promise<void> {
    return this.vault.saved();
  }
}

/** A vault over the given environment; `minRounds` only lowered by tests. */
export function tresorErzeugen(
  env?: VaultEnvironment,
  opt: TresorOptionen & { readonly minRounds?: number } = {},
): Tresor {
  const vault = createVault(
    {
      prefix: TRESOR_PRAEFIX,
      slots: [],
      mode: 'users',
      ...(opt.minRounds !== undefined ? { minRounds: opt.minRounds } : {}),
      texts: TEXTE,
    },
    env,
  );
  return new Tresor(vault, opt.vorher === undefined ? {} : { vorher: opt.vorher });
}

let standard: Tresor | undefined;
/** The vault of the browser (IndexedDB `bvv-vault`), made on first use. */
export function standardTresor(): Tresor {
  standard ??= tresorErzeugen(browserEnvironment(TRESOR_PRAEFIX, resolveTexts(TEXTE)));
  return standard;
}
