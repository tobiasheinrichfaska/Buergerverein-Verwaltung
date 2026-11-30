// A device without data fills itself anew (decision of the owner 21.11.2026
// „Frist von 10 Tagen: löschen, nicht sperren“): after 10 days without contact the device deleted its data
// (`datenBeiSperreLoeschen`) but stayed enrolled at the club's server. The user logs in with name and passphrase;
// the server hands out the sealed club access only for a correct login secret (`logic/speicher/anmeldegeheimnis`);
// the passphrase opens it (`logic/speicher/vereinsNutzlast`); the device sets up its key ring (the vault's) and club access
// again and fetches the stock like a newly coupled device (`Maschine.beitreten`: newest confirmed full state,
// then the packages after it). The server never sees passphrase or club key. A wrong login deletes nothing more.
// The same way serves a device that never had data, as long as it is enrolled at the server (an enrolment
// needs an invitation of a verwalter device — that part is not changed here).
import { ankerAus, type Anker } from '../logic/abgleich/anker';
import { befuellenOffenText } from '../logic/abgleich/betrieb';
import { benutzerObjektId, letzterWert } from '../logic/rechte/vertrauen';
import { hashErzeugen } from '../logic/benutzer/hash';
import type { Benutzerliste } from '../logic/benutzer/benutzer';
import { kennungNormal, passphrasePruefen } from '../logic/benutzer/regeln';
import { anmeldegeheimnis, LOGIN_RUNDEN } from '../logic/speicher/anmeldegeheimnis';
import { BundFehler } from '../logic/speicher/zugangseintrag';
import { serverBundOeffnen } from '../logic/speicher/vereinsNutzlast';
import { tresorVon, type Kasten } from './ablage';
import { ankerLaden, ankerMerken } from './abgleich/anker';
import { Maschine, StandFehlt } from './abgleich/maschine';
import { vereinsZugangSpeichern } from './abgleich/vereinsschluessel';
import { benutzerLaden, benutzerSpeichern } from './benutzerspeicher';
import {
  datenBeiSperreLoeschen,
  kontaktVermerken,
  loeschMarke,
  loeschMarkeEntfernen,
} from './geraet';
import { Gesperrt, ServerClient, ServerFehler, type Holer } from './server/client';
import { serverAdresse, serverAnmeldung } from './server/zugang';

export type WiederbefuellenArt =
  /** The device is not enrolled at a server: a new invitation is needed. */
  | 'kein-server'
  /** User or passphrase wrong. */
  | 'falsch'
  /** The club blocked this device. */
  | 'gesperrt'
  /** The server holds no club access for this user (created before the key hand-over). */
  | 'kein-schluessel'
  /** The server cannot be reached. */
  | 'netz'
  /** No confirmed full state and the oldest packages are gone. */
  | 'kein-stand'
  /** The stock arrived only in part: a content block or the key of an epoch is missing. */
  | 'unvollstaendig'
  | 'sonst';

export class WiederbefuellenFehler extends Error {
  constructor(
    readonly art: WiederbefuellenArt,
    meldung: string,
  ) {
    super(meldung);
    this.name = 'WiederbefuellenFehler';
  }
}

const OHNE_VOLLSTAND =
  'Auf dem Server fehlt ein bestätigter Vollstand, und die ältesten Pakete sind gelöscht. Ein anderes Gerät muss zuerst einen Vollstand sichern.';

export interface BefuellenOptionen {
  readonly kasten: Kasten;
  readonly benutzer: string;
  readonly passphrase: string;
  readonly holer?: Holer;
  /** Device clock, epoch milliseconds. */
  readonly jetzt?: () => number;
  /** PBKDF2 rounds of the login secret and of the local key ring entry (tests use fewer). */
  readonly loginRunden?: number;
  readonly bundRunden?: number;
  /** For the page: what is going on. */
  readonly fortschritt?: (text: string) => void;
}

export interface BefuellenErgebnis {
  readonly benutzer: string;
  readonly anzeigename: string;
  readonly start: 'vollstand' | 'protokoll';
  /** Why no full state was used (only with `start: 'protokoll'`). */
  readonly grund?: string;
  /** The highest package number applied. */
  readonly eingang: number;
}

/**
 * Logs the user in at the server, opens the club access with the passphrase, sets up the key ring and the
 * club access on this device and fetches the stock. On success the deletion marker is gone, the contact is
 * noted and nobody is logged in on the device (the user logs in with the local login next).
 */
export async function geraetNeuBefuellen(o: BefuellenOptionen): Promise<BefuellenErgebnis> {
  const k = o.kasten;
  const jetzt = o.jetzt ?? Date.now;
  const sag = o.fortschritt ?? (() => undefined);
  const kennung = kennungNormal(o.benutzer);
  const fehlerPass = passphrasePruefen(o.passphrase);
  if (kennung === '' || fehlerPass !== undefined)
    throw new WiederbefuellenFehler('falsch', 'Benutzername oder Passphrase stimmt nicht.');
  const an = await serverAnmeldung(k);
  if (!an)
    throw new WiederbefuellenFehler(
      'kein-server',
      'Dieses Gerät ist am Vereinsserver nicht angemeldet. Eine neue Einladung eines Verwalters ist nötig.',
    );
  const client = new ServerClient({
    adresse: await serverAdresse(k),
    kasten: k,
    ...(o.holer ? { holer: o.holer } : {}),
    ...(o.jetzt ? { jetzt: o.jetzt } : {}),
  });

  // 1. the login at the server: only a correct secret gets the sealed club access
  sag('Melde am Vereinsserver an …');
  let bund: string;
  let serverzeit: number;
  try {
    const auth = await anmeldegeheimnis(o.passphrase, kennung, o.loginRunden ?? LOGIN_RUNDEN);
    const a = await client.benutzerAnmelden(kennung, auth);
    bund = a.bund;
    serverzeit = a.serverzeit * 1000;
  } catch (e) {
    throw await serverFehler(k, e, jetzt());
  }
  if (bund === '')
    throw new WiederbefuellenFehler(
      'kein-schluessel',
      'Für diesen Benutzer liegt auf dem Server kein Schlüssel. Ein Verwalter muss ihn neu anlegen oder die Passphrase ändern lassen.',
    );
  let offen;
  try {
    offen = await serverBundOeffnen(bund, o.passphrase, o.bundRunden);
  } catch (e) {
    if (e instanceof BundFehler) throw new WiederbefuellenFehler('kein-schluessel', e.message);
    throw e;
  }
  if (offen.art === 'falsch')
    throw new WiederbefuellenFehler('falsch', 'Benutzername oder Passphrase stimmt nicht.');
  if (offen.art === 'ohne-zugang')
    throw new WiederbefuellenFehler(
      'kein-schluessel',
      'Der Schlüssel auf dem Server enthält keinen Vereinszugang. Ein Verwalter muss die Passphrase ändern lassen (dabei wird er neu hinterlegt).',
    );

  // the login was a real contact: noted before anything is set up, so a refill that stops half way is
  // deleted again once the grace period runs out from here (R5B-3, `sperrePruefen`)
  await kontaktVermerken(k, serverzeit, jetzt());

  // 2. the key ring and the club access on this device (a repeat after a break finds both and goes on)
  sag('Richte den Schlüsselbund ein …');
  const t = tresorVon(k);
  if (await t.hatRing()) {
    if ((await t.anmelden(kennung, o.passphrase)) !== 'ok') {
      // leftovers of a break with another user: this device is empty, so start the ring anew
      await t.vernichten();
      await t.einrichten(kennung, o.passphrase, o.bundRunden);
    }
  } else await t.einrichten(kennung, o.passphrase, o.bundRunden);
  await vereinsZugangSpeichern(k, offen.nutzlast.verein, offen.nutzlast.schluessel);

  // 3. the stock: newest confirmed full state, then the packages after it
  sag('Hole den Stand vom Server …');
  const m = new Maschine({
    kasten: k,
    server: client,
    benutzer: () => kennung,
    sperreAktiv: false,
    ...(o.jetzt ? { jetzt: () => new Date(o.jetzt?.() ?? Date.now()) } : {}),
  });
  const anker: Anker[] = await ankerLaden(k);
  let beitritt: Awaited<ReturnType<Maschine['beitreten']>>;
  try {
    beitritt = await m.beitreten(anker);
    const offen = befuellenOffenText(await m.holen());
    if (offen !== undefined) throw new WiederbefuellenFehler('unvollstaendig', offen);
  } catch (e) {
    if (e instanceof WiederbefuellenFehler) throw e;
    // deleted packages this device still needs: from the start without a full state, or behind a partial one
    if (e instanceof StandFehlt) throw new WiederbefuellenFehler('kein-stand', OHNE_VOLLSTAND);
    throw await serverFehler(k, e, jetzt());
  }
  const start = beitritt.art;
  const grund = beitritt.art === 'protokoll' ? beitritt.grund : undefined;
  const stand = await m.anzeige();
  const bestand = stand.abbildung.bestand;
  await ankerMerken(k, ankerAus(bestand)).catch(() => undefined);

  // 4. the local login entry of this user (the stock may know the display name)
  const name = letzterWert(bestand.objekte.get(benutzerObjektId(kennung))?.felder.name);
  const anzeigename = typeof name === 'string' && name.trim() !== '' ? name.trim() : kennung;
  const liste: Benutzerliste = await benutzerLaden(k).catch(() => []);
  await benutzerSpeichern(k, [
    ...liste.filter((b) => b.kennung !== kennung),
    {
      kennung,
      anzeigename,
      hash: await hashErzeugen(o.passphrase),
      fehlversuche: 0,
      letzterFehlversuch: 0,
    },
  ]);

  // 5. done: the deletion ends, the contact counts, nobody is logged in yet
  await loeschMarkeEntfernen(k);
  await kontaktVermerken(k, serverzeit, jetzt());
  await client.benutzerAbmelden().catch(() => undefined);
  await t.schliessen();
  return {
    benutzer: kennung,
    anzeigename,
    start,
    ...(grund !== undefined ? { grund } : {}),
    eingang: stand.anwend?.eingang ?? 0,
  };
}

/** What a failed server call means for the refill (a block by the club locks the device after all). */
async function serverFehler(k: Kasten, e: unknown, jetzt: number): Promise<WiederbefuellenFehler> {
  if (e instanceof Gesperrt) {
    await datenBeiSperreLoeschen(k, { zeit: jetzt, anlass: 'server' });
    return new WiederbefuellenFehler('gesperrt', 'Dieses Gerät ist vom Verein gesperrt.');
  }
  if (e instanceof ServerFehler) {
    if (e.art === 'anmeldung-falsch')
      return new WiederbefuellenFehler('falsch', 'Benutzername oder Passphrase stimmt nicht.');
    if (e.art === 'netz')
      return new WiederbefuellenFehler('netz', 'Der Vereinsserver ist nicht erreichbar.');
    if (e.art === 'zu-viele-anfragen')
      return new WiederbefuellenFehler(
        'sonst',
        'Zu viele Versuche. Bitte eine Minute warten und noch einmal versuchen.',
      );
    return new WiederbefuellenFehler('sonst', e.message);
  }
  return new WiederbefuellenFehler('sonst', e instanceof Error ? e.message : String(e));
}

/** Is this device waiting to be filled anew (data deleted after the grace period, not blocked)? */
export async function wartetAufBefuellung(k: Kasten): Promise<boolean> {
  const m = await loeschMarke(k);
  return m !== undefined && m.anlass !== 'server';
}
