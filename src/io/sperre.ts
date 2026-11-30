// The write lock in the app (decision F′, owner decision 2026-11-21): ONE lock for the whole app; only its holder
// sends packages. This service takes it („Schreiben“), keeps it (a sign of life every 45 s, only while really
// worked on), gives it back („Fertig“ — after the last upload, with a full state when one is due), asks who
// holds it (every 30 s), takes and returns an offline lock and lifts somebody else's. Without the lock the
// device only reads: the service switches the read-only mode of `io/ablage` (`serverLesemodusSetzen`).
//
// Everything is behind one switch: without the club's server, or without a login at it (the club's rights are
// off or not used here), the regime is `inaktiv` and the app works exactly as before. A lost lock never
// destroys input: what was typed is stored as pending transactions in the outbox and stays there until the
// lock is held again.
import { ServerFehler } from './server/client';
import type { SperrZugang } from './abgleich/sperrzugang';
import { letzterVollstand } from './vollstand';
import { serverLesemodusSetzen, schreibsperreAktiv, type Kasten } from './ablage';
import type {
  FehlerArt,
  SperreAbfrage,
  SperreAufgehoben,
  SperreGenommen,
} from '../logic/server/protokoll';
import { offlineBis } from '../logic/sperre/offline';
import { oberflaeche, type Oberflaeche } from '../logic/sperre/oberflaeche';
import {
  sperreBewerten,
  schreibenErlaubt,
  type Gehalten,
  type SperreAntwort,
  type SperreZustand,
} from '../logic/sperre/zustand';
import {
  STATUS_TAKT_MS,
  serverJetztS,
  taktEntscheiden,
  vollstandBeiFreigabeFaellig,
} from '../logic/sperre/zeiten';

/** What the service needs from the server (a `ServerClient` has all of it). */
export interface SperreServer {
  sperreStatus(marke?: string): Promise<SperreAbfrage>;
  sperreAnfordern(a: {
    readonly art: 'online' | 'offline';
    readonly stand: number;
    readonly bis?: number;
  }): Promise<SperreGenommen>;
  sperreSignal(marke: string): Promise<void>;
  /** `false` when the server no longer held this lock (`war`). */
  sperreFreigeben(marke: string): Promise<boolean>;
  sperreAufheben(): Promise<SperreAufgehoben>;
  /** A login at the server is held. Without one the regime is off. */
  readonly angemeldet?: boolean;
}

export const PLATZ_GEHALTEN = 'sperre:gehalten';

export interface SperreOptionen {
  readonly kasten: Kasten;
  /** The server access, `undefined` while the device is not enrolled. */
  readonly server: () => SperreServer | undefined;
  /** The logged-in user of the app (default: what `benutzerSetzen` was given last). */
  readonly benutzer?: () => string | undefined;
  /** The highest package number this device holds. */
  readonly stand: () => Promise<number>;
  /** One sync round; `undefined` = it went through, else the text of what went wrong (no connection …). */
  readonly abgleichen: () => Promise<string | undefined>;
  /** Own changes the server does not have yet. */
  readonly ungespeichert: () => boolean;
  /** Lays a full state on the server (under the mark of the lock, or without one during another's offline lock). */
  readonly vollstand?: () => Promise<void>;
  readonly jetzt?: () => number;
  /** Switches the read-only mode (default: `serverLesemodusSetzen`). */
  readonly lesemodus?: (an: boolean) => void;
  /** Does this tab write (not a second tab that only reads)? Default: from `io/ablage`. */
  readonly schreibenderTab?: () => boolean;
  /** The page is in front (the status is asked only then; default: always). */
  readonly sichtbar?: () => boolean;
  /** Beat of the checks in milliseconds (default 15 s; tests use less). */
  readonly takt?: number;
  /** Time zone of the clock times in the notices (tests). */
  readonly zone?: string;
}

export interface Meldung {
  readonly art: 'ok' | 'hinweis' | 'fehler';
  readonly text: string;
}

export interface SperreAnsicht {
  readonly zustand: SperreZustand;
  readonly oberflaeche: Oberflaeche;
  /** What is being done right now (the buttons wait), else `undefined`. */
  readonly beschaeftigt?: string;
  readonly meldung?: Meldung;
  /** The online lock has been held 60 minutes: „weiterschreiben?“ */
  readonly rueckfrage: boolean;
  /** The server's seconds now (for the reminders). */
  readonly jetzt: number;
  readonly zone?: string;
}

const meldungVon = (e: unknown) => (e instanceof Error ? e.message : String(e));

const gehaltenLesen = (v: unknown): Gehalten | undefined => {
  if (typeof v !== 'object' || v === null) return undefined;
  const o = v as Record<string, unknown>;
  if (typeof o.marke !== 'string' || !/^[0-9a-f]{32}$/.test(o.marke)) return undefined;
  if (o.art !== 'online' && o.art !== 'offline') return undefined;
  if (typeof o.benutzer !== 'string' || typeof o.seit !== 'number') return undefined;
  const bis = typeof o.bis === 'number' ? o.bis : null;
  return { marke: o.marke, art: o.art, benutzer: o.benutzer, seit: o.seit, bis };
};

export class SperreDienst implements SperrZugang {
  private readonly o: SperreOptionen;
  private readonly hoerer = new Set<() => void>();
  private readonly jetzt: () => number;
  private timerStatus: ReturnType<typeof setInterval> | undefined;
  private timerTakt: ReturnType<typeof setInterval> | undefined;
  private aktivGate = false;
  private antwort: SperreAntwort | undefined;
  private fehler: 'netz' | 'sitzung' | undefined;
  private gehalten: Gehalten | undefined;
  /** The server said the held lock is gone (a sign of life was refused). */
  private verloren = false;
  private versatzMs = 0;
  private letztesSignal = 0;
  private letzterKontakt = 0;
  private letzteAktivitaet = 0;
  private rueckfrageSeit: number | undefined;
  /** Device time from which the 60 minutes count (taken, or answered „weiter“). */
  private seitMs = 0;
  private rueckgabe = false;
  private beschaeftigtText: string | undefined;
  private meldungHier: Meldung | undefined;
  private vollstandVersuch = 0;
  private vollstandVerboten = false;
  private snap: SperreAnsicht;
  private laeuftTakt = false;
  private laeuftStatus: Promise<void> | undefined;
  private angemeldet: string | undefined;

  constructor(o: SperreOptionen) {
    this.o = o;
    this.jetzt = o.jetzt ?? Date.now;
    this.snap = this.bauen();
  }

  /** The login tells who is logged in. */
  benutzerSetzen(kennung: string | undefined): void {
    this.angemeldet = kennung;
  }

  private benutzerName(): string | undefined {
    return this.o.benutzer ? this.o.benutzer() : this.angemeldet;
  }

  // ------------------------------------------------------------------ the state for the pages

  ansicht(): SperreAnsicht {
    return this.snap;
  }

  abonnieren(f: () => void): () => void {
    this.hoerer.add(f);
    return () => void this.hoerer.delete(f);
  }

  private zustandJetzt(): SperreZustand {
    const verloren =
      this.verloren && this.gehalten !== undefined && this.antwort?.meine?.aufgehoben !== true;
    const antwort: SperreAntwort | undefined = verloren
      ? {
          sperre: this.antwort?.sperre ?? { frei: true },
          kopf: this.antwort?.kopf ?? 0,
          serverzeit: this.antwort?.serverzeit ?? 0,
          meine: { gueltig: false, aufgehoben: false },
        }
      : this.antwort;
    return sperreBewerten({
      aktiv: this.aktivGate,
      ...(antwort ? { antwort } : {}),
      ...(this.gehalten ? { gehalten: this.gehalten } : {}),
      ...(this.fehler ? { fehler: this.fehler } : {}),
      ...(this.gehalten?.art === 'online' && this.letzterKontakt > 0
        ? { ohneKontaktS: Math.floor((this.jetzt() - this.letzterKontakt) / 1000) }
        : {}),
    });
  }

  private bauen(): SperreAnsicht {
    const zustand = this.zustandJetzt();
    const jetztS = serverJetztS(this.versatzMs, this.jetzt());
    return {
      zustand,
      oberflaeche: oberflaeche(zustand, jetztS, this.o.zone),
      ...(this.beschaeftigtText ? { beschaeftigt: this.beschaeftigtText } : {}),
      ...(this.meldungHier ? { meldung: this.meldungHier } : {}),
      rueckfrage: this.rueckfrageSeit !== undefined,
      jetzt: jetztS,
      ...(this.o.zone ? { zone: this.o.zone } : {}),
    };
  }

  /** Recomputes the view, switches the read-only mode and tells the listeners. */
  private aendern(): void {
    this.snap = this.bauen();
    (this.o.lesemodus ?? serverLesemodusSetzen)(this.snap.oberflaeche.nurLesen);
    for (const f of [...this.hoerer]) f();
  }

  private meldung(art: Meldung['art'], text: string): void {
    this.meldungHier = { art, text };
  }

  private beschaeftigt(text: string | undefined): void {
    this.beschaeftigtText = text;
    this.aendern();
  }

  /** The words move on with the clock („überfällig“, days of the reminders). */
  auffrischen(): void {
    this.aendern();
  }

  // ------------------------------------------------------------------ the mark for the sync machine

  aktiv(): boolean {
    return this.aktivGate;
  }

  /**
   * The mark the machine sends under: the online lock's; an offline lock's only while it is being handed back
   * (the work of an offline lock goes up when it is returned, not before).
   */
  marke(): string | undefined {
    const g = this.gehalten;
    if (!g || !schreibenErlaubt(this.snap.zustand)) return undefined;
    if (g.art === 'offline' && !this.rueckgabe) return undefined;
    return g.marke;
  }

  /** The server refused a package for want of the lock: ask what is true now. */
  abgelehnt(art: FehlerArt): void {
    if (art === 'sperre-verloren') this.verloren = true;
    if (art === 'keine-sitzung') this.fehler = 'sitzung';
    this.aendern();
    void this.aktualisieren();
  }

  // ------------------------------------------------------------------ running

  async starten(): Promise<void> {
    this.letzteAktivitaet = this.jetzt();
    this.letzterKontakt = this.jetzt();
    await this.gehaltenLaden();
    await this.aktualisieren();
    this.timerStatus ??= setInterval(() => {
      if ((this.o.sichtbar ?? (() => true))()) void this.aktualisieren();
      else this.auffrischen();
    }, STATUS_TAKT_MS);
    this.timerTakt ??= setInterval(() => void this.takt(), this.o.takt ?? 15_000);
  }

  beenden(): void {
    if (this.timerStatus !== undefined) clearInterval(this.timerStatus);
    if (this.timerTakt !== undefined) clearInterval(this.timerTakt);
    this.timerStatus = undefined;
    this.timerTakt = undefined;
    (this.o.lesemodus ?? serverLesemodusSetzen)(false);
  }

  /** Input on the page: the lock is really used (the sign of life goes on). */
  aktivitaet(): void {
    this.letzteAktivitaet = this.jetzt();
  }

  /** Does this tab write? A second tab that only reads never holds, keeps or gives back a lock. */
  private schreibenderTab(): boolean {
    return (this.o.schreibenderTab ?? (() => !schreibsperreAktiv()))();
  }

  private async gehaltenLaden(): Promise<void> {
    if (!this.schreibenderTab()) return;
    try {
      const g = gehaltenLesen(await this.o.kasten.get(PLATZ_GEHALTEN));
      // a lock belongs to the user who took it (the server checks the same)
      if (g && g.benutzer === this.benutzerName()) {
        this.gehalten = g;
        this.verloren = false;
      }
    } catch {
      /* unreadable: no lock held */
    }
  }

  private async gehaltenSpeichern(): Promise<void> {
    try {
      if (this.gehalten) await this.o.kasten.put(PLATZ_GEHALTEN, this.gehalten);
      else await this.o.kasten.del(PLATZ_GEHALTEN);
    } catch {
      /* a store that cannot be written (a reading tab): the lock still works in this page */
    }
  }

  /** Asks the server who holds the lock; one ask at a time. */
  aktualisieren(): Promise<void> {
    this.laeuftStatus ??= this.statusInnen().finally(() => {
      this.laeuftStatus = undefined;
    });
    return this.laeuftStatus;
  }

  private async statusInnen(): Promise<void> {
    const s = this.o.server();
    const an = s !== undefined && s.angemeldet === true && this.benutzerName() !== undefined;
    if (!an) {
      // no server, no login at it: the regime is off. A lock kept from before is only kept (offline locks live on).
      this.aktivGate = false;
      this.antwort = undefined;
      this.aendern();
      return;
    }
    this.aktivGate = true;
    // a tab that takes over writing later picks up the lock the other tab left in the store
    if (!this.gehalten) await this.gehaltenLaden();
    try {
      const a = await s.sperreStatus(this.gehalten?.marke);
      this.antwort = a;
      this.fehler = undefined;
      this.versatzMs = a.serverzeit * 1000 - this.jetzt();
      if (this.gehalten && a.meine && (!a.meine.gueltig || a.meine.aufgehoben))
        this.verloren = true;
    } catch (e) {
      this.antwort = undefined;
      this.fehler = e instanceof ServerFehler && e.art === 'keine-sitzung' ? 'sitzung' : 'netz';
    }
    this.aendern();
    void this.vollstandOhneSperre();
  }

  // ------------------------------------------------------------------ the beat while the lock is held

  private async takt(): Promise<void> {
    const g = this.gehalten;
    const s = this.o.server();
    if (this.laeuftTakt || !g || g.art !== 'online' || !s || this.verloren) return;
    if (!this.schreibenderTab()) return;
    if (this.beschaeftigtText !== undefined) return;
    this.laeuftTakt = true;
    try {
      const jetzt = this.jetzt();
      const t = taktEntscheiden({
        jetzt,
        seit: this.seitMs,
        letztesSignal: this.letztesSignal,
        letzteAktivitaet: this.letzteAktivitaet,
        ungespeichert: this.o.ungespeichert(),
        ...(this.rueckfrageSeit !== undefined ? { rueckfrageSeit: this.rueckfrageSeit } : {}),
      });
      if (t === 'rueckfrage') {
        this.rueckfrageSeit = jetzt;
        this.aendern();
      } else if (t === 'freigeben') {
        const nachFrage = this.rueckfrageSeit !== undefined;
        this.rueckfrageSeit = undefined;
        await this.fertig(nachFrage ? 'rueckfrage' : 'ruhe');
      } else if (t === 'signal') {
        try {
          await s.sperreSignal(g.marke);
          this.letztesSignal = jetzt;
          this.letzterKontakt = jetzt;
        } catch (e) {
          if (e instanceof ServerFehler && e.art === 'sperre-verloren') {
            this.verloren = true;
            void this.aktualisieren();
          } else if (e instanceof ServerFehler && e.art === 'keine-sitzung') {
            this.fehler = 'sitzung';
          }
          // no connection: the next beat tries again
        }
        this.aendern();
      } else {
        this.aendern();
      }
    } finally {
      this.laeuftTakt = false;
    }
  }

  /** The 60-minute question: go on writing (the time counts anew) or hand the lock back. */
  async rueckfrageBeantworten(weiter: boolean): Promise<void> {
    this.rueckfrageSeit = undefined;
    if (weiter) {
      this.seitMs = this.jetzt();
      this.letztesSignal = 0;
      this.aendern();
      return;
    }
    await this.fertig();
  }

  // ------------------------------------------------------------------ taking the lock

  private pruefenBereit(): string | undefined {
    if (!this.aktivGate) return 'Der Vereinsserver ist nicht erreichbar oder nicht eingerichtet.';
    if (!this.schreibenderTab())
      return 'Die App ist in einem anderen Tab geöffnet – dort kannst Du schreiben.';
    if (this.beschaeftigtText !== undefined) return 'Es läuft schon etwas.';
    return undefined;
  }

  /**
   * Brings this device up to the server's stand and asks for the lock: `nicht-aktuell` means somebody wrote in the
   * meantime — sync once more and ask again (three times at most).
   */
  private async anfordern(
    art: 'online' | 'offline',
    tage?: number,
  ): Promise<SperreGenommen | undefined> {
    const s = this.o.server();
    if (!s) return undefined;
    for (let versuch = 0; versuch < 3; versuch++) {
      const problem = await this.o.abgleichen();
      if (problem !== undefined) {
        this.meldung('fehler', `Erst muss dieses Gerät auf den Stand des Servers: ${problem}`);
        return undefined;
      }
      const stand = await this.o.stand();
      try {
        const bis =
          art === 'offline' && tage !== undefined
            ? offlineBis(Math.floor((await s.sperreStatus()).serverzeit), tage)
            : undefined;
        return await s.sperreAnfordern({ art, stand, ...(bis !== undefined ? { bis } : {}) });
      } catch (e) {
        if (e instanceof ServerFehler && e.art === 'nicht-aktuell') continue;
        if (e instanceof ServerFehler && e.art === 'sperre') {
          await this.aktualisieren();
          this.meldung('hinweis', 'Die Schreibsperre hat inzwischen jemand anderes.');
          return undefined;
        }
        if (e instanceof ServerFehler && e.art === 'verboten') {
          this.meldung('fehler', 'Du hast am Server kein Schreibrecht.');
          return undefined;
        }
        this.meldung('fehler', meldungVon(e));
        return undefined;
      }
    }
    this.meldung(
      'fehler',
      'Dieses Gerät kommt nicht auf den Stand des Servers (es wird immer wieder neu geschrieben). Bitte später noch einmal.',
    );
    return undefined;
  }

  private async nehmen(art: 'online' | 'offline', g: SperreGenommen): Promise<void> {
    const benutzer = this.benutzerName() ?? '';
    this.gehalten = { marke: g.marke, art, benutzer, seit: g.serverzeit, bis: g.bis };
    this.verloren = false;
    this.fehler = undefined;
    this.versatzMs = g.serverzeit * 1000 - this.jetzt();
    this.seitMs = this.jetzt();
    this.letztesSignal = this.jetzt();
    this.letzterKontakt = this.jetzt();
    this.letzteAktivitaet = this.jetzt();
    this.rueckfrageSeit = undefined;
    await this.gehaltenSpeichern();
  }

  /** „Schreiben“: take the online lock. */
  async schreiben(): Promise<boolean> {
    const problem = this.pruefenBereit();
    if (problem) {
      this.meldung('fehler', problem);
      this.aendern();
      return false;
    }
    if (
      this.gehalten &&
      this.snap.zustand.art !== 'verloren' &&
      this.snap.zustand.art !== 'aufgehoben'
    ) {
      this.meldung('hinweis', 'Du hast die Schreibsperre schon.');
      this.aendern();
      return false;
    }
    this.meldungHier = undefined;
    this.beschaeftigt('Die Schreibsperre wird geholt …');
    try {
      // an old notice about a lost lock goes: the draft stays in the outbox
      if (this.gehalten) {
        this.gehalten = undefined;
        this.verloren = false;
        await this.gehaltenSpeichern();
      }
      const g = await this.anfordern('online');
      if (!g) return false;
      await this.nehmen('online', g);
      this.meldung('ok', 'Du darfst schreiben.');
      this.beschaeftigtText = undefined;
      await this.aktualisieren();
      // drafts typed while the lock was lost go up now (a failure is not one of taking the lock)
      await this.o.abgleichen().catch(() => undefined);
      return true;
    } finally {
      this.beschaeftigtText = undefined;
      this.aendern();
    }
  }

  /** SRV-7: why the lock must not go back yet: the round lost the lock or own changes are still unsent. */
  private nichtGesendet(): string | undefined {
    if (this.verloren)
      return 'Die Schreibsperre ging beim Senden verloren. Deine Änderungen sind noch nicht beim Verein; sie bleiben auf diesem Gerät als Entwurf.';
    if (this.o.ungespeichert())
      return 'Es sind noch Änderungen nicht beim Verein angekommen (das Senden wurde abgebrochen). Sie bleiben auf diesem Gerät; bitte noch einmal versuchen.';
    return undefined;
  }

  /** A full state when one is due: laid down under the lock's mark, before it is given back. */
  private async vollstandWennFaellig(): Promise<void> {
    if (!this.o.vollstand) return;
    try {
      const kopf = await this.o.stand();
      if (!vollstandBeiFreigabeFaellig(await letzterVollstand(this.o.kasten), kopf, this.jetzt()))
        return;
      await this.o.vollstand();
    } catch (e) {
      // the full state is a safety copy, not a condition for giving the lock back
      this.meldung('hinweis', `Der Vollstand konnte nicht abgelegt werden: ${meldungVon(e)}`);
    }
  }

  /** „Fertig“: last upload, a full state if due, then the lock goes back. The lock stays when the upload fails. */
  async fertig(anlass: 'nutzer' | 'ruhe' | 'rueckfrage' = 'nutzer'): Promise<boolean> {
    const g = this.gehalten;
    const s = this.o.server();
    if (!g || g.art !== 'online' || !s) return false;
    if (this.beschaeftigtText !== undefined) return false;
    this.meldungHier = undefined;
    this.beschaeftigt('Die Änderungen werden gesendet …');
    try {
      if (!this.verloren) {
        const problem = await this.o.abgleichen();
        if (problem !== undefined) {
          this.meldung(
            'fehler',
            anlass === 'nutzer'
              ? `Die Änderungen konnten noch nicht gesendet werden (${problem}). Du hast die Schreibsperre noch; bitte noch einmal „Fertig“.`
              : `Die Schreibsperre konnte nicht zurückgegeben werden, die Änderungen sind noch nicht gesendet (${problem}). Sie bleiben auf diesem Gerät.`,
          );
          return false;
        }
        // SRV-7: a round that lost the lock (423) ends without a problem, but its packages stayed here
        const offen = this.nichtGesendet();
        if (offen !== undefined) {
          this.meldung('fehler', offen);
          return false;
        }
        await this.vollstandWennFaellig();
        try {
          await s.sperreFreigeben(g.marke);
        } catch (e) {
          if (!(e instanceof ServerFehler && e.art === 'sperre-verloren')) {
            this.meldung('fehler', meldungVon(e));
            return false;
          }
        }
      }
      this.gehalten = undefined;
      this.verloren = false;
      this.rueckfrageSeit = undefined;
      await this.gehaltenSpeichern();
      this.meldung(
        'ok',
        anlass === 'ruhe'
          ? 'Die Schreibsperre wurde nach einer Weile ohne Eingabe zurückgegeben.'
          : anlass === 'rueckfrage'
            ? 'Die Schreibsperre wurde zurückgegeben (die Frage blieb unbeantwortet).'
            : 'Die Schreibsperre ist zurückgegeben.',
      );
      this.beschaeftigtText = undefined;
      await this.aktualisieren();
      return true;
    } finally {
      this.beschaeftigtText = undefined;
      this.aendern();
    }
  }

  // ------------------------------------------------------------------ offline lock

  /** Takes the offline lock for `tage` days (1 to 7); the device is brought up to date first. */
  async offlineBeantragen(tage: number): Promise<boolean> {
    const problem = this.pruefenBereit();
    if (problem) {
      this.meldung('fehler', problem);
      this.aendern();
      return false;
    }
    if (
      this.gehalten &&
      this.snap.zustand.art !== 'verloren' &&
      this.snap.zustand.art !== 'aufgehoben'
    ) {
      this.meldung('hinweis', 'Du hast schon eine Sperre: erst zurückgeben.');
      this.aendern();
      return false;
    }
    this.meldungHier = undefined;
    this.beschaeftigt('Die Offline-Sperre wird geholt …');
    try {
      this.gehalten = undefined;
      this.verloren = false;
      const g = await this.anfordern('offline', tage);
      if (!g) return false;
      await this.nehmen('offline', g);
      this.meldung(
        'ok',
        'Du hast die Offline-Sperre. Du kannst jetzt auch ohne Verbindung arbeiten.',
      );
      this.beschaeftigtText = undefined;
      await this.aktualisieren();
      return true;
    } catch (e) {
      this.meldung('fehler', meldungVon(e));
      return false;
    } finally {
      this.beschaeftigtText = undefined;
      this.aendern();
    }
  }

  /** Returns the offline lock: upload under its mark, a full state if due, then the lock ends. */
  async offlineZurueckgeben(): Promise<boolean> {
    const g = this.gehalten;
    const s = this.o.server();
    if (!g || g.art !== 'offline' || !s || this.verloren) return false;
    if (this.beschaeftigtText !== undefined) return false;
    this.meldungHier = undefined;
    this.beschaeftigt('Die Änderungen werden hochgeladen …');
    this.rueckgabe = true;
    try {
      const problem = await this.o.abgleichen();
      if (problem !== undefined) {
        this.meldung(
          'fehler',
          `Die Änderungen konnten nicht hochgeladen werden (${problem}). Die Offline-Sperre bleibt, nichts geht verloren.`,
        );
        return false;
      }
      const offen = this.nichtGesendet();
      if (offen !== undefined) {
        this.meldung('fehler', offen);
        return false;
      }
      await this.vollstandWennFaellig();
      let war = true;
      try {
        war = await s.sperreFreigeben(g.marke);
      } catch (e) {
        this.meldung('fehler', meldungVon(e));
        return false;
      }
      this.gehalten = undefined;
      await this.gehaltenSpeichern();
      this.meldung(
        'ok',
        war
          ? 'Die Offline-Sperre ist zurückgegeben, Deine Änderungen sind beim Verein.'
          : 'Deine Änderungen sind beim Verein. Die Offline-Sperre war am Server schon beendet.',
      );
      this.beschaeftigtText = undefined;
      await this.aktualisieren();
      return true;
    } finally {
      this.rueckgabe = false;
      this.beschaeftigtText = undefined;
      this.aendern();
    }
  }

  // ------------------------------------------------------------------ lifting, acknowledging

  /** Lifts the lock of somebody else (needs write right at the server); the question is the page's job. */
  async aufheben(): Promise<SperreAufgehoben | undefined> {
    const s = this.o.server();
    if (!s || !this.aktivGate || this.beschaeftigtText !== undefined) return undefined;
    this.meldungHier = undefined;
    this.beschaeftigt('Die Sperre wird aufgehoben …');
    try {
      const r = await s.sperreAufheben();
      this.meldung(
        'ok',
        `Die Sperre von ${r.benutzer} ist aufgehoben. Was ${r.benutzer} noch nicht hochgeladen hat, kommt als Vorschlag an.`,
      );
      this.beschaeftigtText = undefined;
      await this.aktualisieren();
      return r;
    } catch (e) {
      this.meldung(
        'fehler',
        e instanceof ServerFehler && e.art === 'verboten'
          ? 'Dazu brauchst Du das Schreibrecht am Server.'
          : meldungVon(e),
      );
      return undefined;
    } finally {
      this.beschaeftigtText = undefined;
      this.aendern();
    }
  }

  /** Dismisses the notice about a lost or lifted lock; the draft stays in the outbox. */
  async verstanden(): Promise<void> {
    if (this.gehalten && (this.verloren || this.snap.zustand.art === 'aufgehoben')) {
      this.gehalten = undefined;
      this.verloren = false;
      await this.gehaltenSpeichern();
    }
    this.meldungHier = undefined;
    await this.aktualisieren();
  }

  meldungLoeschen(): void {
    this.meldungHier = undefined;
    this.aendern();
  }

  // ------------------------------------------------------------------ full state during another's offline lock

  /**
   * While somebody else holds an offline lock the head stands still: a device with write right may lay a full
   * state without a lock of its own when it covers exactly the head (the server's rule). Tried at most every
   * six hours, only when one is due; a refusal is not an error.
   */
  private async vollstandOhneSperre(): Promise<void> {
    const z = this.snap.zustand;
    if (z.art !== 'fremd-offline' || !this.o.vollstand || this.vollstandVerboten) return;
    const jetzt = this.jetzt();
    if (jetzt - this.vollstandVersuch < 6 * 3_600_000) return;
    try {
      const kopf = this.antwort?.kopf ?? 0;
      if (!vollstandBeiFreigabeFaellig(await letzterVollstand(this.o.kasten), kopf, jetzt)) return;
      this.vollstandVersuch = jetzt;
      if ((await this.o.stand()) !== kopf) return; // not up to date: the next round brings the rest
      await this.o.vollstand();
    } catch (e) {
      if (e instanceof ServerFehler && e.art === 'verboten') this.vollstandVerboten = true;
      // anything else: the next try is in six hours
    }
  }
}
