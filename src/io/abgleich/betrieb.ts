// Running the sync machine in the app (#20b): builds the machine for a device that is enrolled at the club's
// server, switches the pages over to it once the club is founded or joined (`abgleichAktivSetzen`), and runs
// the rounds — at start, every minute while the page is visible, when the page comes back to the front or the
// network returns, and a few seconds after an action of this device. One round at a time; a change made while
// a round runs gets a round of its own afterwards.
//
// Phases: `kein-server` (device not enrolled at the server: the pages work on the stock directly, as before),
// `kein-verein` (enrolled, but the club is not founded here and this device is not coupled yet), `aktiv`,
// `gesperrt` (the club blocked this device: the data are wiped, the page is reloaded to show the lock).
import { schreibsperreAktiv, type Kasten } from '../ablage';
import { ausgangAnzeigen } from '../ausgang';
import { letzterKontakt } from '../geraet';
import { Gesperrt, ServerClient, ServerFehler, type Holer } from '../server/client';
import { serverAdresse, serverAnmeldung } from '../server/zugang';
import { serverSitzungDaten } from '../serverSitzung';
import { SPERRE_AKTIV } from '../geraet';
import { arbeitBeobachten, arbeitJetzt } from '../arbeiter/fortschritt';
import { abgleichAktivSetzen } from './aktion';
import { Maschine, StandFehlt, type AbgleichServer } from './maschine';
import type { SperrZugang } from './sperrzugang';
import {
  abgleichFehlerText,
  statusZeile,
  type BetriebStatus,
  type Stufe,
} from '../../logic/abgleich/betrieb';
import { kennungNormal } from '../../logic/benutzer/regeln';
import { geraetBenutzer, geraetStatus } from '../../logic/rechte/vertrauen';
import { ankerAus } from '../../logic/abgleich/anker';
import { ankerMerken } from './anker';
import { quelleSetzen, serverQuelle, type Dokumentquelle } from '../dokumentquelle';

/**
 * The answer a freshly coupled device hands to the inviting one (public values only): kept until the club's
 * stock knows this device, so the page can show it after the page has changed (it is part of the club now).
 */
export const PLATZ_ANTWORT = 'abgleich:antwort';
export interface BeitrittsAntwort {
  readonly antwort: string;
  readonly pruefcode: string;
  /** Where the stock comes from: a confirmed full state, or the whole protocol replayed. */
  readonly start?: 'vollstand' | 'protokoll';
}

export type Phase = 'kein-server' | 'kein-verein' | 'aktiv' | 'gesperrt';

/** What the pages need from the server besides the round itself (a `ServerClient` has all of it). */
export type BetriebServer = AbgleichServer &
  Pick<ServerClient, 'einladungErstellen' | 'geraetSperren'> &
  Partial<
    Pick<
      ServerClient,
      | 'geraeteKontakte'
      | 'vorschlaegeHolen'
      | 'vorschlagLoeschen'
      | 'benutzerAnmelden'
      | 'benutzerAbmelden'
    >
  > &
  /** The write lock (F′); a stand-in may lack it, then there is no lock regime. */
  Partial<
    Pick<
      ServerClient,
      | 'sperreStatus'
      | 'sperreAnfordern'
      | 'sperreSignal'
      | 'sperreFreigeben'
      | 'sperreAufheben'
      | 'angemeldet'
    >
  >;

export interface BetriebZustand extends BetriebStatus {
  readonly phase: Phase;
  /** This device's id in the club (the one at the server), once enrolled. */
  readonly geraet?: string;
  /** The user this device belongs to (from the stock), once the stock knows the device. */
  readonly besitzer?: string;
  /** The club's stock knows this device (it is entered); a freshly coupled device waits for it. */
  readonly aufgenommen: boolean;
  /** The ready-made status line. */
  readonly zeile: { readonly kurz: string; readonly lang: string; readonly stufe: Stufe };
}

export interface BetriebOptionen {
  readonly kasten: Kasten;
  /** The logged-in user's identifier (default: what `benutzerSetzen` was given last). */
  readonly benutzer?: () => string | undefined;
  /** Builds the server access for an address (default: the real client). */
  readonly server?: (adresse: string) => BetriebServer;
  readonly holer?: Holer;
  readonly jetzt?: () => number;
  /** Milliseconds between rounds while visible (default 60 s). */
  readonly takt?: number;
  /** Milliseconds after an own action before the round (default 3 s). */
  readonly verzoegerung?: number;
  readonly sichtbar?: () => boolean;
  /** Where `online`, `offline` and `visibilitychange` are heard (default: the window). */
  readonly fenster?: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;
  readonly dokument?: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;
  /** The club blocked this device and the data are gone (default: reload the page, which shows the lock). */
  readonly beiGesperrt?: () => void;
  /** Is the 10-day lock judged? A block by the server always wipes. Default: the build's switch. */
  readonly sperreAktiv?: boolean;
  /** Where the documents' source goes (default: the one the pages use). */
  readonly quelleSetzen?: (q: Dokumentquelle) => void;
}

/** A part of the state to change; a field set to `undefined` is removed. */
type ZustandsTeil = {
  [K in keyof Omit<BetriebZustand, 'zeile'>]?: Omit<BetriebZustand, 'zeile'>[K] | undefined;
};

const meldungVon = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class Betrieb {
  private readonly o: BetriebOptionen;
  /** The device store (the pages need it for enrolling and coupling). */
  readonly kasten: Kasten;
  private readonly jetzt: () => number;
  private readonly hoerer = new Set<() => void>();
  private maschineHier: Maschine | undefined;
  private serverHier: BetriebServer | undefined;
  private timer: ReturnType<typeof setInterval> | undefined;
  private verzoegerung: ReturnType<typeof setTimeout> | undefined;
  private abLokal: (() => void) | undefined;
  private abHoerer: (() => void)[] = [];
  private laeuft: Promise<void> | undefined;
  private nochmal = false;
  private erzwungen = false;
  private aktiv = false;
  private angemeldet: string | undefined;
  private z: BetriebZustand;
  private arbeitAb: (() => void) | undefined;
  private arbeitZeit = 0;
  /** The write lock the machine sends under (set by the lock service; none = no regime). */
  private sperreHier: SperrZugang | undefined;
  /** The last login at the server failed on the network: the next round tries once more (SRV-4). */
  private anmeldungNachholen = false;

  constructor(o: BetriebOptionen) {
    this.o = o;
    this.kasten = o.kasten;
    this.jetzt = o.jetzt ?? Date.now;
    this.z = this.bauen({
      phase: 'kein-server',
      eingang: 0,
      ausstehend: 0,
      laeuft: false,
      offline: false,
      blockWartet: false,
      beachten: 0,
      aufgenommen: false,
    });
    // progress of the heavy steps (worker or direct) goes into the status line; at most ~10 changes a second
    this.arbeitAb = arbeitBeobachten(() => {
      const a = arbeitJetzt();
      const jetzt = Date.now();
      if (a !== undefined && jetzt - this.arbeitZeit < 100 && this.z.arbeit !== undefined) return;
      this.arbeitZeit = jetzt;
      this.setzen({ arbeit: a });
    });
  }

  /** The answer to hand to the inviting device while this device is not entered into the club yet. */
  async beitrittsAntwort(): Promise<BeitrittsAntwort | undefined> {
    const v = await this.o.kasten.get(PLATZ_ANTWORT);
    if (typeof v !== 'object' || v === null) return undefined;
    const { antwort, pruefcode, start } = v as Partial<BeitrittsAntwort>;
    return typeof antwort === 'string' && typeof pruefcode === 'string'
      ? { antwort, pruefcode, ...(start === 'vollstand' || start === 'protokoll' ? { start } : {}) }
      : undefined;
  }

  /** The write lock service registers itself here: packages then go with its mark (`undefined` = no regime). */
  sperreSetzen(z: SperrZugang | undefined): void {
    this.sperreHier = z;
  }

  /** The login tells who is logged in (the author of new transactions). */
  benutzerSetzen(kennung: string | undefined): void {
    this.angemeldet = kennung;
    this.anmeldungNachholen = false;
    if (kennung === undefined) {
      // logout: the session at the server ends too (it would run out after a day anyway)
      void this.serverHier?.benutzerAbmelden?.().catch(() => undefined);
    } else if (this.serverHier) void this.serverAnmelden();
  }

  /**
   * Logs the logged-in user in at the server (F') with the secret kept since the local login: the club's rights
   * (reading, the write lock) work through this login. `kein-login` = nobody logged in here, `kein-server` = no
   * server access (or a stand-in without logins), `fehler` = the server did not take it (wrong user, not reachable,
   * a user it does not know): then everything goes on as without the rights regime.
   */
  async serverAnmelden(): Promise<'ok' | 'kein-login' | 'kein-server' | 'fehler'> {
    const s = this.serverHier;
    if (!s?.benutzerAnmelden) return 'kein-server';
    const d = await serverSitzungDaten();
    if (!d) return 'kein-login';
    try {
      await s.benutzerAnmelden(d.name, d.geheimnis);
      this.anmeldungNachholen = false;
      return 'ok';
    } catch (e) {
      // only an unreachable server is tried again (next round); a refused login is never repeated
      this.anmeldungNachholen = e instanceof ServerFehler && e.art === 'netz';
      return 'fehler';
    }
  }

  // ------------------------------------------------------------------ the state for the pages

  zustand(): BetriebZustand {
    return this.z;
  }

  abonnieren(f: () => void): () => void {
    this.hoerer.add(f);
    return () => void this.hoerer.delete(f);
  }

  /** The machine, `undefined` while the device is not enrolled at the server. */
  maschine(): Maschine | undefined {
    return this.maschineHier;
  }

  /** The server access (for invitations and blocking), `undefined` while not enrolled. */
  server(): BetriebServer | undefined {
    return this.serverHier;
  }

  private bauen(t: Omit<BetriebZustand, 'zeile'>): BetriebZustand {
    return { ...t, zeile: statusZeile(t, this.jetzt()) };
  }

  private setzen(teil: ZustandsTeil): void {
    const { zeile: _z, ...alt } = this.z;
    void _z;
    // an optional field set to `undefined` means „remove“
    const neu = Object.fromEntries(
      Object.entries({ ...alt, ...teil }).filter(([, v]) => v !== undefined),
    );
    this.z = this.bauen(neu as Omit<BetriebZustand, 'zeile'>);
    for (const f of [...this.hoerer]) f();
  }

  /** Recomputes the line (the words change with the clock: „vor 2 Min.“). */
  auffrischen(): void {
    const { zeile: _z, ...alt } = this.z;
    void _z;
    this.z = this.bauen(alt);
    for (const f of [...this.hoerer]) f();
  }

  // ------------------------------------------------------------------ setting up

  /**
   * Looks at what this device is: not enrolled (nothing to do), enrolled without a club (the pages offer
   * founding and coupling), or part of the club (the machine is switched on and the rounds run). Call it at
   * start and after enrolling, founding or coupling.
   */
  async neuPruefen(): Promise<Phase> {
    if (this.z.phase === 'gesperrt') return 'gesperrt';
    const an = await serverAnmeldung(this.o.kasten);
    if (!an) {
      this.stoppen();
      abgleichAktivSetzen(undefined);
      this.maschineHier = undefined;
      this.serverHier = undefined;
      this.setzen({ phase: 'kein-server', geraet: undefined, aufgenommen: false });
      return 'kein-server';
    }
    if (!this.maschineHier) {
      const adresse = await serverAdresse(this.o.kasten);
      this.serverHier =
        this.o.server?.(adresse) ??
        new ServerClient({
          adresse,
          kasten: this.o.kasten,
          ...(this.o.holer ? { holer: this.o.holer } : {}),
        });
      // documents are fetched with this client: it is the one logged in at the server (SRV-13)
      (this.o.quelleSetzen ?? quelleSetzen)(serverQuelle(this.serverHier));
      this.maschineHier = new Maschine({
        kasten: this.o.kasten,
        server: this.serverHier,
        benutzer: this.o.benutzer ?? (() => this.angemeldet),
        sperreAktiv: this.o.sperreAktiv ?? SPERRE_AKTIV,
        sperre: () => this.sperreHier,
        ...(this.o.jetzt ? { jetzt: () => new Date(this.o.jetzt?.() ?? Date.now()) } : {}),
      });
      // the club's rights (F') work through a login at the server: before the first round, which may need it
      await this.serverAnmelden();
    }
    const m = this.maschineHier;
    if (!(await m.eingerichtet())) {
      this.stoppen();
      abgleichAktivSetzen(undefined);
      this.setzen({ phase: 'kein-verein', geraet: an.geraetId, aufgenommen: false });
      return 'kein-verein';
    }
    this.setzen({ phase: 'aktiv', geraet: an.geraetId });
    await this.stand();
    abgleichAktivSetzen(m);
    this.starten();
    return 'aktiv';
  }

  /** Reads the numbers and notes for the status line and shows them. */
  private async stand(): Promise<void> {
    const n = await this.leseStand();
    if (n) this.setzen(n);
  }

  /** The numbers and notes for the status line; `undefined` while there is no machine. */
  private async leseStand(): Promise<ZustandsTeil | undefined> {
    const m = this.maschineHier;
    if (!m) return undefined;
    try {
      const s = await m.status();
      const record = await m.anzeige();
      const b = record.abbildung.bestand;
      const geraet = this.z.geraet;
      const besitzer = geraet === undefined ? undefined : geraetBenutzer(b, geraet);
      const zeilen = await ausgangAnzeigen(this.o.kasten);
      const aufgenommen = geraet !== undefined && geraetStatus(b, geraet) !== 'unbekannt';
      // the devices' public keys outlive a deletion after the 10-day period: a refill checks with them
      await ankerMerken(this.o.kasten, ankerAus(b)).catch(() => undefined);
      // the inviting device entered this one: the answer is no longer needed
      if (aufgenommen) await this.o.kasten.del(PLATZ_ANTWORT).catch(() => undefined);
      return {
        eingang: s.eingang,
        ausstehend: s.ausstehend,
        ungesendet: s.ungesendet,
        beachten: zeilen.filter((x) => x.beachten).length,
        aufgenommen,
        besitzer,
      };
    } catch (e) {
      return { fehler: meldungVon(e) };
    }
  }

  // ------------------------------------------------------------------ the rounds

  starten(): void {
    if (this.aktiv || !this.maschineHier) return;
    this.aktiv = true;
    const sichtbar = this.o.sichtbar ?? (() => globalThis.document?.visibilityState !== 'hidden');
    this.timer = setInterval(() => {
      if (sichtbar()) void this.anstossen();
      else this.auffrischen();
    }, this.o.takt ?? 60_000);
    const fenster = this.o.fenster ?? (typeof window === 'undefined' ? undefined : window);
    const dokument = this.o.dokument ?? (typeof document === 'undefined' ? undefined : document);
    const an = (ziel: typeof fenster, name: string, f: () => void) => {
      ziel?.addEventListener(name, f);
      this.abHoerer.push(() => ziel?.removeEventListener(name, f));
    };
    an(fenster, 'online', () => void this.anstossen());
    an(fenster, 'offline', () => this.setzen({ offline: true }));
    an(dokument, 'visibilitychange', () => {
      if (sichtbar()) void this.anstossen();
    });
    this.abLokal = this.maschineHier.lokalBeobachten(() => this.verzoegert());
    void this.anstossen();
  }

  stoppen(): void {
    this.aktiv = false;
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    if (this.verzoegerung !== undefined) clearTimeout(this.verzoegerung);
    this.verzoegerung = undefined;
    this.abLokal?.();
    this.abLokal = undefined;
    for (const f of this.abHoerer.splice(0)) f();
  }

  private verzoegert(): void {
    if (!this.aktiv) return;
    if (this.verzoegerung !== undefined) clearTimeout(this.verzoegerung);
    this.verzoegerung = setTimeout(() => {
      this.verzoegerung = undefined;
      void this.anstossen();
    }, this.o.verzoegerung ?? 3000);
    void this.stand();
  }

  /**
   * One round now (or, when one runs, another right after it). A tab that only reads (another tab of the app
   * writes) does not sync: the writing tab does, and this one shows what it stores.
   */
  anstossen(): Promise<void> {
    if (!this.aktiv || this.z.phase !== 'aktiv') return Promise.resolve();
    if (schreibsperreAktiv() && !this.erzwungen) return Promise.resolve();
    if (this.laeuft) {
      this.nochmal = true;
      return this.laeuft;
    }
    this.laeuft = this.runde().finally(() => {
      this.laeuft = undefined;
    });
    return this.laeuft;
  }

  private async runde(): Promise<void> {
    const m = this.maschineHier;
    if (!m) return;
    // at most one new login attempt per round, and only after the server was not reachable
    if (this.anmeldungNachholen) await this.serverAnmelden();
    do {
      this.nochmal = false;
      this.setzen({ laeuft: true });
      try {
        const r = await m.abgleichen();
        if (r.art === 'gesperrt') {
          this.stoppen();
          abgleichAktivSetzen(undefined);
          this.setzen({ phase: 'gesperrt', laeuft: false });
          (this.o.beiGesperrt ?? (() => globalThis.location?.reload()))();
          return;
        }
        // numbers first, then one change of state: no moment shows „abgeglichen“ beside old numbers
        this.setzen({
          ...(await this.leseStand()),
          laeuft: false,
          offline: false,
          fehler: undefined,
          blockWartet: r.geholt.blockWartet !== undefined,
          letzterErfolg: this.jetzt(),
        });
      } catch (e) {
        if (e instanceof Gesperrt) {
          this.stoppen();
          abgleichAktivSetzen(undefined);
          this.setzen({ phase: 'gesperrt', laeuft: false });
          (this.o.beiGesperrt ?? (() => globalThis.location?.reload()))();
          return;
        }
        const n = await this.leseStand();
        if (e instanceof ServerFehler && e.art === 'netz')
          this.setzen({ ...n, laeuft: false, offline: true, fehler: undefined });
        else
          this.setzen({
            ...n,
            laeuft: false,
            offline: false,
            fehler:
              e instanceof StandFehlt
                ? e.message
                : e instanceof ServerFehler
                  ? abgleichFehlerText(e.art, e.message)
                  : abgleichFehlerText(undefined, meldungVon(e)),
          });
      }
    } while (this.nochmal && this.aktiv);
  }

  /**
   * The step before a waiting tab may write (`abgleichVorSchreiben`): it holds the lock now, so one round
   * runs even though the write flag is not lifted yet. Offline is no reason to stay read-only; any other
   * failure is thrown (the tab then keeps reading and says why).
   */
  async vorSchreiben(): Promise<void> {
    if (!this.aktiv || this.z.phase !== 'aktiv') return;
    this.erzwungen = true;
    try {
      await this.anstossen();
    } finally {
      this.erzwungen = false;
    }
    if (this.z.fehler !== undefined) throw new Error(this.z.fehler);
  }

  /** The user logged out or the page ends: nothing runs any more, the pages work on the stock again. */
  beenden(): void {
    this.arbeitAb?.();
    this.arbeitAb = undefined;
    this.stoppen();
    if (this.z.phase === 'aktiv') abgleichAktivSetzen(undefined);
  }

  /** Last contact to the server as the lock noted it (device time, epoch ms), for the device page. */
  kontakt(): Promise<number | undefined> {
    return letzterKontakt(this.o.kasten);
  }

  /**
   * The last contact of every device as the server noted it (device id → epoch ms of the server's clock).
   * Only verwalter devices may ask; for all others, offline or without a server the map is empty.
   */
  async serverKontakte(): Promise<ReadonlyMap<string, number>> {
    try {
      const liste = await this.serverHier?.geraeteKontakte?.();
      return new Map((liste ?? []).map((g) => [g.geraetId, g.letzterKontakt * 1000]));
    } catch {
      return new Map();
    }
  }

  /** Is this the device's owner? `true` while the stock does not name one (yet). */
  istBesitzer(benutzer: string | undefined): boolean {
    const b = this.z.besitzer;
    return b === undefined || benutzer === undefined || b === kennungNormal(benutzer);
  }
}
