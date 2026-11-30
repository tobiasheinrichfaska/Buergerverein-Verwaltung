// The sync machine (#20a, `docs/ergebnisse/abgleich-verdrahtung.md`): connects the club's stock with the
// exchange server by TRANSACTIONS. Pure logic stays in `src/logic/abgleich/`; here are the store, the
// server and the clock.
//
//   stellen()    an action of the user becomes a signed transaction, is noted as pending and shows at once
//                in the local view (confirmed stock + pending, `sichtBerechnen`)
//   hochladen()  pending transactions go to the server in the order of their numbers: FIRST the content
//                blocks as documents, THEN the package (the signed head). A break leaves nothing wrong: the
//                same transaction gives byte-identical blocks and package, a repeat meets the server's
//                „same block, same number“ rule; numbers are given when the transaction is made, never at
//                upload, so no gaps arise
//   holen()      packages above the last receipt number are fetched, opened with the club key, checked
//                (signature of the device, check values of all parts) and applied in the server's order
//                (`eingaengeAnwenden`); a missing block stops the application at that place (it is not
//                applied later than others, the devices would drift apart) and is fetched again next time
//   abgleichen() sign of life (the lock's logic), hochladen, holen
//
// Every network step comes before the write: what is stored is always a consistent state — after a page of
// packages the confirmed state up to that receipt number (a prefix is a valid state), never half of one.
import type { Kasten } from '../ablage';
import { ausgangEingang, ausgangErgebnisse, ausgangLaden, ausgangVormerken } from '../ausgang';
import { eigeneSchluessel } from '../geraeteschluessel';
import {
  vollstandAblegen,
  vollstandHolenUndLaden,
  type Abgelegt,
  type VollstandServer,
} from '../vollstand';
import { sperrePruefen, ServerKontakt } from '../serverKontakt';
import { Gesperrt, ServerFehler, type ServerClient } from '../server/client';
import type { SperrZugang } from './sperrzugang';
import { serverAnmeldung } from '../server/zugang';
import { browserPacker } from '../vollstand';
import { RechnerDirekt, standardRechner, type Rechner } from '../arbeiter/rechner';
import { kastenQuelle, type StandQuelle } from './quelle';
import {
  epochenLaden,
  epocheSpeichern,
  vereinsZugangLaden,
  vereinsZugangSpeichern,
  vereinsZugangVerwerfen,
  neuerVereinsZugang,
  PLATZ_GRUENDUNG,
  type VereinsZugang,
} from './vereinsschluessel';
import {
  epochenKopf,
  epochePruefwert,
  epocheVorbereiten,
  neuesteEpoche,
  nurSchluesselTeile,
  ohneUmschlag,
  schluesselObjekteAnlegen,
  umschlaegeVorbereiten,
  umschlagInTeilen,
  umschlagOeffnen,
  umschlagVon,
  wechselNoetig,
  type EpochenSchluessel,
} from '../../logic/abgleich/epochen';
import { darfAktion } from '../../logic/rechte/aktionen';
import {
  anwendStandNeu,
  signaturSchluesselFuer,
  standPruefwert,
  vorgangEchtheit,
  type AnwendStand,
  type VorgangErgebnis,
} from '../../logic/abgleich/anwenden';
import {
  vorgangAusAktion,
  type FachErgebnis,
  type VorgangKontext,
} from '../../logic/abgleich/fachvorgang';
import { paketeFehlen, standFehltText, type GesehenerMarke } from '../../logic/abgleich/betrieb';
import {
  abweichendeAbgelehnt,
  beimServer,
  ungesendetZahl,
} from '../../logic/abgleich/ausgangsliste';
import type { Vorbereitet } from '../../logic/abgleich/rechnen';
import { geraetAnlegen, geraetNeuFreischalten } from '../../logic/rechte/geraeteVerwalten';
import { schwaerzenVorgang } from '../../logic/abgleich/fachvorgang';
import {
  auftragKennung,
  auftragLesen,
  auftragSignaturBytes,
  auftragText,
  kopieFuerAuftrag,
  rechteauszugAus,
  schwaerzungseintragLesen,
  standSchwaerzen,
  zieleAus,
  zieleVonEintrag,
  zielVon,
  type AuftragPaket,
  type Loeschauftrag,
  type Schwaerzungseintrag,
} from '../../logic/abgleich/schwaerzen';
import type { SchwaerzungAuftrag } from '../../logic/server/protokoll';
import {
  blockOeffnen,
  dokumentKennung,
  paketErzeugen,
  paketOeffnen,
  paketSignaturPruefen,
  vereinsschluesselAus,
  vereinsschluesselRoh,
  type PaketInhalt,
  type PaketOptionen,
} from '../../logic/abgleich/paket';
import { geraetSchluessel, geraetStatus } from '../../logic/rechte/vertrauen';
import {
  vorgangBlockEinsetzen,
  vorgangErzeugen,
  vorgangFehlendeBloecke,
  vorgangKennung,
  vorgangLesen,
  vorgangSchwaerzenNach,
  vorgangSignieren,
  vorgangTeile,
  vorgangText,
  type TeilInhalt,
  type Vorgang,
  type VorgangSignierer,
} from '../../logic/abgleich/vorgang';
import {
  markeErzeugen,
  markenPruefen,
  type Marke,
  type Packer,
} from '../../logic/abgleich/vollstand';
import { base64url } from '../../logic/echtheit/base64url';
import { kopplungsPruefcode } from '../../logic/abgleich/koppeln';
import type { PaketEintrag } from '../../logic/server/protokoll';
import { LEERER_BESTAND, type Bestand } from '../../logic/modell/typen';
import {
  PLATZ_VORSCHLAEGE,
  vorschlaegeErledigtLesen,
  type VorschlagAufnahme,
  type VorschlagEmpfaenger,
  type VorschlagSender,
} from './vorschlaege';
import {
  anwendStandVon,
  ausstehendBereinigen,
  ausstehendHinzufuegen,
  ausstehendVon,
  standMitAnwend,
  zusatzAus,
  type Sicht,
} from '../../logic/speicher/anwendstand';
import type { Vereinsstand } from '../../logic/speicher/vereinsstand';
import { heute, jetzt as zeitJetzt } from '../../logic/zeit';

/** What the machine needs from the server (a `ServerClient` has all of it). */
export type AbgleichServer = Pick<
  ServerClient,
  | 'paketeSenden'
  | 'paketeHolen'
  | 'dokumentLegen'
  | 'dokumentHolen'
  | 'dokumentDa'
  | 'lebenszeichen'
> &
  /** The full states of the server (needed for `vollstandSichern` and `beitreten`; a stand-in may lack them). */
  Partial<VollstandServer> &
  /** Z6: deletion orders and the rights extract (a stand-in may lack them). */
  Partial<Pick<ServerClient, 'rechteauszugSenden' | 'schwaerzungSignieren' | 'schwaerzungen'>>;

export class AbgleichFehler extends Error {}
/** The server has deleted packages this device still needs: it cannot go on from its stand. */
export class StandFehlt extends AbgleichFehler {}
/** This device has no stock yet (neither stored nor a club access): nothing to show, not a failure. */
export class KeinBestand extends AbgleichFehler {}
/**
 * ABG-9: the club's stock does not know this device yet (coupled, not entered by the inviting device): a
 * transaction now would be refused with „Gerät unbekannt“ without using its number, and every later one would
 * wait behind it for good.
 */
export class NichtAufgenommen extends AbgleichFehler {
  constructor() {
    super(
      'Dieses Gerät ist im Verein noch nicht aufgenommen. Bitte warten, bis das einladende Gerät es aufgenommen hat, dann erneut versuchen.',
    );
  }
}

export interface MaschinenOptionen {
  readonly kasten: Kasten;
  readonly server: AbgleichServer;
  /** Default: the device store. */
  readonly quelle?: StandQuelle;
  /** Default: the browser's deflate. */
  readonly packer?: Packer;
  /** The logged-in user's identifier (the author of new transactions). */
  readonly benutzer: () => string | undefined;
  readonly jetzt?: () => Date;
  /** Is the device lock judged (10 days without contact …)? A server block always wipes. Default true. */
  readonly sperreAktiv?: boolean;
  /** Fresh ids for new objects and changes (default `crypto.randomUUID`). */
  readonly neueKennung?: () => string;
  /** Packages fetched per request (default: the server's maximum). */
  readonly seitenGroesse?: number;
  /** Packets searched per window for full-state marks when a device joins (default 1500; tests use less). */
  readonly markenFenster?: number;
  /** Runs the heavy steps (worker or direct). Default: the page's (`standardRechner`), or direct with `packer`. */
  readonly rechner?: Rechner;
  /** The write lock (F′): packages and full states go with its mark; none held = nothing is sent. Default: no regime. */
  readonly sperre?: () => SperrZugang | undefined;
}

/** What a transaction builder returns (one or more transactions, in the order they must be sent). */
export interface Gestellt<R> {
  readonly vorgaenge: readonly Vorgang[];
  /** The local view after the action. */
  readonly bestand: Bestand;
  readonly ergebnis: R;
}

export const einzeln = <R>(f: FachErgebnis<R>): Gestellt<R> => ({
  vorgaenge: [f.vorgang],
  bestand: f.bestand,
  ergebnis: f.ergebnis,
});

export interface HochladenErgebnis {
  /** Transactions handed over now (new package or the same again). */
  readonly gesendet: number;
  /** Content blocks laid on the server now. */
  readonly bloecke: number;
}

export interface HolenErgebnis {
  /** Receipt numbers applied now (also the skipped unreadable ones). */
  readonly angewendet: number;
  readonly eingang: number;
  readonly ergebnisse: readonly VorgangErgebnis[];
  /** The receipt that waits for content blocks (it and everything after it wait). */
  readonly blockWartet?: { readonly eingang: number; readonly bloecke: readonly number[] };
  /** The receipt that waits for the key of a newer epoch (this device has no envelope for it yet). */
  readonly schluesselWartet?: { readonly eingang: number; readonly epochen: readonly number[] };
  /** Notes of the application state (forks, unreadable packages …). */
  readonly meldungen: readonly string[];
}

/** What `schluesselPflegen` did after a round (key change after a block). */
export interface SchluesselPflege {
  /** Epochs whose key this device took from its envelope now. */
  readonly aufgenommen: readonly number[];
  /** A new epoch made now (pending until the next upload). */
  readonly gewechselt?: number;
  /** Envelopes handed in for devices that had none. */
  readonly nachgereicht: number;
}

/** The state of the club key's epochs as this device sees it (page „Geräte“). */
export interface SchluesselStand {
  /** The newest epoch of the local view (0 = the founding key). */
  readonly neueste: number;
  /** The newest epoch whose key this device holds and the confirmed stock knows. */
  readonly eigene: number;
  /** A blocked device (or one of a blocked user) may still know the newest key. */
  readonly wechselNoetig: boolean;
  /** Admitted devices without an envelope for the newest epoch. */
  readonly ohneUmschlag: number;
  /** May the logged-in user change the key (write right of the page „Geräte“)? */
  readonly darf: boolean;
}

export type AbgleichErgebnis =
  | { readonly art: 'gesperrt' }
  | {
      readonly art: 'ok';
      readonly hochgeladen: HochladenErgebnis;
      readonly geholt: HolenErgebnis;
    };

const PLATZ_BLOCK = (kennung: string) => `abgleich:block:${kennung}`;
/** Z6: the list of applied redactions (heads only, no content), re-applied after a join from a full state. */
export const PLATZ_SCHWAERZUNGEN = 'abgleich:schwaerzungen';
/** Z6: the hash of the rights extract last sent (sent again only when it changed). */
const PLATZ_RECHTEAUSZUG = 'abgleich:rechteauszug';
/** Z6: orders whose follow-up (block copies gone, check mark) this device did already. */
const PLATZ_NACH_SCHWAERZUNG = 'abgleich:schwaerzung:erledigt';
/** The valid marks (`vollstand-marke`) seen in the protocol, newest last; public values only. */
export const PLATZ_MARKEN = 'abgleich:marken';
const MARKEN_BEHALTEN = 200;
const SERVER_BLOCK_NICHT_DA: ReadonlySet<string> = new Set(['nicht-gefunden']);

/** An empty record for a club that starts without any import. */
export function leererVereinsstand(am: string = zeitJetzt()): Vereinsstand {
  return {
    datei: '(neuer Verein)',
    sicherungAm: am,
    uebernommenAm: am,
    abbildung: { bestand: LEERER_BESTAND, pruefprotokoll: [], vergleich: {} },
  };
}

/** How many packets of the protocol's end are searched for full-state marks in one window. */
const FENSTER = 1500;

export class Maschine {
  readonly kasten: Kasten;
  private readonly server: AbgleichServer;
  private readonly quelle: StandQuelle;
  private readonly packer: Packer;
  private readonly benutzer: () => string | undefined;
  private readonly uhr: () => Date;
  private readonly sperreAktiv: boolean;
  private readonly neueKennung: () => string;
  private readonly seite: number;
  private readonly markenFenster: number;
  private readonly rechner: Rechner;
  private readonly sperre: () => SperrZugang | undefined;
  private reihe: Promise<unknown> = Promise.resolve();
  private hochladenLaeuft: Promise<HochladenErgebnis> | undefined;
  private readonly hoerer = new Set<() => void>();
  private readonly lokalHoerer = new Set<() => void>();

  constructor(o: MaschinenOptionen) {
    this.kasten = o.kasten;
    this.server = o.server;
    this.packer = o.packer ?? browserPacker;
    this.benutzer = o.benutzer;
    this.uhr = o.jetzt ?? (() => new Date());
    this.sperreAktiv = o.sperreAktiv ?? true;
    this.neueKennung = o.neueKennung ?? (() => crypto.randomUUID());
    this.seite = o.seitenGroesse ?? 500;
    this.markenFenster = o.markenFenster ?? FENSTER;
    this.sperre = o.sperre ?? (() => undefined);
    // an own packer cannot cross to a worker: compute directly then
    this.rechner = o.rechner ?? (o.packer ? new RechnerDirekt(o.packer) : standardRechner());
    // the stored stock is read in the worker too (re-checking its pending transactions is the bulk of it)
    this.quelle =
      o.quelle ??
      kastenQuelle(o.kasten, (kopf, texte) =>
        this.rechner.ausfuehren('standLesen', { kopf, texte: [...texte] }),
      );
  }

  /** Changes of the stock record run one after the other (an action, a take-over of packages). */
  private nacheinander<T>(f: () => Promise<T>): Promise<T> {
    const p = this.reihe.then(f, f);
    this.reihe = p.catch(() => undefined);
    return p;
  }

  // ---------------------------------------------------------------- identity

  /** Is this device set up for the server: enrolled and holding the club key? */
  async eingerichtet(): Promise<boolean> {
    await this.nacheinander(() => this.gruendungAufraeumen());
    return (
      (await serverAnmeldung(this.kasten)) !== undefined &&
      (await vereinsZugangLaden(this.kasten)) !== undefined
    );
  }

  /**
   * ABG-8: a founding that stopped between writing the club access and writing the stock leaves a club
   * access without a genesis. When the stock holds no pending transaction of the noted club, the access is
   * discarded and the device is back where it was before (its old stock was never replaced). Runs inside
   * `nacheinander`, so a founding in progress in this tab is never mistaken for a broken one.
   */
  private async gruendungAufraeumen(): Promise<void> {
    const verein = await this.kasten.get(PLATZ_GRUENDUNG);
    if (typeof verein !== 'string') return;
    const s = await this.quelle.lesen();
    const geschrieben = s !== undefined && ausstehendVon(s).some((v) => v.kopf.verein === verein);
    if (!geschrieben && (await vereinsZugangLaden(this.kasten))?.verein === verein)
      await vereinsZugangVerwerfen(this.kasten);
    await this.kasten.del(PLATZ_GRUENDUNG);
  }

  private async identitaet(): Promise<{
    geraet: string;
    zugang: VereinsZugang;
    signierer: VorgangSignierer;
  }> {
    const an = await serverAnmeldung(this.kasten);
    if (!an) throw new AbgleichFehler('Dieses Gerät ist am Server nicht angemeldet.');
    const zugang = await vereinsZugangLaden(this.kasten);
    if (!zugang) throw new AbgleichFehler('Dieses Gerät hat den Vereinsschlüssel noch nicht.');
    return { geraet: an.geraetId, zugang, signierer: await this.signierer() };
  }

  private async signierer(): Promise<VorgangSignierer> {
    const privat = (await eigeneSchluessel(this.kasten)).signieren.privateKey;
    return {
      signieren: async (bytes) =>
        base64url(
          new Uint8Array(
            await crypto.subtle.sign(
              { name: 'ECDSA', hash: 'SHA-256' },
              privat,
              bytes as BufferSource,
            ),
          ),
        ),
    };
  }

  // ------------------------------------------------------------ key epochs

  /** The keys of every epoch this device holds, newest first (epoch 0 = the founding key, last). */
  private async epochen(): Promise<EpochenSchluessel[]> {
    const e = await epochenLaden(this.kasten);
    if (!e) throw new AbgleichFehler('Dieses Gerät hat den Vereinsschlüssel noch nicht.');
    return e;
  }

  /**
   * The key new packages are sealed with: the newest epoch whose head the CONFIRMED stock holds with the same
   * check value (a key whose epoch is not confirmed yet could be the key of a refused key change).
   */
  private static versiegelnMit(
    b: Bestand,
    epochen: readonly EpochenSchluessel[],
  ): EpochenSchluessel {
    for (const e of epochen)
      if (e.epoche === 0 || epochenKopf(b, e.epoche)?.pruefwert === e.pruefwert) return e;
    const gruendung = epochen[epochen.length - 1];
    if (!gruendung) throw new AbgleichFehler('Dieses Gerät hat den Vereinsschlüssel noch nicht.');
    return gruendung;
  }

  /** The derived keys of every epoch held, newest first. */
  private async oeffner(): Promise<{ epoche: number; opt: Omit<PaketOptionen, 'signierer'> }[]> {
    const { verein } = (await vereinsZugangLaden(this.kasten)) ?? {};
    if (verein === undefined)
      throw new AbgleichFehler('Dieses Gerät hat den Vereinsschlüssel noch nicht.');
    const aus: { epoche: number; opt: Omit<PaketOptionen, 'signierer'> }[] = [];
    for (const e of await this.epochen())
      aus.push({
        epoche: e.epoche,
        opt: { verein, schluessel: await vereinsschluesselAus(e.roh), packer: this.packer },
      });
    return aus;
  }

  /** Opens a package with the first epoch's key that fits; throws when none does. */
  private static async paketOeffnenEpochen(
    bytes: Uint8Array,
    oeffner: readonly { epoche: number; opt: Omit<PaketOptionen, 'signierer'> }[],
  ): Promise<{ inhalt: PaketInhalt; epoche: number; opt: Omit<PaketOptionen, 'signierer'> }> {
    let fehler: unknown = new AbgleichFehler('Kein Vereinsschlüssel');
    for (const o of oeffner) {
      try {
        return { inhalt: await paketOeffnen(bytes, o.opt), epoche: o.epoche, opt: o.opt };
      } catch (e) {
        fehler = e;
      }
    }
    throw fehler;
  }

  /**
   * Takes the keys of newer epochs from this device's envelopes in the CONFIRMED stock (opened with its own
   * key-agreement key, checked against the epoch's check value). Returns the epochs taken now.
   */
  async epochenAufnehmen(record?: Vereinsstand): Promise<number[]> {
    const zugang = await vereinsZugangLaden(this.kasten);
    const an = await serverAnmeldung(this.kasten);
    if (!zugang || !an) return [];
    const b = anwendStandVon(record ?? (await this.laden())).bestand;
    if (neuesteEpoche(b) === 0) return [];
    const gehalten = new Map((await this.epochen()).map((e) => [e.epoche, e.pruefwert]));
    const neu: number[] = [];
    let privat: CryptoKey | undefined;
    for (let n = 1; n <= neuesteEpoche(b); n++) {
      const kopf = epochenKopf(b, n);
      if (!kopf || gehalten.get(n) === kopf.pruefwert) continue;
      const u = umschlagVon(b, n, an.geraetId);
      if (!u) continue;
      privat ??= (await eigeneSchluessel(this.kasten)).tauschen.privateKey;
      const roh = await umschlagOeffnen(u, privat, {
        verein: zugang.verein,
        epoche: n,
        geraet: an.geraetId,
      });
      if (!roh || epochePruefwert(zugang.verein, n, roh) !== kopf.pruefwert) continue;
      await epocheSpeichern(this.kasten, { epoche: n, roh, pruefwert: kopf.pruefwert });
      neu.push(n);
    }
    return neu;
  }

  /**
   * A package waits for the key of an epoch: the envelope for this device may come LATER in the server order
   * (handed in after this device joined). The packages after the waiting place that this device can open are
   * searched for it; a key found there counts only when it fits the check value of the epoch's head in the
   * confirmed stock (the check value authenticates it, whoever handed it in). Returns the keys taken.
   */
  private async vorausSuchen(ab: number, fehlen: readonly number[]): Promise<number> {
    const zugang = await vereinsZugangLaden(this.kasten);
    const an = await serverAnmeldung(this.kasten);
    if (!zugang || !an) return 0;
    const b = anwendStandVon(await this.laden()).bestand;
    const offen = new Set(fehlen);
    const oeffner = await this.oeffner();
    let privat: CryptoKey | undefined;
    let gefunden = 0;
    let seit = ab - 1;
    for (let seiten = 0; seiten < 20 && offen.size > 0; seiten++) {
      const liste = await this.server.paketeHolen(seit, this.seite);
      for (const p of liste.pakete) {
        let teile: (TeilInhalt | null)[];
        try {
          const { inhalt } = await Maschine.paketOeffnenEpochen(p.block, oeffner);
          if (inhalt.bloecke.length > 0) continue; // a key change is small, never in blocks
          teile = vorgangTeile(vorgangLesen(inhalt.kopfText)).map((t) => t?.inhalt ?? null);
        } catch {
          continue;
        }
        if (!nurSchluesselTeile(teile)) continue;
        for (const n of [...offen]) {
          const u = umschlagInTeilen(teile, n, an.geraetId);
          const kopf = epochenKopf(b, n);
          if (!u || !kopf) continue;
          privat ??= (await eigeneSchluessel(this.kasten)).tauschen.privateKey;
          const roh = await umschlagOeffnen(u, privat, {
            verein: zugang.verein,
            epoche: n,
            geraet: an.geraetId,
          });
          if (!roh || epochePruefwert(zugang.verein, n, roh) !== kopf.pruefwert) continue;
          await epocheSpeichern(this.kasten, { epoche: n, roh, pruefwert: kopf.pruefwert });
          offen.delete(n);
          gefunden++;
        }
      }
      if (!liste.mehr || liste.pakete.length === 0) break;
      seit = liste.letzte;
    }
    return gefunden;
  }

  /** Where the club key's epochs stand on this device (for the page „Geräte“). */
  async schluesselStand(): Promise<SchluesselStand> {
    const record = await this.laden();
    const bestaetigt = anwendStandVon(record).bestand;
    const sicht = (await this.ansicht(record)).bestand;
    const benutzer = this.benutzer();
    return {
      neueste: neuesteEpoche(sicht),
      eigene: Maschine.versiegelnMit(bestaetigt, await this.epochen()).epoche,
      wechselNoetig: wechselNoetig(sicht),
      ohneUmschlag: ohneUmschlag(sicht).length,
      darf:
        benutzer !== undefined && darfAktion(sicht, benutzer, 'geraet-sperren', heute(this.uhr())),
    };
  }

  /**
   * The key change after a block: a new random key (the next epoch) as a transaction of its own, with an
   * envelope for every admitted device (this one too) and none for blocked ones. The transaction is sealed
   * with the founding key (it holds no member data; every device can read its envelope); packages are
   * sealed with the new key once the change is confirmed here. `undefined` when the local view needs no change (`immer` changes
   * anyway).
   */
  async schluesselWechseln(o: { readonly immer?: boolean } = {}): Promise<number | undefined> {
    let epoche: number | undefined;
    await this.stellen(async (ctx, ansicht) => {
      if (!o.immer && !wechselNoetig(ansicht))
        return { vorgaenge: [], bestand: ansicht, ergebnis: undefined };
      if (!darfAktion(ansicht, ctx.benutzer, 'geraet-sperren', heute(this.uhr())))
        throw new AbgleichFehler(
          'Den Vereinsschlüssel wechseln darf nur, wer auf der Seite „Geräte“ schreiben darf.',
        );
      const roh = vereinsschluesselRoh();
      const v = await epocheVorbereiten(ansicht, { verein: ctx.verein, roh });
      epoche = v.epoche;
      const f = await vorgangAusAktion(
        ctx,
        ansicht,
        (b) => schluesselObjekteAnlegen(b, v.objekte),
        { seite: 'geraete', atomar: true },
      );
      return einzeln(f);
    }, 'Vereinsschlüssel gewechselt (nach einer Sperre)');
    return epoche;
  }

  /**
   * After a round: take the keys of new epochs, make a key change when a blocked device may know the newest
   * key, and hand in envelopes for admitted devices without one (both only with the right of the page
   * „Geräte“ and with the newest key). Concurrent changes by two devices are decided by the server order
   * (the later one is refused as a whole).
   */
  async schluesselPflegen(): Promise<SchluesselPflege> {
    const record = await this.laden();
    const aufgenommen = await this.epochenAufnehmen(record);
    const benutzer = this.benutzer();
    if (benutzer === undefined) return { aufgenommen, nachgereicht: 0 };
    const bestaetigt = anwendStandVon(record).bestand;
    // the view only when there are own pending transactions (an own block may be among them)
    const sicht =
      ausstehendVon(record).length === 0 ? bestaetigt : (await this.ansicht(record)).bestand;
    if (neuesteEpoche(sicht) === 0 && !wechselNoetig(sicht))
      return { aufgenommen, nachgereicht: 0 };
    // a device the club does not know yet writes nothing (ABG-9)
    const geraet = await this.geraetKennung();
    if (geraet === undefined || geraetStatus(sicht, geraet) === 'unbekannt')
      return { aufgenommen, nachgereicht: 0 };
    if (!darfAktion(sicht, benutzer, 'geraet-sperren', heute(this.uhr())))
      return { aufgenommen, nachgereicht: 0 };
    if (wechselNoetig(sicht)) {
      const gewechselt = await this.schluesselWechseln();
      return { aufgenommen, nachgereicht: 0, ...(gewechselt !== undefined ? { gewechselt } : {}) };
    }
    const n = neuesteEpoche(sicht);
    if (n === 0 || ohneUmschlag(sicht).length === 0) return { aufgenommen, nachgereicht: 0 };
    // only a device that holds the newest key with the confirmed head can hand it on
    const eigen = Maschine.versiegelnMit(bestaetigt, await this.epochen());
    if (eigen.epoche !== n) return { aufgenommen, nachgereicht: 0 };
    let nachgereicht = 0;
    await this.stellen(async (ctx, ansicht) => {
      if (neuesteEpoche(ansicht) !== n)
        return { vorgaenge: [], bestand: ansicht, ergebnis: undefined };
      const objekte = await umschlaegeVorbereiten(ansicht, { verein: ctx.verein, roh: eigen.roh });
      nachgereicht = objekte.length;
      if (objekte.length === 0) return { vorgaenge: [], bestand: ansicht, ergebnis: undefined };
      const f = await vorgangAusAktion(ctx, ansicht, (b) => schluesselObjekteAnlegen(b, objekte), {
        seite: 'geraete',
        atomar: true,
      });
      return einzeln(f);
    }, `Vereinsschlüssel (Epoche ${n}) an weitere Geräte`);
    return { aufgenommen, nachgereicht };
  }

  /** The stock record; a device that joined by coupling starts with an empty one. */
  private async laden(): Promise<Vereinsstand> {
    const s = await this.quelle.lesen();
    if (s) return s;
    if ((await vereinsZugangLaden(this.kasten)) !== undefined)
      return leererVereinsstand(zeitJetzt(this.uhr()));
    throw new KeinBestand('Auf diesem Gerät gibt es noch keinen Bestand.');
  }

  // ----------------------------------------------------------- the local view

  /** The local view: confirmed stock with the pending own transactions on top. */
  async sicht(): Promise<Sicht> {
    const s = await this.laden();
    return this.ansicht(s);
  }

  /** The view of a stock record; with pending transactions it is computed in the worker. */
  private ansicht(s: Vereinsstand): Promise<Sicht> {
    return this.rechner.ausfuehren('sicht', {
      stand: anwendStandVon(s),
      ausstehend: ausstehendVon(s),
      tag: heute(this.uhr()),
    });
  }

  /** Called after every change of the stock record (an action, packages taken in, founding). */
  beobachten(f: () => void): () => void {
    this.hoerer.add(f);
    return () => void this.hoerer.delete(f);
  }

  private melden(): void {
    for (const f of [...this.hoerer]) f();
  }

  /** Called after an action of THIS device was written (not after packages were taken in): time to send. */
  lokalBeobachten(f: () => void): () => void {
    this.lokalHoerer.add(f);
    return () => void this.lokalHoerer.delete(f);
  }

  private lokalMelden(): void {
    for (const f of [...this.lokalHoerer]) f();
  }

  /** The id this device has in the club's transactions (the id at the server), `undefined` before enrolment. */
  async geraetKennung(): Promise<string | undefined> {
    return (await serverAnmeldung(this.kasten))?.geraetId;
  }

  /** The club's id, `undefined` before founding or coupling. */
  async vereinsKennung(): Promise<string | undefined> {
    return (await vereinsZugangLaden(this.kasten))?.verein;
  }

  /** The record the pages show: the confirmed stock with the pending own transactions on top. */
  async anzeige(): Promise<Vereinsstand> {
    const record = await this.laden();
    if (ausstehendVon(record).length === 0) return record;
    const sicht = await this.ansicht(record);
    return { ...record, abbildung: { ...record.abbildung, bestand: sicht.bestand } };
  }

  /** The stock the club has confirmed (without the own pending transactions), and how many are pending. */
  async bestaetigt(): Promise<{ readonly bestand: Bestand; readonly ausstehend: number }> {
    const s = await this.laden();
    return { bestand: anwendStandVon(s).bestand, ausstehend: ausstehendVon(s).length };
  }

  /** Where this device stands: last receipt number, own pending transactions, notes. */
  async status(): Promise<{
    eingang: number;
    ausstehend: number;
    /** R4-1: of these, the ones the server has not taken yet (no receipt number). */
    ungesendet: number;
    meldungen: readonly string[];
  }> {
    const s = await this.laden();
    const a = anwendStandVon(s);
    const ausstehend = ausstehendVon(s);
    return {
      eingang: a.eingang,
      ausstehend: ausstehend.length,
      ungesendet: ungesendetZahl(ausstehend, await ausgangLaden(this.kasten)),
      meldungen: a.meldungen,
    };
  }

  // ----------------------------------------------------------------- founding

  /**
   * Founds the club from the stock this device holds (the SPG take-over as the founding change, decision 9):
   * makes the club key and the club's id, builds the genesis transaction with the whole stock (content
   * blocks when large) and notes it as pending; the confirmed stock starts empty and the view shows the
   * stock again at once. `hochladen` sends it. Once only.
   */
  async gruenden(o: {
    readonly benutzer: { readonly kennung: string; readonly name: string };
    readonly geraetename?: string;
    /** Used when the device holds no stock record yet (a club that starts empty). */
    readonly leer?: boolean;
    /** Parts per founding transaction (default 19 000; the limit of one transaction is 20 000). */
    readonly teileJeVorgang?: number;
  }): Promise<{ verein: string; vorgang: Vorgang }> {
    return this.nacheinander(async () => {
      const an = await serverAnmeldung(this.kasten);
      if (!an) throw new AbgleichFehler('Dieses Gerät ist am Server nicht angemeldet.');
      await this.gruendungAufraeumen();
      if ((await vereinsZugangLaden(this.kasten)) !== undefined)
        throw new AbgleichFehler('Dieses Gerät gehört schon zu einem Verein.');
      let stand = await this.quelle.lesen();
      if (!stand) {
        if (!o.leer) throw new AbgleichFehler('Auf diesem Gerät gibt es noch keinen Bestand.');
        stand = leererVereinsstand(zeitJetzt(this.uhr()));
      }
      if (stand.anwend !== undefined && stand.anwend.eingang > 0)
        throw new AbgleichFehler('Der Bestand ist schon mit einem Verein abgeglichen.');
      const eigene = await eigeneSchluessel(this.kasten);
      const punkt = async (k: CryptoKey) =>
        base64url(new Uint8Array(await crypto.subtle.exportKey('raw', k)));
      const { verein, roh } = neuerVereinsZugang();
      const am = zeitJetzt(this.uhr());
      // the heavy part (split the stock, check values of every part, blocks) runs in the worker; the
      // signature of each head is made here (the signing key stays on the main thread)
      const signierer = await this.signierer();
      const vorgaenge = await this.rechner.ausfuehren(
        'gruendung',
        {
          bestand: stand.abbildung.bestand,
          verein,
          geraet: an.geraetId,
          benutzer: o.benutzer,
          geraetDaten: {
            kennung: an.geraetId,
            name: o.geraetename ?? 'Dieses Gerät',
            signaturSchluessel: await punkt(eigene.signieren.publicKey),
            tauschSchluessel: await punkt(eigene.tauschen.publicKey),
            pruefcode: await kopplungsPruefcode({
              geraetId: an.geraetId,
              name: o.geraetename ?? 'Dieses Gerät',
              signaturSchluessel: await punkt(eigene.signieren.publicKey),
              tauschSchluessel: await punkt(eigene.tauschen.publicKey),
              verein,
            }),
          },
          am,
          ...(o.teileJeVorgang !== undefined ? { teileJeVorgang: o.teileJeVorgang } : {}),
        },
        { signieren: signierer.signieren },
      );
      // the confirmed stock starts empty: the genesis brings the stock to every device, this one included
      const leer = anwendStandNeu(LEERER_BESTAND);
      let neu: Vereinsstand = {
        ...stand,
        abbildung: { ...stand.abbildung, bestand: LEERER_BESTAND },
        anwend: zusatzAus(leer, []),
      };
      for (const v of vorgaenge) neu = ausstehendHinzufuegen(neu, v);
      // ABG-8: the mark first, so a stop between the two writes is recognised on the next start
      await this.kasten.put(PLATZ_GRUENDUNG, verein);
      await vereinsZugangSpeichern(this.kasten, verein, roh);
      await this.quelle.schreiben(neu);
      await this.kasten.del(PLATZ_GRUENDUNG);
      this.melden();
      this.lokalMelden();
      for (const [i, v] of vorgaenge.entries())
        await ausgangVormerken(
          this.kasten,
          v,
          vorgaenge.length === 1
            ? 'Gründung des Vereins'
            : `Gründung des Vereins (Teil ${i + 1} von ${vorgaenge.length})`,
        );
      const v = vorgaenge[0] as Vorgang;
      return { verein, vorgang: v };
    });
  }

  // ----------------------------------------------------------------- an action

  /**
   * An action of the user: `bau` gets the context (device, next number, basis) and the local view and
   * returns the unsigned transactions (a `fachvorgang` helper). They are signed, noted as pending and shown
   * at once. Throws what `bau` throws (nothing is noted then).
   */
  async stellen<R>(
    bau: (ctx: VorgangKontext, ansicht: Bestand, neu: () => string) => Promise<Gestellt<R>>,
    beschreibung: string,
  ): Promise<Gestellt<R>> {
    return this.nacheinander(async () => {
      const { geraet, zugang, signierer } = await this.identitaet();
      const benutzer = this.benutzer();
      if (benutzer === undefined) throw new AbgleichFehler('Es ist niemand angemeldet.');
      const stand = await this.laden();
      const a = anwendStandVon(stand);
      const ausstehend = ausstehendVon(stand);
      const sicht = (await this.ansicht(stand)).bestand;
      // the view: a founding device knows itself through its pending genesis
      if (geraetStatus(sicht, geraet) === 'unbekannt') throw new NichtAufgenommen();
      const nr =
        Math.max(a.geraete.get(geraet)?.letzteNr ?? 0, ...ausstehend.map((v) => v.kopf.nr)) + 1;
      const ctx: VorgangKontext = {
        verein: zugang.verein,
        geraet,
        nr,
        basis: a.eingang,
        basisKette: a.kette,
        benutzer,
        geraetezeit: zeitJetzt(this.uhr()),
      };
      const r = await bau(ctx, sicht, this.neueKennung);
      // nothing to do (a builder may find so, e.g. no key change needed): nothing is written or noted
      if (r.vorgaenge.length === 0) return r;
      let neu = stand;
      const signiert: Vorgang[] = [];
      for (const v of r.vorgaenge) {
        const s = await vorgangSignieren(v, signierer);
        signiert.push(s);
        neu = ausstehendHinzufuegen(neu, s);
      }
      await this.quelle.schreiben(neu);
      this.melden();
      this.lokalMelden();
      for (const s of signiert) await ausgangVormerken(this.kasten, s, beschreibung);
      return { ...r, vorgaenge: signiert };
    });
  }

  // ----------------------------------------------------------------- uploading

  /**
   * Sends the pending transactions in the order of their numbers. Per transaction: the content blocks first
   * (a document each, only when the server does not hold it yet), then the package. The first failure stops
   * the run; what is sent stays sent, the rest is sent next time. One run at a time.
   */
  hochladen(): Promise<HochladenErgebnis> {
    this.hochladenLaeuft ??= this.hochladenInnen().finally(() => {
      this.hochladenLaeuft = undefined;
    });
    return this.hochladenLaeuft;
  }

  private async hochladenInnen(): Promise<HochladenErgebnis> {
    const { zugang, signierer } = await this.identitaet();
    const stand = await this.laden();
    // the newest epoch the confirmed stock knows (a key change of this device counts once it is confirmed)
    const epochen = await this.epochen();
    const roh = Maschine.versiegelnMit(anwendStandVon(stand).bestand, epochen).roh;
    const gruendungsSchluessel = (epochen[epochen.length - 1] as EpochenSchluessel).roh;
    const bekannt = new Set(
      (await ausgangLaden(this.kasten))
        .filter((e) => e.ausgang.art === 'gesendet' && e.ausgang.eingang !== undefined)
        .map((e) => e.kennung),
    );
    let gesendet = 0;
    let bloecke = 0;
    const liste = [...ausstehendVon(stand)].sort((x, y) => x.kopf.nr - y.kopf.nr);
    for (const v of liste) {
      const kennung = vorgangKennung(v.kopf);
      if (bekannt.has(kennung)) continue;
      // write lock regime: without the lock's mark nothing is sent, the packages wait in the outbox
      const sperre = this.sperre();
      const regime = sperre?.aktiv() === true;
      if (regime && sperre?.marke() === undefined) break;
      // packing and sealing run in the worker; the package signature is made here
      // a key change (only objects of a key epoch) goes under the founding key: readable for every device
      // of the club, also one that lacks a newer key; its envelopes open only for their devices
      const mit = nurSchluesselTeile(vorgangTeile(v).map((t) => t?.inhalt ?? null))
        ? gruendungsSchluessel
        : roh;
      const p = await this.rechner.ausfuehren(
        'paket',
        { vorgang: v, verein: zugang.verein, vereinsschluessel: mit },
        { signieren: signierer.signieren },
      );
      for (const b of p.bloecke) {
        if (await this.server.dokumentDa(b.kennung)) continue;
        await this.server.dokumentLegen(b.kennung, new Uint8Array(b.bytes));
        bloecke++;
      }
      let r;
      try {
        r = await this.server.paketeSenden(
          p.bytes,
          p.signatur,
          regime ? sperre?.marke() : undefined,
        );
      } catch (e) {
        // the lock is gone: the package stays in the outbox (a draft), the service is told; not a failure of the round
        if (
          regime &&
          e instanceof ServerFehler &&
          (e.art === 'sperre' || e.art === 'sperre-verloren' || e.art === 'keine-sitzung')
        ) {
          sperre?.abgelehnt(e.art);
          break;
        }
        throw e;
      }
      await ausgangEingang(this.kasten, kennung, r.nr);
      gesendet++;
    }
    return { gesendet, bloecke };
  }

  // ---------------------------------------------------------------- downloading

  /** Fetches and applies what the server holds above the last receipt number. */
  async holen(): Promise<HolenErgebnis> {
    const zugang = await vereinsZugangLaden(this.kasten);
    if (!zugang) throw new AbgleichFehler('Dieses Gerät hat den Vereinsschlüssel noch nicht.');
    let seit = anwendStandVon(await this.laden()).eingang;
    const ergebnisse: VorgangErgebnis[] = [];
    let angewendet = 0;
    let blockWartet: HolenErgebnis['blockWartet'];
    let schluesselWartet: HolenErgebnis['schluesselWartet'];
    for (;;) {
      const liste = await this.server.paketeHolen(seit, this.seite);
      if (paketeFehlen(seit, liste)) throw new StandFehlt(standFehltText(seit, liste.hoechste));
      if (liste.pakete.length === 0) break;
      const vorbereitet = await this.vorbereiten(liste.pakete, zugang);
      const r = await this.nacheinander(() => this.einarbeiten(vorbereitet, zugang));
      ergebnisse.push(...r.ergebnisse);
      angewendet += r.angewendet;
      if (r.blockWartet) {
        blockWartet = r.blockWartet;
        break;
      }
      if (r.schluesselWartet) {
        // a package of a newer epoch: the envelope of this device is in the stock now (or not yet): take
        // it and fetch again from the waiting place; without it, wait (nothing after it applies)
        if (
          (await this.epochenAufnehmen()).length > 0 ||
          (await this.vorausSuchen(r.schluesselWartet.eingang, r.schluesselWartet.epochen)) > 0
        ) {
          seit = anwendStandVon(await this.laden()).eingang;
          continue;
        }
        schluesselWartet = r.schluesselWartet;
        break;
      }
      if (!liste.mehr) break;
      seit = liste.letzte;
    }
    const stand = anwendStandVon(await this.laden());
    return {
      angewendet,
      eingang: stand.eingang,
      ergebnisse,
      ...(blockWartet !== undefined ? { blockWartet } : {}),
      ...(schluesselWartet !== undefined ? { schluesselWartet } : {}),
      meldungen: schluesselWartet
        ? [
            ...stand.meldungen,
            `Eingang ${schluesselWartet.eingang} wartet auf den Vereinsschlüssel der Epoche ${schluesselWartet.epochen.join(', ')}: dieses Gerät hat dafür noch keinen Umschlag (ein Gerät mit dem Recht „Geräte“ reicht ihn beim nächsten Abgleich nach).`,
          ]
        : stand.meldungen,
    };
  }

  /** Opens the packages and brings in their blocks (no state read or written here); runs in the worker. */
  private async vorbereiten(
    pakete: readonly PaketEintrag[],
    zugang: VereinsZugang,
  ): Promise<Vorbereitet[]> {
    const epochen = await this.epochen();
    return this.rechner.ausfuehren(
      'vorbereiten',
      {
        pakete,
        verein: zugang.verein,
        vereinsschluessel: (epochen[epochen.length - 1] as EpochenSchluessel).roh,
        epochen: epochen.map((e) => ({ epoche: e.epoche, roh: e.roh })),
      },
      { block: (kennung) => this.blockBeschaffen(kennung) },
    );
  }

  /** A block from the local copy or the server; `undefined` when the server does not hold it (yet). */
  private async blockBeschaffen(kennung: string): Promise<Uint8Array | undefined> {
    const da = await this.kasten.get(PLATZ_BLOCK(kennung));
    if (da instanceof Uint8Array && dokumentKennung(da) === kennung) return da;
    try {
      const bytes = await this.server.dokumentHolen(kennung);
      if (dokumentKennung(bytes) !== kennung)
        throw new ServerFehler('antwort', 'Der Server lieferte zu einer Kennung andere Bytes.');
      await this.kasten.put(PLATZ_BLOCK(kennung), bytes);
      return bytes;
    } catch (e) {
      if (e instanceof ServerFehler && SERVER_BLOCK_NICHT_DA.has(e.art)) return undefined;
      throw e;
    }
  }

  /** Applies the prepared packages at their places and stores the result (one consistent state). */
  private async einarbeiten(
    pakete: readonly Vorbereitet[],
    zugang: VereinsZugang,
  ): Promise<{
    angewendet: number;
    ergebnisse: readonly VorgangErgebnis[];
    blockWartet?: { eingang: number; bloecke: readonly number[] };
    schluesselWartet?: { eingang: number; epochen: readonly number[] };
  }> {
    const stand = await this.laden();
    const epochen = (await this.epochen()).map((e) => ({
      epoche: e.epoche,
      pruefwert: e.pruefwert,
    }));
    let ausstehend = ausstehendVon(stand);
    // the heavy part (checks and application) runs in the worker; the state is written here, afterwards,
    // inside the same queue slot: no other write can overtake it
    const r = await this.rechner.ausfuehren('anwenden', {
      stand: anwendStandVon(stand),
      pakete,
      verein: zugang.verein,
      epochen,
    });
    if (r.schluesselFalsch)
      throw new AbgleichFehler(
        'Der Vereinsschlüssel dieses Geräts passt nicht zu den Paketen des Servers.',
      );
    const a: AnwendStand = r.stand;
    const { ergebnisse, angewendet, blockWartet, schluesselWartet } = r;
    const warten = {
      ...(blockWartet ? { blockWartet } : {}),
      ...(schluesselWartet ? { schluesselWartet } : {}),
    };
    const neueMarken: GesehenerMarke[] = [...r.neueMarken];
    const schwaerzungenNeu: readonly Schwaerzungseintrag[] = r.schwaerzungenNeu;
    if (angewendet === 0) return { angewendet, ergebnisse, ...warten };
    // Z6: own pending transactions with the old content lose it too (they keep head and signature: their
    // numbers stay gapless; applied after the redaction they are rejected)
    for (const e of schwaerzungenNeu) {
      const ziel = zielVon(zieleVonEintrag(e));
      ausstehend = ausstehend.map((x) => vorgangSchwaerzenNach(x, ziel, e.kennung) ?? x);
    }
    if (schwaerzungenNeu.length > 0) await this.schwaerzungenMerken(schwaerzungenNeu);
    // outcomes first (a repeat after a break is harmless: a final outcome stays), then the state
    // ABG-10: an own pending one the server holds with another content is dropped below: say so
    const { abweichend } = ausstehendBereinigen(a, ausstehend);
    await ausgangErgebnisse(this.kasten, abweichendeAbgelehnt(ergebnisse, abweichend));
    await this.quelle.schreiben(standMitAnwend(stand, a, ausstehend));
    if (neueMarken.length > 0) await this.markenMerken(neueMarken);
    this.melden();
    // the local copies of the blocks of applied transactions are no longer needed
    for (const p of pakete)
      if (p.eingang <= a.eingang)
        for (const k of p.bloecke ?? []) await this.kasten.del(PLATZ_BLOCK(k));
    return { angewendet, ergebnisse, ...warten };
  }

  // -------------------------------------------------------------------- marks

  private async markenMerken(neu: readonly GesehenerMarke[]): Promise<void> {
    const alt = await this.marken();
    const schluessel = (m: Marke) => m.kennung;
    const bekannt = new Set(alt.map(schluessel));
    const alle = [...alt, ...neu.filter((m) => !bekannt.has(schluessel(m)))];
    await this.kasten.put(PLATZ_MARKEN, alle.slice(-MARKEN_BEHALTEN));
  }

  /** The valid marks of other (and own) devices seen in the protocol. */
  async marken(): Promise<GesehenerMarke[]> {
    const v = await this.kasten.get(PLATZ_MARKEN);
    if (!Array.isArray(v)) return [];
    return v.filter(
      (m): m is GesehenerMarke =>
        typeof m === 'object' &&
        m !== null &&
        typeof (m as Marke).geraet === 'string' &&
        typeof (m as Marke).eingang === 'number' &&
        typeof (m as Marke).pruefwert === 'string' &&
        typeof (m as Marke).kennung === 'string',
    );
  }

  /** The check mark of this device: the receipt number it has applied and the check value of that state. */
  async pruefmarke(): Promise<{ eingang: number; pruefwert: string }> {
    const a = anwendStandVon(await this.laden());
    return { eingang: a.eingang, pruefwert: standPruefwert(a) };
  }

  /**
   * Lays this device's mark for its state on the server (a transaction without parts that ends „gleich“):
   * other devices compare it with their own value and a new device may start from a full state that such a
   * mark confirms.
   */
  async markeSetzen(): Promise<{ eingang: number; pruefwert: string }> {
    const gesetzt = await this.nacheinander(async () => {
      const { geraet, zugang, signierer } = await this.identitaet();
      const benutzer = this.benutzer();
      if (benutzer === undefined) throw new AbgleichFehler('Es ist niemand angemeldet.');
      const stand = await this.laden();
      const a = anwendStandVon(stand);
      if (a.eingang === 0)
        throw new AbgleichFehler('Es gibt noch keinen bestätigten Stand: erst abgleichen.');
      const ausstehend = ausstehendVon(stand);
      const nr =
        Math.max(a.geraete.get(geraet)?.letzteNr ?? 0, ...ausstehend.map((v) => v.kopf.nr)) + 1;
      const v = await markeErzeugen(a, {
        verein: zugang.verein,
        geraet,
        nr,
        benutzer,
        seite: 'sicherung',
        geraetezeit: zeitJetzt(this.uhr()),
        signierer,
      });
      await this.quelle.schreiben(ausstehendHinzufuegen(stand, v));
      this.melden();
      this.lokalMelden();
      await ausgangVormerken(this.kasten, v, `Prüfmarke für Eingang ${a.eingang}`);
      return { eingang: a.eingang, pruefwert: standPruefwert(a) };
    });
    return gesetzt;
  }

  // ---------------------------------------------------------- full states

  /** Lays a full state of the confirmed stock on the server (sealed with the club key, signed by this device). */
  async vollstandSichern(): Promise<Abgelegt> {
    const { geraet, zugang, signierer } = await this.identitaet();
    const s = this.server;
    if (!s.vollstandListe || !s.vollstandLegen || !s.vollstandHolen)
      throw new AbgleichFehler('Dieser Server kann keine Vollstände ablegen.');
    const a = anwendStandVon(await this.laden());
    if (a.eingang === 0)
      throw new AbgleichFehler('Es gibt noch keinen bestätigten Stand: erst abgleichen.');
    // sealed with the newest confirmed epoch: a device blocked before it cannot open the full state
    const versiegeln = Maschine.versiegelnMit(a.bestand, await this.epochen());
    const versiegelt = await vereinsschluesselAus(versiegeln.roh);
    const sperre = this.sperre();
    return vollstandAblegen({
      ...(sperre?.aktiv() === true ? { sperre: { marke: sperre.marke() } } : {}),
      server: s as VollstandServer,
      stand: a,
      verein: zugang.verein,
      geraet,
      schluessel: versiegelt.aes,
      signierer,
      packer: this.packer,
      jetzt: this.uhr(),
      kasten: this.kasten,
      // packing, sealing and the check value run in the worker; the signature is made here
      erzeugen: async (stand, opt) => {
        return this.rechner.ausfuehren(
          'vollstand',
          {
            stand,
            verein: opt.verein,
            geraet: opt.geraet,
            vereinsschluessel: versiegeln.roh,
            jetzt: opt.jetzt,
          },
          { signieren: opt.signierer.signieren },
        );
      },
    });
  }

  /**
   * A new device that joined by coupling: starts from the newest full state that a mark of another device
   * confirms (device keys from the coupling, sealed by the one-time code), else — or when the server holds
   * none — nothing happens and the normal round replays the protocol from the beginning.
   * `bekannt` = the signing keys of the devices the inviting device knew.
   */
  async beitreten(
    bekannt: readonly { readonly kennung: string; readonly signaturSchluessel: string }[],
  ): Promise<{ art: 'vollstand'; eingang: number } | { art: 'protokoll'; grund: string }> {
    const s = this.server;
    if (!s.vollstandListe || !s.vollstandHolen)
      return { art: 'protokoll', grund: 'Der Server hat keine Vollstände.' };
    const { geraet, zugang } = await this.identitaet();
    const record = await this.laden();
    if (anwendStandVon(record).eingang > 0)
      return { art: 'protokoll', grund: 'Dieses Gerät hat schon einen Stand.' };
    const schluessel = new Map(bekannt.map((g) => [g.kennung, g.signaturSchluessel]));
    const schluesselVon = (g: string) => schluessel.get(g);
    const oeffner = await this.oeffner();
    // the marks: the protocol's end holds them (they come after the state they confirm)
    const hoechste = (await this.server.paketeHolen(0, 1)).hoechste;
    const marken: Marke[] = [];
    const schwaerzungen: Schwaerzungseintrag[] = [];
    // Window of the last 1500 packets; without a mark in it the window moves back by 1500 until one is found
    // (or the protocol's start is reached), so a long protocol without a recent mark is no reason to replay it.
    let fensterAb = Math.max(0, hoechste - this.markenFenster);
    let fensterBis = Infinity;
    for (;;) {
      let seit = fensterAb;
      for (;;) {
        const liste = await this.server.paketeHolen(seit, this.seite);
        if (liste.pakete.length === 0) break;
        const vorgaenge: Vorgang[] = [];
        for (const p of liste.pakete) {
          if (p.nr > fensterBis) continue;
          try {
            const { inhalt } = await Maschine.paketOeffnenEpochen(p.block, oeffner);
            const v = vorgangLesen(inhalt.kopfText);
            if (v.kopf.art === 'vollstand-marke') vorgaenge.push(v);
            // Z6: a redaction whose author's key the coupling gave (signature checked)
            const key = schluesselVon(v.kopf.geraet);
            if (
              v.kopf.art === 'schwaerzen' &&
              key !== undefined &&
              (await vorgangEchtheit(v, key)) === undefined
            )
              schwaerzungen.push({
                kennung: vorgangKennung(v.kopf),
                eingang: p.nr,
                benutzer: v.kopf.benutzer,
                am: v.kopf.geraetezeit,
                ziele: [...zieleAus(vorgangTeile(v).flatMap((t) => (t ? [t.inhalt] : [])))].map(
                  ([id, f]) => [id, [...f].sort()] as const,
                ),
              });
          } catch {
            /* an unreadable package: no mark */
          }
        }
        marken.push(...(await markenPruefen(vorgaenge, schluesselVon)));
        if (!liste.mehr || liste.letzte >= fensterBis) break;
        seit = liste.letzte;
      }
      if (marken.length > 0 || fensterAb === 0) break;
      fensterBis = fensterAb;
      fensterAb = Math.max(0, fensterAb - this.markenFenster);
    }
    const g = await vollstandHolenUndLaden({
      server: s as VollstandServer,
      verein: zugang.verein,
      schluessel: zugang.schluessel.aes,
      weitere: oeffner.map((o) => o.opt.schluessel.aes),
      packer: this.packer,
      schluesselVon,
      marken,
      eigenesGeraet: geraet,
      hoechstens: hoechste,
    });
    if (g.art === 'keiner')
      return {
        art: 'protokoll',
        grund: g.gruende.length > 0 ? g.gruende.join('; ') : 'Der Server hält keinen Vollstand.',
      };
    await this.nacheinander(async () => {
      const jetzt = await this.laden();
      if (anwendStandVon(jetzt).eingang > 0) return;
      // Z6: the redactions this device knows (from the protocol's end) are applied again at once: data the
      // club redacted never shows, also from a full state made before a redaction
      let geladen = g.stand;
      for (const e of [...(await this.schwaerzungsliste()), ...schwaerzungen])
        geladen = standSchwaerzen(geladen, e);
      await this.quelle.schreiben({
        ...jetzt,
        abbildung: { ...jetzt.abbildung, bestand: geladen.bestand },
        anwend: zusatzAus(geladen, []),
      });
      if (schwaerzungen.length > 0) await this.schwaerzungenMerken(schwaerzungen);
      await this.markenMerken(marken);
      this.melden();
    });
    // the full state may name epochs: this device's envelopes in it give their keys
    await this.epochenAufnehmen();
    return { art: 'vollstand', eingang: g.stand.eingang };
  }

  // ---------------------------------------------------------------- the whole round

  /**
   * One sync round: sign of life (the device lock's logic: a server block wipes the data), upload, download.
   * Network errors are thrown as `ServerFehler`; what was stored before stays valid.
   */
  async abgleichen(): Promise<AbgleichErgebnis> {
    const kontakt = new ServerKontakt(this.server, () => this.uhr().getTime());
    const p = await sperrePruefen(this.kasten, kontakt, this.uhr().getTime(), this.sperreAktiv);
    if (p.art === 'geloescht') return { art: 'gesperrt' };
    try {
      let hochgeladen = await this.hochladen();
      const geholt = await this.holen();
      // key epochs: take new keys, make the key change after a block, hand on envelopes; what this made is
      // sent at once (a key change should reach the other devices before they seal more with the old key)
      const pflege = await this.schluesselPflegen();
      if (pflege.gewechselt !== undefined || pflege.nachgereicht > 0) {
        const mehr = await this.hochladen();
        hochgeladen = {
          gesendet: hochgeladen.gesendet + mehr.gesendet,
          bloecke: hochgeladen.bloecke + mehr.bloecke,
        };
      }
      await this.rechteauszugAbgleichen().catch((e: unknown) => {
        if (e instanceof Gesperrt) throw e;
        // the extract is not part of the round's success: a refusal or a network error waits for the next
      });
      return { art: 'ok', hochgeladen, geholt };
    } catch (e) {
      if (e instanceof Gesperrt) {
        // a server block counts always, also with the time lock switched off
        await sperrePruefen(this.kasten, kontakt, this.uhr().getTime(), true);
        return { art: 'gesperrt' };
      }
      throw e;
    }
  }

  // ------------------------------------------------------------------ redaction (Z6)

  /** The applied redactions this device knows (heads only: ids and field names, no content). */
  async schwaerzungsliste(): Promise<Schwaerzungseintrag[]> {
    const v = await this.kasten.get(PLATZ_SCHWAERZUNGEN);
    if (!Array.isArray(v)) return [];
    return v.flatMap((x) => {
      const e = schwaerzungseintragLesen(x);
      return e ? [e] : [];
    });
  }

  private async schwaerzungenMerken(neu: readonly Schwaerzungseintrag[]): Promise<void> {
    const alt = await this.schwaerzungsliste();
    const bekannt = new Set(alt.map((e) => e.kennung));
    const alle = [...alt, ...neu.filter((e) => !bekannt.has(e.kennung))].sort(
      (x, y) => x.eingang - y.eingang,
    );
    await this.kasten.put(PLATZ_SCHWAERZUNGEN, alle);
  }

  /**
   * Z6, verwalter devices: sends the rights extract (device → user, may write „Datenschutz“) to the server
   * when it changed; the server checks the signatures of a deletion order against it. `false` when this
   * device is no verwalter or the server cannot take it.
   */
  async rechteauszugAbgleichen(): Promise<boolean> {
    const an = await serverAnmeldung(this.kasten);
    if (!an?.verwalter || !this.server.rechteauszugSenden) return false;
    if ((await vereinsZugangLaden(this.kasten)) === undefined) return false;
    const a = anwendStandVon(await this.laden());
    if (a.eingang === 0) return false;
    const auszug = rechteauszugAus(a.bestand, heute(this.uhr()));
    const hash = dokumentKennung(new TextEncoder().encode(JSON.stringify(auszug)));
    if ((await this.kasten.get(PLATZ_RECHTEAUSZUG)) === hash) return true;
    await this.server.rechteauszugSenden(auszug);
    await this.kasten.put(PLATZ_RECHTEAUSZUG, hash);
    return true;
  }

  /**
   * Z6 step 1: the redaction of a person as a transaction (kind `schwaerzen`, page „Datenschutz“). Shows
   * at once in the local view; the round sends it. The deletion on the server follows with an order that
   * two devices sign (`schwaerzungAuftragSenden`, `schwaerzungBestaetigen`).
   */
  async schwaerzen(personId: string, grund: string): Promise<Gestellt<{ readonly teile: number }>> {
    return this.stellen(
      async (ctx, ansicht) => einzeln(await schwaerzenVorgang(ctx, ansicht, personId, grund)),
      'Person geschwärzt (Art. 17)',
    );
  }

  /** The person a redaction of the list is about (its first part). */
  static person(e: Schwaerzungseintrag): string | undefined {
    return e.ziele[0]?.[0];
  }

  /**
   * Scans the protocol up to this device's receipt number for the packages a redaction must replace
   * (`kopieFuerAuftrag`): per package its number, id now, the ids of its block documents now and the
   * redacted copy. Also the person's documents (their files go). Reads packages and blocks from the server
   * without keeping them.
   */
  private async auftragScannen(e: Schwaerzungseintrag): Promise<{
    treffer: {
      nr: number;
      alt: string;
      altBloecke: readonly string[];
      kopie: Vorgang;
      epoche: number;
    }[];
    dokumente: Set<string>;
    stand: AnwendStand;
  }> {
    await this.identitaet();
    const stand = anwendStandVon(await this.laden());
    if (stand.eingang < e.eingang)
      throw new AbgleichFehler('Die Schwärzung ist auf diesem Gerät noch nicht angewendet.');
    const ziele = zieleVonEintrag(e);
    const oeffner = await this.oeffner();
    // ABG-11: epochs the club has but this device does not hold; a package it cannot open may hold the content
    const gehalten = new Set(oeffner.map((o) => o.epoche));
    const fehlend: number[] = [];
    for (let n = 0; n <= neuesteEpoche(stand.bestand); n++) if (!gehalten.has(n)) fehlend.push(n);
    const treffer: {
      nr: number;
      alt: string;
      altBloecke: readonly string[];
      kopie: Vorgang;
      epoche: number;
    }[] = [];
    for (let seit = 0; seit < stand.eingang;) {
      const liste = await this.server.paketeHolen(seit, this.seite);
      if (liste.pakete.length === 0) break;
      for (const p of liste.pakete) {
        if (p.nr > stand.eingang) break;
        let inhalt: PaketInhalt;
        let v: Vorgang;
        let opt: Omit<PaketOptionen, 'signierer'>;
        let epoche: number;
        try {
          ({ inhalt, opt, epoche } = await Maschine.paketOeffnenEpochen(p.block, oeffner));
        } catch {
          if (fehlend.length > 0)
            throw new AbgleichFehler(
              `Paket ${p.nr} lässt sich auf diesem Gerät nicht öffnen: ihm fehlt der Vereinsschlüssel der Epoche ${fehlend.join(', ')}. Der Löschauftrag wäre unvollständig; bitte auf einem Gerät mit allen Schlüsseln stellen.`,
            );
          continue; // a damaged package (skipped when applied) holds nothing readable
        }
        try {
          v = vorgangLesen(inhalt.kopfText);
        } catch {
          continue; // an unreadable package holds nothing readable
        }
        for (const k of inhalt.bloecke) {
          let bytes: Uint8Array;
          try {
            bytes = await this.server.dokumentHolen(k);
          } catch (err) {
            if (err instanceof ServerFehler && SERVER_BLOCK_NICHT_DA.has(err.art)) continue;
            throw err;
          }
          try {
            v = vorgangBlockEinsetzen(v, await blockOeffnen(bytes, k, opt));
          } catch {
            /* a block that does not fit: that package was skipped when applied */
          }
        }
        if (vorgangFehlendeBloecke(v).length > 0) continue;
        const kopie = kopieFuerAuftrag(
          v,
          p.nr,
          { kennung: e.kennung, eingang: e.eingang, ziele },
          stand.ausgaenge.get(vorgangKennung(v.kopf)),
        );
        // a package that is a redacted copy already (an earlier order) holds nothing more to remove
        if (kopie && vorgangText(kopie) !== vorgangText(v))
          treffer.push({ nr: p.nr, alt: p.kennung, altBloecke: inhalt.bloecke, kopie, epoche });
      }
      if (!liste.mehr) break;
      seit = liste.letzte;
    }
    const person = Maschine.person(e);
    const dokumente = new Set<string>();
    for (const o of stand.bestand.objekte.values())
      if (
        o.art === 'dokument' &&
        o.bezug.personId === person &&
        /^[0-9a-f]{64}$/.test(o.bezug.kennung ?? '')
      )
        dokumente.add(o.bezug.kennung as string);
    // what an earlier order already deleted is not named again
    for (const k of [...dokumente]) if (!(await this.server.dokumentDa(k))) dokumente.delete(k);
    return { treffer, dokumente, stand };
  }

  /**
   * Z6 step 2 (the first device): builds the deletion order for an applied redaction — the redacted copies
   * of every package that holds the old content (laid on the server as documents first), the block
   * documents that go, the person's documents and every full state — signs it and hands it to the server.
   * Sends the rights extract first when this is a verwalter device. The server waits for a second device.
   */
  async schwaerzungAuftragSenden(kennung: string): Promise<SchwaerzungAuftrag>;
  /**
   * With `nurWennNoetig` (a further order for stragglers: packages that arrived after the first order and
   * still hold the old content): `undefined` when the server holds nothing more to redact.
   */
  async schwaerzungAuftragSenden(
    kennung: string,
    o: { readonly nurWennNoetig: true },
  ): Promise<SchwaerzungAuftrag | undefined>;
  async schwaerzungAuftragSenden(
    kennung: string,
    o: { readonly nurWennNoetig?: boolean } = {},
  ): Promise<SchwaerzungAuftrag | undefined> {
    if (!this.server.schwaerzungSignieren || !this.server.vollstandListe)
      throw new AbgleichFehler('Dieser Server kann nicht schwärzen.');
    const e = (await this.schwaerzungsliste()).find((x) => x.kennung === kennung);
    if (!e) throw new AbgleichFehler('Diese Schwärzung ist auf diesem Gerät nicht bekannt.');
    const { zugang, signierer } = await this.identitaet();
    const { treffer, dokumente } = await this.auftragScannen(e);
    if (o.nurWennNoetig === true && treffer.length === 0 && dokumente.size === 0) return undefined;
    const pakete: AuftragPaket[] = [];
    const oeffner = await this.oeffner();
    for (const t of treffer) {
      // the copy is sealed with the key of the epoch the package had: it stays readable at its place
      const mit = oeffner.find((o) => o.epoche === t.epoche)?.opt;
      if (!mit) throw new AbgleichFehler(`Kein Vereinsschlüssel der Epoche ${t.epoche}.`);
      const p = await paketErzeugen(t.kopie, {
        verein: zugang.verein,
        schluessel: mit.schluessel,
        packer: this.packer,
        signierer,
      });
      const neuBloecke = new Set(p.bloecke.map((b) => b.kennung));
      for (const b of p.bloecke)
        if (!(await this.server.dokumentDa(b.kennung)))
          await this.server.dokumentLegen(b.kennung, new Uint8Array(b.bytes));
      for (const alt of t.altBloecke) if (!neuBloecke.has(alt)) dokumente.add(alt);
      const neu = dokumentKennung(p.bytes);
      if (!(await this.server.dokumentDa(neu)))
        await this.server.dokumentLegen(neu, new Uint8Array(p.bytes));
      pakete.push({ nr: t.nr, alt: t.alt, neu, signatur: p.signatur });
    }
    const auftrag: Loeschauftrag = {
      f: 'bv-schwaerzung:1',
      verein: zugang.verein,
      schwaerzung: e.kennung,
      eingang: e.eingang,
      pakete,
      dokumente: [...dokumente],
      vollstaende: (await this.server.vollstandListe()).map((v) => v.id),
    };
    const text = auftragText(auftrag);
    await this.rechteauszugAbgleichen().catch(() => false);
    const r = await this.server.schwaerzungSignieren(
      text,
      await signierer.signieren(auftragSignaturBytes(text)),
    );
    if (r.ausgefuehrt !== null) await this.nachSchwaerzung(r, { vollstand: true });
    return r;
  }

  /** The deletion orders on the server for the redactions this device knows (newest first). */
  async schwaerzungsauftraege(): Promise<
    { readonly auftrag: Loeschauftrag; readonly server: SchwaerzungAuftrag }[]
  > {
    if (!this.server.schwaerzungen) return [];
    const aus: { auftrag: Loeschauftrag; server: SchwaerzungAuftrag }[] = [];
    for (const s of await this.server.schwaerzungen()) {
      try {
        aus.push({ auftrag: auftragLesen(s.auftrag), server: s });
      } catch {
        /* not an order of this format: not shown */
      }
    }
    return aus;
  }

  /**
   * Z6 step 3 (the second device, another user with the right „Datenschutz“): checks the order against its
   * own copy of the stock — the redaction is applied here, the server's packages are the named ones, every
   * redacted copy on the server holds exactly the content this device computes itself and carries the
   * ordering device's signature, the documents and full states are exactly those to go — then signs it.
   * With the second signature the server deletes at once; this device then lays a new full state.
   */
  async schwaerzungBestaetigen(id: string): Promise<SchwaerzungAuftrag> {
    if (!this.server.schwaerzungSignieren || !this.server.vollstandListe)
      throw new AbgleichFehler('Dieser Server kann nicht schwärzen.');
    const eintrag = (await this.schwaerzungsauftraege()).find((x) => x.server.id === id);
    if (!eintrag) throw new AbgleichFehler('Diesen Löschauftrag gibt es auf dem Server nicht.');
    const { auftrag: a, server: s } = eintrag;
    if (s.ausgefuehrt !== null) return s;
    const { geraet, zugang, signierer } = await this.identitaet();
    if (s.vonGeraet === geraet || s.signaturen.some((x) => x.geraet === geraet))
      throw new AbgleichFehler('Dieses Gerät hat den Auftrag schon unterschrieben.');
    if (a.verein !== zugang.verein)
      throw new AbgleichFehler('Der Auftrag ist für einen anderen Verein.');
    const e = (await this.schwaerzungsliste()).find((x) => x.kennung === a.schwaerzung);
    if (!e || e.eingang !== a.eingang)
      throw new AbgleichFehler(
        'Die Schwärzung des Auftrags ist auf diesem Gerät nicht angewendet – erst abgleichen.',
      );
    const { treffer, dokumente, stand } = await this.auftragScannen(e);
    const fehl: (was: string) => never = (was) => {
      throw new AbgleichFehler(`Der Auftrag passt nicht zu diesem Gerät: ${was}`);
    };
    const oeffner = await this.oeffner();
    const nachNr = new Map(a.pakete.map((p) => [p.nr, p]));
    if (nachNr.size !== treffer.length) fehl('andere Pakete');
    const absender = geraetSchluessel(stand.bestand, s.vonGeraet);
    if (absender === undefined) fehl('das auftraggebende Gerät ist unbekannt');
    for (const t of treffer) {
      const p = nachNr.get(t.nr);
      if (!p || p.alt !== t.alt) fehl(`Paket ${t.nr}`);
      const bytes = await this.server.dokumentHolen(p.neu);
      if (dokumentKennung(bytes) !== p.neu) fehl(`Kopie von Paket ${t.nr}`);
      if (!(await paketSignaturPruefen(bytes, p.signatur, absender)))
        fehl(`Signatur der Kopie von Paket ${t.nr}`);
      const { inhalt, epoche, opt } = await Maschine.paketOeffnenEpochen(bytes, oeffner);
      if (epoche !== t.epoche) fehl(`Schlüsselepoche der Kopie von Paket ${t.nr}`);
      let v = vorgangLesen(inhalt.kopfText);
      for (const k of inhalt.bloecke)
        v = vorgangBlockEinsetzen(
          v,
          await blockOeffnen(await this.server.dokumentHolen(k), k, opt),
        );
      if (vorgangText(v) !== vorgangText(t.kopie)) fehl(`Inhalt der Kopie von Paket ${t.nr}`);
      const neu = new Set(inhalt.bloecke);
      for (const alt of t.altBloecke) if (!neu.has(alt)) dokumente.add(alt);
    }
    const gleicheMenge = (x: Iterable<string>, y: Iterable<string>) => {
      const ax = [...new Set(x)].sort();
      const ay = [...new Set(y)].sort();
      return ax.length === ay.length && ax.every((w, i) => w === ay[i]);
    };
    if (!gleicheMenge(a.dokumente, dokumente)) fehl('andere Dokumente');
    const vollstaende = (await this.server.vollstandListe()).map((v) => v.id);
    if (!gleicheMenge(a.vollstaende, vollstaende))
      fehl('andere Vollstände (das erste Gerät erstellt den Auftrag neu)');
    const text = auftragText(a);
    if (auftragKennung(text) !== id) fehl('Text');
    const r = await this.server.schwaerzungSignieren(
      text,
      await signierer.signieren(auftragSignaturBytes(text)),
    );
    if (r.ausgefuehrt !== null) await this.nachSchwaerzung(r, { vollstand: true });
    return r;
  }

  /**
   * After the server carried out an order: the local copies of the blocks that went are dropped, and —
   * on the device whose signature carried it out — a new full state is laid at once (the order deleted all
   * older ones). The other device sets its check mark for that state (`schwaerzungNachbereiten`). Once per
   * order and device.
   */
  private async nachSchwaerzung(
    r: SchwaerzungAuftrag,
    o: { readonly vollstand?: boolean; readonly marke?: boolean },
  ): Promise<void> {
    const erledigt = await this.kasten.get(PLATZ_NACH_SCHWAERZUNG);
    const liste = Array.isArray(erledigt)
      ? (erledigt as unknown[]).filter((x) => typeof x === 'string')
      : [];
    if (liste.includes(r.id)) return;
    let a: Loeschauftrag | undefined;
    try {
      a = auftragLesen(r.auftrag);
    } catch {
      a = undefined;
    }
    for (const k of a?.dokumente ?? []) await this.kasten.del(PLATZ_BLOCK(k));
    for (const p of a?.pakete ?? []) await this.kasten.del(PLATZ_BLOCK(p.neu));
    await this.kasten.put(PLATZ_NACH_SCHWAERZUNG, [...liste, r.id].slice(-200));
    try {
      if (o.vollstand && this.server.vollstandLegen) await this.vollstandSichern();
      if (o.marke) await this.markeSetzen();
    } catch (e) {
      throw new AbgleichFehler(
        `Auf dem Server gelöscht; ${o.vollstand ? 'der neue Vollstand' : 'die Prüfmarke'} ging aber nicht: ${e instanceof Error ? e.message : String(e)} – auf „Sicherung“ bzw. „Vorschläge“ von Hand nachholen.`,
      );
    }
  }

  /**
   * The ordering device, once it sees its order carried out: drops its block copies and sets its check
   * mark (it confirms the new full state the other device laid, when both stand at the same receipt).
   * `false` when there was nothing to do.
   */
  async schwaerzungNachbereiten(id: string): Promise<boolean> {
    const e = (await this.schwaerzungsauftraege()).find((x) => x.server.id === id);
    if (!e || e.server.ausgefuehrt === null) return false;
    const vorher = await this.kasten.get(PLATZ_NACH_SCHWAERZUNG);
    if (Array.isArray(vorher) && vorher.includes(id)) return false;
    await this.nachSchwaerzung(e.server, { marke: true });
    return true;
  }

  // ------------------------------------------------------------ coupling (inviting side)

  /**
   * Enters a new device (its answer text from `kopplungAnnehmen`) into the club's stock as a transaction of
   * its own: only then do the other devices accept its transactions. Needs the right to manage users and
   * rights. The caller has the person compare the check code first (`verwaltung.geraetAufnehmen`); the code
   * kept in the stock is computed here from the data, never taken from the answer (R7B-1).
   */
  async geraetAufnehmen(
    daten: {
      readonly geraetId: string;
      readonly name: string;
      readonly signaturSchluessel: string;
      readonly tauschSchluessel: string;
    },
    benutzer: string,
    /** The blocked device this one replaces (unblocking = a new device id, decision 8). */
    ersetzt?: string,
  ): Promise<Gestellt<unknown>> {
    const verein = await this.vereinsKennung();
    if (verein === undefined)
      throw new AbgleichFehler('Dieses Gerät gehört noch zu keinem Verein.');
    const geraet = {
      kennung: daten.geraetId,
      name: daten.name,
      signaturSchluessel: daten.signaturSchluessel,
      tauschSchluessel: daten.tauschSchluessel,
      pruefcode: await kopplungsPruefcode({
        geraetId: daten.geraetId,
        name: daten.name,
        signaturSchluessel: daten.signaturSchluessel,
        tauschSchluessel: daten.tauschSchluessel,
        verein,
      }),
    };
    return this.stellen(
      async (ctx, ansicht, neu) => {
        const tag = heute(this.uhr());
        const f = await vorgangAusAktion(
          ctx,
          ansicht,
          (b, wer) =>
            ersetzt === undefined
              ? geraetAnlegen(b, neu(), ctx.benutzer, geraet, benutzer, tag, wer)
              : geraetNeuFreischalten(b, neu(), ctx.benutzer, ersetzt, geraet, tag, wer),
          { seite: 'geraete', atomar: true },
        );
        return einzeln(f);
      },
      ersetzt === undefined
        ? `Gerät „${daten.name}“ aufnehmen`
        : `Gerät „${daten.name}“ ersetzt ein gesperrtes`,
    );
  }

  // ------------------------------------------------- proposals of a lifted offline lock (`vorschlaege.ts`)

  /**
   * The offline lock of this device was lifted while it worked: what it did is not sent as packages but as
   * PROPOSALS (`marke` = the mark of the lifted lock). Per pending transaction: the content blocks first, then the
   * package (the same bytes as for an upload) goes to `POST /vorschlaege`; each one leaves the pending list at
   * once (a break leaves the rest pending), the list „Meine Änderungen“ says „Vorschlag“. The numbers of this
   * device go on after the last one the server knows: the proposals never were packages.
   */
  async ausstehendAlsVorschlaegeAbgeben(
    marke: string,
    server: VorschlagSender,
  ): Promise<{ readonly abgegeben: number; readonly bloecke: number }> {
    const { zugang, signierer } = await this.identitaet();
    const stand = await this.laden();
    const epochen = await this.epochen();
    const roh = Maschine.versiegelnMit(anwendStandVon(stand).bestand, epochen).roh;
    const gruendungsSchluessel = (epochen[epochen.length - 1] as EpochenSchluessel).roh;
    // transactions the server already has as packages (waiting for their echo) are not proposals
    const bekannt = new Set(
      (await ausgangLaden(this.kasten))
        .filter((e) => e.ausgang.art === 'gesendet' && e.ausgang.eingang !== undefined)
        .map((e) => e.kennung),
    );
    let abgegeben = 0;
    let bloecke = 0;
    for (const v of [...ausstehendVon(stand)].sort((x, y) => x.kopf.nr - y.kopf.nr)) {
      const kennung = vorgangKennung(v.kopf);
      if (bekannt.has(kennung)) continue;
      const mit = nurSchluesselTeile(vorgangTeile(v).map((t) => t?.inhalt ?? null))
        ? gruendungsSchluessel
        : roh;
      const p = await this.rechner.ausfuehren(
        'paket',
        { vorgang: v, verein: zugang.verein, vereinsschluessel: mit },
        { signieren: signierer.signieren },
      );
      for (const b of p.bloecke) {
        if (await this.server.dokumentDa(b.kennung)) continue;
        await this.server.dokumentLegen(b.kennung, new Uint8Array(b.bytes));
        bloecke++;
      }
      await server.vorschlagSenden(p.bytes, p.signatur, marke);
      await this.nacheinander(async () => {
        const jetzt = await this.laden();
        const rest = ausstehendVon(jetzt).filter((x) => vorgangKennung(x.kopf) !== kennung);
        await this.quelle.schreiben(standMitAnwend(jetzt, anwendStandVon(jetzt), rest));
        this.melden();
        this.lokalMelden();
      });
      await ausgangErgebnisse(this.kasten, [
        {
          kennung,
          ausgang: {
            art: 'vorschlag',
            grund: 'Als Vorschlag abgegeben: die Offline-Sperre wurde aufgehoben.',
          },
        },
      ]);
      abgegeben++;
    }
    return { abgegeben, bloecke };
  }

  /**
   * A device with write right takes in the proposals the server holds: each (a package of the former holder,
   * sealed with the club key) is opened and checked like a package — package signature and the transaction's
   * signature and check values with the key of its device in the stock — and becomes a transaction of kind
   * `vorschlag` of THIS device (it applies as open proposals on every device, decided one by one on the page
   * „Vorschläge“). The transactions are uploaded; only then the proposal is deleted at the server. A break in
   * between is harmless: what was taken in is noted, the next call does not make it twice.
   */
  async vorschlaegeAufnehmen(server: VorschlagEmpfaenger): Promise<VorschlagAufnahme> {
    const { zugang } = await this.identitaet();
    const liste = [...(await server.vorschlaegeHolen(0))].sort((a, b) => a.nr - b.nr);
    const erledigt = vorschlaegeErledigtLesen(await this.kasten.get(PLATZ_VORSCHLAEGE));
    const meldungen: string[] = [];
    let aufgenommen = 0;
    if (liste.length > 0) {
      const offen = liste.filter((x) => erledigt[x.nr] === undefined);
      const vorbereitet =
        offen.length === 0
          ? []
          : await this.vorbereiten(
              offen.map((x) => ({
                nr: x.nr,
                kennung: x.kennung,
                geraet: x.geraet,
                block: x.block,
                signatur: x.signatur,
                zeit: x.zeit,
              })),
              zugang,
            );
      for (const p of vorbereitet) {
        const wo = `Vorschlag ${p.eingang}`;
        const v = p.vorgang;
        if (p.ungueltig !== undefined || v === undefined) {
          meldungen.push(`${wo}: nicht lesbar (${p.ungueltig ?? 'kein Vorgang'}).`);
          continue;
        }
        if (p.wartet !== undefined || vorgangFehlendeBloecke(v).length > 0) {
          meldungen.push(`${wo}: ein Inhaltsblock fehlt noch auf dem Server.`);
          continue;
        }
        const bestand = anwendStandVon(await this.laden()).bestand;
        const absender = geraetSchluessel(bestand, p.uploader);
        if (
          absender === undefined ||
          !(await paketSignaturPruefen(p.bytes, p.signatur, absender))
        ) {
          meldungen.push(
            `${wo}: die Paketsignatur passt nicht zum Gerät ${p.uploader.slice(0, 8)}.`,
          );
          continue;
        }
        const key = signaturSchluesselFuer(bestand, v);
        const echt =
          key === undefined
            ? `Der Schlüssel des Geräts ${v.kopf.geraet} ist hier unbekannt`
            : await vorgangEchtheit(v, key);
        if (echt !== undefined || v.kopf.verein !== zugang.verein) {
          meldungen.push(`${wo}: nicht echt (${echt ?? 'anderer Verein'}).`);
          continue;
        }
        const teile: TeilInhalt[] = [];
        for (const t of vorgangTeile(v)) if (t) teile.push(t.inhalt);
        if (teile.length === 0 || teile.some((t) => t.typ !== 'anlegen' && t.typ !== 'feld')) {
          meldungen.push(`${wo}: enthält Änderungen, die nicht als Vorschlag möglich sind.`);
          continue;
        }
        const anzahl = teile.filter((t) => t.typ === 'feld').length;
        const grund = `von ${v.kopf.benutzer} (Gerät ${v.kopf.geraet.slice(0, 8)}), ${anzahl} ${anzahl === 1 ? 'Änderung' : 'Änderungen'}`;
        try {
          const r = await this.stellen(async (ctx, ansicht) => {
            const vorgang = await vorgangErzeugen(
              {
                verein: ctx.verein,
                geraet: ctx.geraet,
                nr: ctx.nr,
                basis: ctx.basis,
                basisKette: ctx.basisKette,
                benutzer: ctx.benutzer,
                seite: 'vorschlaege',
                art: 'vorschlag',
                geraetezeit: ctx.geraetezeit,
                grund,
                teile,
              },
              ctx.zufall,
            );
            return { vorgaenge: [vorgang], bestand: ansicht, ergebnis: undefined };
          }, `Vorschlag von ${v.kopf.benutzer} aufgenommen`);
          const neu = r.vorgaenge[0];
          if (neu === undefined) continue;
          erledigt[p.eingang] = vorgangKennung(neu.kopf);
          await this.kasten.put(PLATZ_VORSCHLAEGE, { ...erledigt });
          aufgenommen++;
        } catch (e) {
          meldungen.push(`${wo}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
    // upload what was taken in, then delete the proposals at the server: never before the transactions are there
    let geloescht = 0;
    let warten = liste.filter((x) => erledigt[x.nr] !== undefined);
    if (warten.length > 0) {
      await this.hochladen();
      // ABG-6: the upload may have stopped silently (lock lost): delete only what has its receipt number
      const ausgang = await ausgangLaden(this.kasten);
      warten = warten.filter((x) => {
        const k = erledigt[x.nr];
        return k === '' || (k !== undefined && beimServer(ausgang, k));
      });
      for (const x of warten) {
        try {
          await server.vorschlagLoeschen(x.nr);
        } catch (e) {
          // another device was quicker: the proposal is gone, which is what we wanted
          if (!(e instanceof ServerFehler && e.art === 'nicht-gefunden')) throw e;
        }
        geloescht++;
      }
      // nothing waits for a deletion any more
      for (const x of warten) erledigt[x.nr] = '';
      await this.kasten.put(PLATZ_VORSCHLAEGE, vorschlaegeErledigtLesen({ ...erledigt }));
    }
    return { aufgenommen, geloescht, uebrig: liste.length - geloescht, meldungen };
  }
}
