// The user's key hand-over to the club's server (F', „Weg A“): when a verwalter creates a user (page „Benutzer“),
// and the club uses the server, the user also gets an account there — the login secret (derived from the
// passphrase, `logic/speicher/anmeldegeheimnis`) and the club's access sealed with the passphrase
// (`logic/speicher/vereinsNutzlast`), rights read/write. A user's new passphrase goes the same way. Without a
// server (device not enrolled, club not founded or joined here) nothing happens and everything stays local. A
// server that cannot be reached must not break what is local: the functions say what happened and never throw
// for that; the page tells the user and the step is repeated later (`ServerNachtrag`).
import { anmeldegeheimnis, LOGIN_RUNDEN } from '../logic/speicher/anmeldegeheimnis';
import { serverBundErzeugen } from '../logic/speicher/vereinsNutzlast';
import { kennungNormal } from '../logic/benutzer/regeln';
import type { Kasten } from './ablage';
import { vereinsZugangLaden, vereinsschluesselRohLaden } from './abgleich/vereinsschluessel';
import { Gesperrt, ServerClient, ServerFehler, type Holer } from './server/client';
import { serverAdresse, serverAnmeldung } from './server/zugang';

/** What the device has to say about a server step. */
export type ServerSchritt =
  /** The server step was made. */
  | { readonly art: 'ok' }
  /** There is no server for this device (not enrolled, no club access): nothing to do, everything is local. */
  | { readonly art: 'kein-server' }
  /** The server has the user already (created earlier): its entry stays as it is. */
  | { readonly art: 'schon-da' }
  /** The server step failed; local things are fine. `nachholen` = it can be tried again later. */
  | { readonly art: 'fehler'; readonly meldung: string; readonly nachholen: boolean };

export interface ServerBenutzerOptionen {
  readonly kasten: Kasten;
  /** Default: the real client for the address kept on the device. */
  readonly client?: Pick<
    ServerClient,
    'benutzerAnlegen' | 'benutzerAnmelden' | 'benutzerPassphrase' | 'benutzerAbmelden'
  >;
  readonly holer?: Holer;
  /** PBKDF2 rounds of the login secret and the sealed entry (tests use fewer). */
  readonly loginRunden?: number;
  readonly bundRunden?: number;
}

async function zugang(o: ServerBenutzerOptionen) {
  if (!(await serverAnmeldung(o.kasten))) return undefined;
  const z = await vereinsZugangLaden(o.kasten);
  const roh = await vereinsschluesselRohLaden(o.kasten);
  if (!z || !roh) return undefined;
  const client =
    o.client ??
    new ServerClient({
      adresse: await serverAdresse(o.kasten),
      kasten: o.kasten,
      ...(o.holer ? { holer: o.holer } : {}),
    });
  return { client, verein: z.verein, roh };
}

function alsFehler(e: unknown): ServerSchritt {
  if (e instanceof Gesperrt)
    return { art: 'fehler', meldung: 'Dieses Gerät ist vom Verein gesperrt.', nachholen: false };
  if (e instanceof ServerFehler && e.art === 'anmeldung-falsch')
    return {
      art: 'fehler',
      meldung:
        'Der Benutzer ist am Vereinsserver nicht mit dieser Passphrase eingetragen (vielleicht wurde er vor der Schlüsselhinterlegung angelegt).',
      nachholen: false,
    };
  if (e instanceof ServerFehler)
    return {
      art: 'fehler',
      meldung:
        e.art === 'netz'
          ? 'Der Vereinsserver ist nicht erreichbar.'
          : e.art === 'verboten'
            ? 'Dieses Gerät darf am Vereinsserver keine Benutzer anlegen (nur Verwalter-Geräte).'
            : e.message,
      nachholen: e.art === 'netz' || e.art === 'server' || e.art === 'zu-viele-anfragen',
    };
  return {
    art: 'fehler',
    meldung: e instanceof Error ? e.message : String(e),
    nachholen: false,
  };
}

/**
 * Creates the user at the server: login secret from his (start) passphrase and the sealed club access, rights
 * read (always) and write. Call it after the user is created locally.
 */
export async function benutzerBeimServerAnlegen(
  o: ServerBenutzerOptionen & {
    readonly kennung: string;
    readonly passphrase: string;
    readonly schreiben?: boolean;
  },
): Promise<ServerSchritt> {
  const z = await zugang(o);
  if (!z) return { art: 'kein-server' };
  const name = kennungNormal(o.kennung);
  try {
    await z.client.benutzerAnlegen({
      name,
      auth: await anmeldegeheimnis(o.passphrase, name, o.loginRunden ?? LOGIN_RUNDEN),
      lesen: true,
      schreiben: o.schreiben ?? true,
      bund: await serverBundErzeugen(
        name,
        o.passphrase,
        { verein: z.verein, schluessel: z.roh },
        o.bundRunden,
        o.bundRunden,
      ),
    });
    return { art: 'ok' };
  } catch (e) {
    if (e instanceof ServerFehler && e.status === 409 && e.code === 'benutzer-existiert')
      return { art: 'schon-da' };
    return alsFehler(e);
  }
}

/** A user's new passphrase: the login secret and the sealed club access are replaced at the server. */
export async function passphraseBeimServerAendern(
  o: ServerBenutzerOptionen & {
    readonly kennung: string;
    readonly alt: string;
    readonly neu: string;
  },
): Promise<ServerSchritt> {
  const z = await zugang(o);
  if (!z) return { art: 'kein-server' };
  const name = kennungNormal(o.kennung);
  const runden = o.loginRunden ?? LOGIN_RUNDEN;
  try {
    const authAlt = await anmeldegeheimnis(o.alt, name, runden);
    // the change needs the user's session at the server: the old secret proves it
    await z.client.benutzerAnmelden(name, authAlt);
    try {
      await z.client.benutzerPassphrase(
        authAlt,
        await anmeldegeheimnis(o.neu, name, runden),
        await serverBundErzeugen(
          name,
          o.neu,
          { verein: z.verein, schluessel: z.roh },
          o.bundRunden,
          o.bundRunden,
        ),
      );
    } finally {
      await z.client.benutzerAbmelden().catch(() => undefined);
    }
    return { art: 'ok' };
  } catch (e) {
    return alsFehler(e);
  }
}

/**
 * SRV-11: the passphrase was changed here while the server could not be reached, so the server still knows the
 * old one. The user gives the old one (it proves the session at the server) and the current one, which is
 * checked on this device first (`jetzigeStimmt`) — a mistyped one must never be sealed into the server's entry.
 */
export async function passphraseAmServerNachholen(
  o: ServerBenutzerOptionen & {
    readonly kennung: string;
    readonly alt: string;
    readonly jetzige: string;
    readonly jetzigeStimmt: (passphrase: string) => Promise<boolean>;
  },
): Promise<ServerSchritt> {
  if (!(await o.jetzigeStimmt(o.jetzige)))
    return {
      art: 'fehler',
      meldung:
        'Die jetzige Passphrase stimmt nicht (sie muss die sein, mit der Du Dich hier anmeldest).',
      nachholen: false,
    };
  return passphraseBeimServerAendern({ ...o, neu: o.jetzige });
}

/** The sentence for the page (German); `undefined` when there is nothing to say (no server: all local). */
export function serverHinweis(s: ServerSchritt, was: 'angelegt' | 'geaendert'): string | undefined {
  switch (s.art) {
    case 'kein-server':
      return undefined;
    case 'ok':
      return was === 'angelegt'
        ? 'Auch am Vereinsserver angelegt (Anmeldung und Schlüssel hinterlegt).'
        : 'Auch am Vereinsserver geändert (Anmeldung und Schlüssel).';
    case 'schon-da':
      return 'Am Vereinsserver gab es diese Kennung schon; ihr Eintrag dort bleibt unverändert.';
    case 'fehler':
      return `Am Vereinsserver nicht ${was === 'angelegt' ? 'angelegt' : 'geändert'}: ${s.meldung}${
        s.nachholen
          ? was === 'angelegt'
            ? ' Lokal ist alles in Ordnung; „Am Vereinsserver nachholen“ (Seite „Benutzer“) holt es später nach.'
            : ' Lokal gilt die neue Passphrase; „Neue Passphrase am Vereinsserver nachholen“ (Seite „Benutzer“) holt es später nach.'
          : ''
      }`;
  }
}
