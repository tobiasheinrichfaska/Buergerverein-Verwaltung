// Coupling a further device, the two sides (#20a; logic and formats in `logic/abgleich/koppeln.ts`).
//
//   inviting device:  `kopplungErstellen` — asks the server for an invitation, seals it with the club key and
//                     the server address under a fresh one-time code → text + code (hand over separately)
//   new device:       `kopplungAnnehmen` — opens the text with the code, enrols at the server with the
//                     invitation, keeps the club key; answers with its public keys
//   inviting device:  `Maschine.geraetAufnehmen(antwort)` enters the device into the club's stock
// The server sees the invitation code and the new device's public key (as for every enrolment), never the
// club key.
import { fromBase64url } from '../../logic/echtheit/base64url';
import { base64url } from '../../logic/echtheit/base64url';
import {
  KOPPELN_RUNDEN,
  KoppelnFehler,
  type Kopplung,
  antwortText,
  kopplungOeffnen,
  kopplungsPruefcode,
  kopplungVerschluesseln,
  kopplungscodeErzeugen,
} from '../../logic/abgleich/koppeln';
import type { Kasten } from '../ablage';
import { kennungNormal } from '../../logic/benutzer/regeln';
import { eigeneSchluessel } from '../geraeteschluessel';
import { ServerClient, type Holer } from '../server/client';
import { serverAdresse, serverAdresseSetzen, serverAnmeldung } from '../server/zugang';
import {
  epochenLaden,
  vereinsschluesselRohLaden,
  vereinsZugangSpeichern,
} from './vereinsschluessel';
import { zeitStempel } from './zeit';

export interface Einladungstext {
  /** The text to hand over (any way: file, QR, message). */
  readonly text: string;
  /** The one-time code; hand it over separately (by voice, on paper). */
  readonly code: string;
  /** Server time until which the server honours the invitation, epoch seconds. */
  readonly gueltigBis: number;
}

export async function kopplungErstellen(o: {
  readonly kasten: Kasten;
  readonly client: Pick<ServerClient, 'einladungErstellen'>;
  readonly verein: string;
  /** The user the new device is for, and the blocked device it replaces (optional). */
  readonly benutzer?: string;
  readonly ersetzt?: string;
  /** The signing keys of the devices of the club (so the new device can check full states and marks). */
  readonly geraete?: Kopplung['geraete'];
  readonly runden?: number;
  readonly jetzt?: () => Date;
}): Promise<Einladungstext> {
  const roh = await vereinsschluesselRohLaden(o.kasten);
  if (!roh) throw new KoppelnFehler('Dieses Gerät hat den Vereinsschlüssel nicht.');
  // the keys of later epochs travel along (sealed by the one-time code like the founding key)
  const epochen = ((await epochenLaden(o.kasten)) ?? [])
    .filter((e) => e.epoche > 0)
    .sort((x, y) => x.epoche - y.epoche)
    .map((e) => ({ epoche: e.epoche, schluessel: base64url(e.roh), pruefwert: e.pruefwert }));
  const e = await o.client.einladungErstellen(false);
  const code = kopplungscodeErzeugen();
  const text = await kopplungVerschluesseln(
    {
      verein: o.verein,
      adresse: await serverAdresse(o.kasten),
      einladung: e.einladungscode,
      vereinsschluessel: base64url(roh),
      erzeugtAm: zeitStempel(o.jetzt?.()),
      ...(o.benutzer !== undefined ? { benutzer: o.benutzer } : {}),
      ...(o.ersetzt !== undefined ? { ersetzt: o.ersetzt } : {}),
      ...(o.geraete !== undefined ? { geraete: o.geraete } : {}),
      ...(epochen.length > 0 ? { epochen } : {}),
    },
    code,
    o.runden ?? KOPPELN_RUNDEN,
    o.runden,
  );
  return { text, code, gueltigBis: e.gueltigBis };
}

/**
 * The new device: opens the invitation, enrols and keeps the club key. Returns the answer text for the
 * inviting device (public data only) and the check code both people compare.
 */
export async function kopplungAnnehmen(o: {
  readonly kasten: Kasten;
  readonly text: string;
  readonly code: string;
  readonly geraetename: string;
  /** The user logged in on this device: when the coupling names a user, it must be this one. */
  readonly angemeldet?: string;
  readonly holer?: Holer;
  readonly jetzt?: () => number;
  /** Tests only: fewest key-derivation rounds accepted from the text. */
  readonly minRunden?: number;
}): Promise<{
  antwort: string;
  pruefcode: string;
  verein: string;
  geraete: NonNullable<Kopplung['geraete']>;
}> {
  const k = await kopplungOeffnen(o.text, o.code, o.minRunden);
  if (!k) throw new KoppelnFehler('Der Code passt nicht zu dieser Einladung.');
  if (
    k.benutzer !== undefined &&
    o.angemeldet !== undefined &&
    kennungNormal(k.benutzer) !== kennungNormal(o.angemeldet)
  )
    throw new KoppelnFehler(
      `Diese Kopplung ist für den Benutzer „${k.benutzer}“ gedacht, angemeldet ist „${o.angemeldet}“. Bitte unter der richtigen Kennung anmelden.`,
    );
  const adresse = await serverAdresseSetzen(o.kasten, k.adresse);
  // the key first: it is useless without membership, and a repeat after a break finds it
  await vereinsZugangSpeichern(
    o.kasten,
    k.verein,
    fromBase64url(k.vereinsschluessel),
    (k.epochen ?? []).map((e) => ({
      epoche: e.epoche,
      roh: fromBase64url(e.schluessel),
      pruefwert: e.pruefwert,
    })),
  );
  const client = new ServerClient({
    adresse,
    kasten: o.kasten,
    ...(o.holer ? { holer: o.holer } : {}),
    ...(o.jetzt ? { jetzt: o.jetzt } : {}),
  });
  const an =
    (await serverAnmeldung(o.kasten)) ??
    (await client.einladungAnnehmen(k.einladung, o.geraetename));
  const eigene = await eigeneSchluessel(o.kasten);
  const punkt = async (key: CryptoKey) =>
    base64url(new Uint8Array(await crypto.subtle.exportKey('raw', key)));
  // R7B-1: the code covers everything the answer says, so the inviting device can recompute it
  const daten = {
    geraetId: an.geraetId,
    name: o.geraetename,
    signaturSchluessel: await punkt(eigene.signieren.publicKey),
    tauschSchluessel: await punkt(eigene.tauschen.publicKey),
    verein: k.verein,
  };
  return {
    antwort: await antwortText(daten),
    pruefcode: await kopplungsPruefcode(daten),
    verein: k.verein,
    geraete: k.geraete ?? [],
  };
}
