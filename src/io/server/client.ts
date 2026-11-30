// Client of the club's exchange server (`server/`, PHP). Every request except enrolment is signed with
// this device's ECDSA P-256 key (WebCrypto; the secret half is not extractable and lives in the device
// store, `io/geraeteschluessel.ts`). The transport is injectable (`Holer`), so tests run without a
// network. No business data is judged here: packages are opaque blocks, documents are bytes.
import type { Kasten } from '../ablage';
import { eigenerGeraetecode, eigeneSchluessel } from '../geraeteschluessel';
import { fingerabdruck } from '../../logic/echtheit/geraetecode';
import { base64url } from '../../logic/echtheit/base64url';
import {
  SERVER_GRENZEN,
  base64Standard,
  fehlerBefund,
  istDokumentKennung,
  istEinladungscode,
  istGeraeteId,
  istVollstandId,
  istSperrmarke,
  leseAnmeldung,
  leseBenutzerAnmeldung,
  leseBenutzerListe,
  leseDokumentAblage,
  leseEinladung,
  leseGeraeteListe,
  leseLebenszeichen,
  leseFreigegeben,
  leseOk,
  leseRechteauszug,
  leseSchwaerzung,
  leseSchwaerzungen,
  leseSperreAufgehoben,
  leseSperrmarke,
  leseSperreAbfrage,
  leseSperreGenommen,
  leseVorschlagListe,
  lesePaketAblage,
  lesePaketListe,
  leseVollstandAblage,
  leseVollstandListe,
  neueGeraeteId,
  neuerEinmalwert,
  sha256Hex,
  signaturText,
  type BenutzerAnmeldung,
  type BenutzerEintrag,
  type Einladung,
  type FehlerArt,
  type GeraeteKontakt,
  type PaketAblage,
  type PaketListe,
  type RechteauszugEintrag,
  type SchwaerzungAuftrag,
  type SperreAbfrage,
  type SperreAufgehoben,
  type SperreGenommen,
  type VollstandAblage,
  type VollstandEintrag,
  type VorschlagEintrag,
} from '../../logic/server/protokoll';
import {
  K_SERVER_ID,
  naechsterZaehler,
  serverAnmeldung,
  serverAnmeldungSpeichern,
  type ServerAnmeldung,
} from './zugang';

export type Holer = (url: string, init: RequestInit) => Promise<Response>;

export const standardHoler: Holer = (url, init) => globalThis.fetch(url, init);

/** Something the server (or the way to it) refused or got wrong, with its kind for the caller. */
export class ServerFehler extends Error {
  constructor(
    readonly art: FehlerArt,
    meldung: string,
    readonly status = 0,
    readonly wartenS?: number,
    /** The server's short code (`sperre-fehlt`, `nicht-aktuell` …), empty for none. */
    readonly code = '',
    /** The error answer's JSON body (a held lock names its holder, `nicht-aktuell` the head). */
    readonly rumpf: unknown = undefined,
  ) {
    super(meldung);
    this.name = 'ServerFehler';
  }
}

/** The club blocked this device: HTTP 403 with `{"gesperrt":true}` on any call. */
export class Gesperrt extends ServerFehler {
  constructor() {
    super('gesperrt', 'Dieses Gerät ist vom Verein gesperrt.', 403);
    this.name = 'Gesperrt';
  }
}

export interface ServerClientOptionen {
  readonly adresse: string;
  readonly kasten: Kasten;
  readonly holer?: Holer;
  /** Device clock in epoch milliseconds (counters never fall below it). */
  readonly jetzt?: () => number;
}

export interface Lebenszeichen {
  /** Server time, epoch milliseconds. */
  readonly serverzeit: number;
}

interface Rohantwort {
  readonly status: number;
  readonly antwort: Response;
}

const JSON_TYP = 'application/json';
const BYTES_TYP = 'application/octet-stream';
const UTF8 = new TextEncoder();

export class ServerClient {
  private readonly adresse: string;
  private readonly kasten: Kasten;
  private readonly holer: Holer;
  private readonly jetzt: () => number;
  /** Counters are drawn one at a time: two requests of one page never share one. */
  private reihe: Promise<unknown> = Promise.resolve();
  /** The login's session token (memory only; it goes with every signed call as `X-Sitzung`). */
  private sitzungToken: string | undefined;

  constructor(o: ServerClientOptionen) {
    this.adresse = o.adresse.replace(/\/+$/, '');
    this.kasten = o.kasten;
    this.holer = o.holer ?? standardHoler;
    this.jetzt = o.jetzt ?? Date.now;
  }

  // ------------------------------------------------------------- enrolment

  /**
   * Enrols this device. `code` is an invitation code (32 hex characters, from a verwalter device) or the
   * set-up code of the club (only for the very first device: it first asks for an invitation, then
   * enrols with it). Sends the public key and its check code; the private key never leaves the device.
   */
  async einladungAnnehmen(code: string, bezeichnung = ''): Promise<ServerAnmeldung> {
    const t = code.trim();
    if (t === '') throw new ServerFehler('ungueltig', 'Bitte einen Code eingeben.');
    let einladung = t;
    if (!istEinladungscode(t)) {
      const e = await leseAntwort(
        await this.offen('POST', '/geraete/einladung', { einrichtungscode: t }),
        leseEinladung,
      );
      einladung = e.einladungscode;
    }
    const e = await this.eigeneDaten();
    const a = await leseAntwort(
      await this.offen('POST', '/geraete/anmelden', {
        einladungscode: einladung,
        geraetId: e.geraetId,
        oeffentlicherSchluessel: e.spki,
        pruefcode: e.pruefcode,
        ...(bezeichnung.trim() === '' ? {} : { bezeichnung: bezeichnung.trim().slice(0, 64) }),
      }),
      leseAnmeldung,
    );
    const anmeldung: ServerAnmeldung = {
      geraetId: a.geraetId,
      adresse: this.adresse,
      verwalter: a.verwalter,
      angemeldetAm: this.jetzt(),
    };
    await serverAnmeldungSpeichern(this.kasten, anmeldung);
    return anmeldung;
  }

  /** Check code of this device's key (what a verwalter compares in the server's device list). */
  async pruefcode(): Promise<string> {
    return (await this.eigeneDaten()).pruefcode;
  }

  // ----------------------------------------------------------------- calls

  /** Sign of life: the server notes the contact and answers with its time (epoch milliseconds here). */
  async lebenszeichen(): Promise<Lebenszeichen> {
    const a = await leseAntwort(await this.signiert('POST', '/geraete/lebenszeichen', {}), leseLebenszeichen);
    return { serverzeit: a.serverzeit * 1000 };
  }

  // ---- verwalter devices only (the server answers 403 to the others)

  /** A one-time invitation (7 days) for another device; `verwalter` makes that device a verwalter too. */
  async einladungErstellen(verwalter = false): Promise<Einladung> {
    return leseAntwort(await this.signiert('POST', '/geraete/einladung', { verwalter }), leseEinladung);
  }

  /** Blocks (or unblocks) a device: its next call is answered „gesperrt“, which wipes its data. */
  async geraetSperren(geraetId: string, sperren = true): Promise<void> {
    if (!istGeraeteId(geraetId)) throw new ServerFehler('ungueltig', 'Die Gerätekennung ist ungültig.');
    await leseAntwort(
      await this.signiert('POST', sperren ? '/geraete/sperren' : '/geraete/entsperren', { geraetId }),
      leseSperrmarke,
    );
  }

  /**
   * Z6, verwalter devices: the rights extract (device → user, may write „Datenschutz“) the server checks the
   * signatures of a deletion order against. Replaces the earlier one.
   */
  async rechteauszugSenden(eintraege: readonly RechteauszugEintrag[]): Promise<number> {
    return leseAntwort(
      await this.signiert('POST', '/geraete/rechteauszug', { eintraege }),
      leseRechteauszug,
    );
  }

  /** Z6: signs a deletion order (the first or the second signature); the server carries it out with two. */
  async schwaerzungSignieren(auftrag: string, signatur: string): Promise<SchwaerzungAuftrag> {
    return leseAntwort(
      await this.signiert('POST', '/schwaerzungen', { auftrag, signatur }),
      leseSchwaerzung,
    );
  }

  /** Verwalter devices: the last contact of every device as the server noted it. */
  async geraeteKontakte(): Promise<readonly GeraeteKontakt[]> {
    return leseAntwort(await this.signiert('GET', '/geraete'), leseGeraeteListe);
  }

  /** Z6: the deletion orders the server holds (newest first, at most 50). */
  async schwaerzungen(): Promise<readonly SchwaerzungAuftrag[]> {
    return leseAntwort(await this.signiert('GET', '/schwaerzungen'), leseSchwaerzungen);
  }

  /**
   * Hands one opaque block with the device's signature over it to the server. With the club's rights on, the
   * mark of the write lock this device holds goes along (`marke`).
   */
  async paketeSenden(block: Uint8Array, signatur: string, marke?: string): Promise<PaketAblage> {
    if (block.length === 0) throw new ServerFehler('ungueltig', 'Das Paket ist leer.');
    if (block.length > SERVER_GRENZEN.paketBytes)
      throw new ServerFehler('zu-gross', 'Das Paket ist für den Server zu groß (höchstens 256 KB).');
    if (!/^[A-Za-z0-9+/_=-]{1,1024}$/.test(signatur))
      throw new ServerFehler('ungueltig', 'Die Signatur des Pakets ist ungültig.');
    return leseAntwort(
      await this.signiert('POST', '/pakete', { block: base64Standard(block), signatur }, marke ? { 'X-Sperrmarke': marke } : undefined),
      lesePaketAblage,
    );
  }

  /** Packages with a number above `seit`, in order (the server caps one answer). */
  async paketeHolen(seit: number, limit?: number): Promise<PaketListe> {
    if (!Number.isSafeInteger(seit) || seit < 0) throw new ServerFehler('ungueltig', 'Nummer ungültig.');
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > SERVER_GRENZEN.paketeHoechstens))
      throw new ServerFehler('ungueltig', 'Anzahl ungültig.');
    const q = `/pakete?seit=${seit}${limit === undefined ? '' : `&limit=${limit}`}`;
    return leseAntwort(await this.signiert('GET', q), lesePaketListe);
  }

  async dokumentHolen(kennung: string): Promise<Uint8Array<ArrayBuffer>> {
    this.kennungPruefen(kennung);
    const r = await this.signiert('GET', `/dokumente/${kennung}`);
    return this.bytes(r);
  }

  /** Does the server hold this document? (HEAD) */
  async dokumentDa(kennung: string): Promise<boolean> {
    this.kennungPruefen(kennung);
    try {
      await this.signiert('HEAD', `/dokumente/${kennung}`);
      return true;
    } catch (e) {
      if (e instanceof ServerFehler && e.art === 'nicht-gefunden') return false;
      // A blocked device is answered 403 here without the body (HEAD has none): a sign of life tells
      // „blocked“ from any other refusal.
      if (e instanceof ServerFehler && e.art === 'verboten' && e.status === 403) await this.lebenszeichen();
      throw e;
    }
  }

  async dokumentLegen(kennung: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
    this.kennungPruefen(kennung);
    if (bytes.length === 0) throw new ServerFehler('ungueltig', 'Die Datei ist leer.');
    if (bytes.length > SERVER_GRENZEN.dokumentBytes)
      throw new ServerFehler('zu-gross', 'Die Datei ist für den Server zu groß (höchstens 10 MB).');
    await leseAntwort(await this.signiert('PUT', `/dokumente/${kennung}`, bytes), leseDokumentAblage);
  }

  /**
   * Stores a full state. `bisNr` is the head it covers (with the club's rights on, the server wants it) and `marke`
   * the mark of the write lock this device holds (not needed while an offline lock stands).
   */
  async vollstandLegen(
    id: string,
    bytes: Uint8Array<ArrayBuffer>,
    bisNr?: number,
    marke?: string,
  ): Promise<VollstandAblage> {
    if (!istVollstandId(id)) throw new ServerFehler('ungueltig', 'Das Datum ist ungültig.');
    if (bytes.length === 0) throw new ServerFehler('ungueltig', 'Der Vollstand ist leer.');
    if (bytes.length > SERVER_GRENZEN.vollstandBytes)
      throw new ServerFehler('zu-gross', 'Der Vollstand ist für den Server zu groß (höchstens 64 MB).');
    const kopf: Record<string, string> = {};
    if (bisNr !== undefined) {
      if (!Number.isSafeInteger(bisNr) || bisNr < 0) throw new ServerFehler('ungueltig', 'Nummer ungültig.');
      kopf['X-Bis-Nr'] = String(bisNr);
    }
    if (marke) kopf['X-Sperrmarke'] = marke;
    return leseAntwort(
      await this.signiert('PUT', `/vollstaende/${id}`, bytes, Object.keys(kopf).length ? kopf : undefined),
      leseVollstandAblage,
    );
  }

  async vollstandListe(): Promise<readonly VollstandEintrag[]> {
    return leseAntwort(await this.signiert('GET', '/vollstaende'), leseVollstandListe);
  }

  async vollstandHolen(id: string): Promise<Uint8Array<ArrayBuffer>> {
    if (!istVollstandId(id)) throw new ServerFehler('ungueltig', 'Das Datum ist ungültig.');
    return this.bytes(await this.signiert('GET', `/vollstaende/${id}`));
  }


  // ---------------------------------------------- F': users, write lock, proposals

  /**
   * Logs a user in on the server: only a correct login secret (`logic/speicher/anmeldegeheimnis`) gets the session
   * and the user's wrapped data key. The session token stays in memory and goes with every later call.
   */
  async benutzerAnmelden(name: string, geheimnis: string): Promise<BenutzerAnmeldung> {
    this.sitzungToken = undefined;
    const a = await leseAntwort(
      await this.signiert('POST', '/benutzer/anmelden', { name, auth: geheimnis }),
      leseBenutzerAnmeldung,
    );
    this.sitzungToken = a.sitzung;
    return a;
  }

  async benutzerAbmelden(): Promise<void> {
    if (!this.sitzungToken) return;
    try {
      await leseAntwort(await this.signiert('POST', '/benutzer/abmelden', {}), leseOk);
    } finally {
      this.sitzungToken = undefined;
    }
  }

  /** Whether a login is held in this page (the server may still have ended it). */
  get angemeldet(): boolean {
    return this.sitzungToken !== undefined;
  }

  /** The old login secret proves it; the new one and the re-wrapped key replace the old. */
  async benutzerPassphrase(authAlt: string, authNeu: string, bund: string): Promise<void> {
    await leseAntwort(await this.signiert('POST', '/benutzer/passphrase', { authAlt, authNeu, bund }), leseOk);
  }

  // ---- verwalter devices only

  async benutzerAnlegen(n: {
    readonly name: string;
    readonly auth: string;
    readonly lesen: boolean;
    readonly schreiben: boolean;
    readonly bund: string;
  }): Promise<void> {
    await leseAntwort(await this.signiert('POST', '/benutzer', n), leseOk);
  }

  async benutzerListe(): Promise<readonly BenutzerEintrag[]> {
    return leseAntwort(await this.signiert('GET', '/benutzer'), leseBenutzerListe);
  }

  async benutzerRechte(name: string, lesen: boolean, schreiben: boolean): Promise<void> {
    await leseAntwort(await this.signiert('POST', '/benutzer/rechte', { name, lesen, schreiben }), leseOk);
  }

  async benutzerEntfernen(name: string): Promise<void> {
    await leseAntwort(await this.signiert('POST', '/benutzer/entfernen', { name }), leseOk);
  }

  // ---- the write lock

  /** Who holds the write lock, the head and the server time; with `marke`: is this mark still good? */
  async sperreStatus(marke?: string): Promise<SperreAbfrage> {
    if (marke !== undefined && !istSperrmarke(marke)) throw new ServerFehler('ungueltig', 'Die Marke ist ungültig.');
    return leseAntwort(
      await this.signiert('GET', '/sperre', undefined, marke ? { 'X-Sperrmarke': marke } : undefined),
      leseSperreAbfrage,
    );
  }

  /**
   * Takes the write lock. `stand` is the highest package number this device holds (the server wants it to equal
   * the head, else `nicht-aktuell` with `rumpf.kopf`); an offline lock names its planned end (server seconds).
   * Held by somebody else: `ServerFehler` of kind `sperre` whose `rumpf.sperre` names the holder.
   */
  async sperreAnfordern(a: {
    readonly art: 'online' | 'offline';
    readonly stand: number;
    readonly bis?: number;
  }): Promise<SperreGenommen> {
    return leseAntwort(
      await this.signiert('POST', '/sperre', {
        art: a.art,
        stand: a.stand,
        ...(a.bis === undefined ? {} : { bis: a.bis }),
      }),
      leseSperreGenommen,
    );
  }

  /** A contact signal; `sperre-verloren` when somebody else has the lock now. */
  async sperreSignal(marke: string): Promise<void> {
    await leseAntwort(await this.signiert('POST', '/sperre/signal', { marke }), leseOk);
  }

  /** `false` when the server did not hold this lock any more (its answer `war`). */
  async sperreFreigeben(marke: string): Promise<boolean> {
    return leseAntwort(await this.signiert('POST', '/sperre/freigeben', { marke }), leseFreigegeben);
  }

  /** A user with write right lifts the lock of somebody else (a holder who is gone). */
  async sperreAufheben(): Promise<SperreAufgehoben> {
    return leseAntwort(await this.signiert('POST', '/sperre/aufheben', {}), leseSperreAufgehoben);
  }

  // ---- proposals of a lifted lock

  /** The former holder hands in what he did offline (`marke` = the mark of the lifted lock). */
  async vorschlagSenden(block: Uint8Array, signatur: string, marke: string): Promise<PaketAblage> {
    if (block.length === 0) throw new ServerFehler('ungueltig', 'Der Vorschlag ist leer.');
    if (block.length > SERVER_GRENZEN.paketBytes)
      throw new ServerFehler('zu-gross', 'Der Vorschlag ist für den Server zu groß (höchstens 256 KB).');
    return leseAntwort(
      await this.signiert('POST', '/vorschlaege', { block: base64Standard(block), signatur }, { 'X-Sperrmarke': marke }),
      lesePaketAblage,
    );
  }

  async vorschlaegeHolen(seit = 0): Promise<readonly VorschlagEintrag[]> {
    return leseAntwort(await this.signiert('GET', `/vorschlaege?seit=${seit}`), leseVorschlagListe);
  }

  async vorschlagLoeschen(nr: number): Promise<void> {
    await leseAntwort(await this.signiert('DELETE', `/vorschlaege/${nr}`), leseOk);
  }

  // ------------------------------------------------------------- internals

  private kennungPruefen(kennung: string): void {
    if (!istDokumentKennung(kennung)) throw new ServerFehler('ungueltig', 'Die Kennung ist ungültig.');
  }

  private async bytes(r: Rohantwort): Promise<Uint8Array<ArrayBuffer>> {
    try {
      return new Uint8Array(await r.antwort.arrayBuffer());
    } catch {
      throw new ServerFehler('netz', 'Die Antwort des Servers ist abgebrochen.');
    }
  }

  /** This device's id on the server (made once), public key (SPKI) and check code. */
  private async eigeneDaten(): Promise<{ geraetId: string; spki: string; pruefcode: string }> {
    const id = await this.kasten.holenOderAnlegen(K_SERVER_ID, neueGeraeteId());
    if (typeof id !== 'string' || !/^[0-9a-f]{32}$/.test(id))
      throw new ServerFehler('antwort', 'Die Server-Kennung dieses Geräts ist nicht lesbar.');
    const e = await eigeneSchluessel(this.kasten);
    const spki = new Uint8Array(await crypto.subtle.exportKey('spki', e.signieren.publicKey));
    // the check code is the one shown on the page „Abgleich“ (device code), so people compare one value
    const code = await eigenerGeraetecode(this.kasten, 'Dieses Gerät');
    const pruefcode = (await fingerabdruck(code)).replace(/ /g, '');
    return { geraetId: id, spki: base64Standard(spki), pruefcode };
  }

  /** Without a signature: only enrolment and the first invitation by set-up code. */
  private async offen(methode: 'POST', pfad: string, daten: unknown): Promise<Rohantwort> {
    const body = UTF8.encode(JSON.stringify(daten));
    return this.senden(methode, pfad, { 'Content-Type': JSON_TYP }, body);
  }

  /** Signed request; retried once when the counter collided with another tab of this device. */
  private async signiert(
    methode: 'GET' | 'HEAD' | 'POST' | 'PUT' | 'DELETE',
    pfad: string,
    daten?: unknown,
    zusatz?: Record<string, string>,
  ): Promise<Rohantwort> {
    const an = await serverAnmeldung(this.kasten);
    if (!an) throw new ServerFehler('unangemeldet', 'Dieses Gerät ist am Server nicht angemeldet.');
    const koerper =
      daten === undefined
        ? new Uint8Array(0)
        : daten instanceof Uint8Array
          ? (daten as Uint8Array<ArrayBuffer>)
          : UTF8.encode(JSON.stringify(daten));
    const typ = daten === undefined ? undefined : daten instanceof Uint8Array ? BYTES_TYP : JSON_TYP;
    const hash = await sha256Hex(koerper);
    const schluessel = (await eigeneSchluessel(this.kasten)).signieren.privateKey;
    for (let versuch = 0; ; versuch++) {
      const zaehler = await this.zaehlerZiehen();
      const einmal = neuerEinmalwert();
      const text = signaturText(methode, pfad, hash, zaehler, einmal);
      const roh = new Uint8Array(
        await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, schluessel, UTF8.encode(text)),
      );
      try {
        return await this.senden(
          methode,
          pfad,
          {
            ...(typ ? { 'Content-Type': typ } : {}),
            'X-Geraet': an.geraetId,
            'X-Zaehler': String(zaehler),
            'X-Einmalwert': einmal,
            'X-Signatur': base64url(roh), // raw r||s, which the server turns into DER itself
            ...(this.sitzungToken ? { 'X-Sitzung': this.sitzungToken } : {}),
            ...zusatz,
          },
          koerper,
        );
      } catch (e) {
        if (e instanceof ServerFehler && e.art === 'wiederholung' && versuch < 2) continue;
        throw e;
      }
    }
  }

  private zaehlerZiehen(): Promise<number> {
    const p = this.reihe.then(() => naechsterZaehler(this.kasten, this.jetzt()));
    this.reihe = p.catch(() => undefined);
    return p;
  }

  private async senden(
    methode: string,
    pfad: string,
    kopf: Record<string, string>,
    koerper: Uint8Array<ArrayBuffer>,
  ): Promise<Rohantwort> {
    let r: Response;
    try {
      r = await this.holer(this.adresse + pfad, {
        method: methode,
        headers: kopf,
        // a body-less request carries none (GET and HEAD must not)
        ...(koerper.length > 0 ? { body: koerper } : {}),
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
      });
    } catch {
      throw new ServerFehler('netz', 'Der Server ist nicht erreichbar.');
    }
    if (r.status >= 200 && r.status < 300) return { status: r.status, antwort: r };
    let rumpf: unknown;
    try {
      rumpf = methode === 'HEAD' ? undefined : await r.json();
    } catch {
      rumpf = undefined;
    }
    const b = fehlerBefund(r.status, rumpf, r.headers.get('Retry-After'));
    if (b.art === 'gesperrt') throw new Gesperrt();
    throw new ServerFehler(b.art, b.meldung, r.status, b.wartenS, b.code, rumpf);
  }
}

async function leseAntwort<T>(r: Rohantwort, leser: (v: unknown) => T): Promise<T> {
  let v: unknown;
  try {
    v = await r.antwort.json();
  } catch {
    throw new ServerFehler('antwort', 'Die Antwort des Servers ist nicht lesbar.', r.status);
  }
  try {
    return leser(v);
  } catch (e) {
    throw new ServerFehler(
      'antwort',
      `Die Antwort des Servers ist unerwartet: ${e instanceof Error ? e.message : String(e)}`,
      r.status,
    );
  }
}
