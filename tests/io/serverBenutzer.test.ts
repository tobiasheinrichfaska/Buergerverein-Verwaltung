import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { vereinsZugangSpeichern } from '../../src/io/abgleich/vereinsschluessel';
import { Gesperrt, ServerFehler } from '../../src/io/server/client';
import { serverAnmeldungSpeichern } from '../../src/io/server/zugang';
import {
  benutzerBeimServerAnlegen,
  passphraseAmServerNachholen,
  passphraseBeimServerAendern,
  serverHinweis,
  type ServerBenutzerOptionen,
} from '../../src/io/serverBenutzer';
import { anmeldegeheimnis } from '../../src/logic/speicher/anmeldegeheimnis';
import { serverBundOeffnen } from '../../src/logic/speicher/vereinsNutzlast';
import { mapKasten } from './abgleich/hilfen';

const RUNDEN = 1000;
const PASS = 'eine lange Passphrase';
const VEREIN = 'v-0123456789abcdef0123456789abcdef';
const ROH = new Uint8Array(32).fill(9);

async function geraetImVerein() {
  const k = mapKasten();
  await serverAnmeldungSpeichern(k, {
    geraetId: 'a'.repeat(32),
    adresse: '/api',
    verwalter: true,
    angemeldetAm: 1,
  });
  await vereinsZugangSpeichern(k, VEREIN, ROH);
  return k;
}

type Client = NonNullable<ServerBenutzerOptionen['client']>;
function attrappe(fehler?: unknown) {
  const aufrufe: { was: string; arg: unknown }[] = [];
  const wirf = () => {
    if (fehler) throw fehler;
  };
  const c: Client = {
    benutzerAnlegen: async (n) => {
      aufrufe.push({ was: 'anlegen', arg: n });
      wirf();
    },
    benutzerAnmelden: async (name, geheimnis) => {
      aufrufe.push({ was: 'anmelden', arg: [name, geheimnis] });
      wirf();
      return {} as never;
    },
    benutzerPassphrase: async (alt, neu, bund) => {
      aufrufe.push({ was: 'passphrase', arg: [alt, neu, bund] });
    },
    benutzerAbmelden: async () => {
      aufrufe.push({ was: 'abmelden', arg: undefined });
    },
  };
  return { c, aufrufe };
}

const opt = { loginRunden: RUNDEN, bundRunden: RUNDEN };

describe('key hand-over to the server', () => {
  it('creates the user with the login secret and the sealed club access, the server learns no passphrase', async () => {
    const k = await geraetImVerein();
    const { c, aufrufe } = attrappe();
    const r = await benutzerBeimServerAnlegen({
      kasten: k,
      client: c,
      kennung: ' Anna ',
      passphrase: PASS,
      schreiben: false,
      ...opt,
    });
    expect(r).toEqual({ art: 'ok' });
    const n = aufrufe[0]?.arg as {
      name: string;
      auth: string;
      lesen: boolean;
      schreiben: boolean;
      bund: string;
    };
    expect(n).toMatchObject({ name: 'anna', lesen: true, schreiben: false });
    expect(n.auth).toBe(await anmeldegeheimnis(PASS, 'anna', RUNDEN));
    expect(JSON.stringify(n)).not.toContain(PASS);
    const o = await serverBundOeffnen(n.bund, PASS, RUNDEN);
    expect(o).toMatchObject({ art: 'ok', nutzlast: { verein: VEREIN, schluessel: ROH } });
    expect(await serverBundOeffnen(n.bund, n.auth, RUNDEN)).toEqual({ art: 'falsch' });
  });
  it('a device without the server or without the club does nothing', async () => {
    const { c, aufrufe } = attrappe();
    expect(
      (
        await benutzerBeimServerAnlegen({
          kasten: mapKasten(),
          client: c,
          kennung: 'anna',
          passphrase: PASS,
          ...opt,
        })
      ).art,
    ).toBe('kein-server');
    const nurServer = mapKasten();
    await serverAnmeldungSpeichern(nurServer, {
      geraetId: 'a'.repeat(32),
      adresse: '/api',
      verwalter: true,
      angemeldetAm: 1,
    });
    expect(
      (
        await benutzerBeimServerAnlegen({
          kasten: nurServer,
          client: c,
          kennung: 'anna',
          passphrase: PASS,
          ...opt,
        })
      ).art,
    ).toBe('kein-server');
    expect(
      (
        await passphraseBeimServerAendern({
          kasten: mapKasten(),
          client: c,
          kennung: 'anna',
          alt: PASS,
          neu: PASS + '!',
          ...opt,
        })
      ).art,
    ).toBe('kein-server');
    expect(aufrufe).toHaveLength(0);
  });
  it('an unreachable server leaves things as they are: a message, repeatable later', async () => {
    const k = await geraetImVerein();
    const r = await benutzerBeimServerAnlegen({
      kasten: k,
      client: attrappe(new ServerFehler('netz', 'x')).c,
      kennung: 'anna',
      passphrase: PASS,
      ...opt,
    });
    expect(r).toEqual({
      art: 'fehler',
      meldung: 'Der Vereinsserver ist nicht erreichbar.',
      nachholen: true,
    });
    expect(serverHinweis(r, 'angelegt')).toContain('nachholen');
  });
  it('already there, not a verwalter device, blocked', async () => {
    const k = await geraetImVerein();
    const da = new ServerFehler('wiederholung', 'x', 409, undefined, 'benutzer-existiert');
    expect(
      (
        await benutzerBeimServerAnlegen({
          kasten: k,
          client: attrappe(da).c,
          kennung: 'anna',
          passphrase: PASS,
          ...opt,
        })
      ).art,
    ).toBe('schon-da');
    const nein = new ServerFehler('verboten', 'x', 403);
    expect(
      await benutzerBeimServerAnlegen({
        kasten: k,
        client: attrappe(nein).c,
        kennung: 'anna',
        passphrase: PASS,
        ...opt,
      }),
    ).toMatchObject({ art: 'fehler', nachholen: false });
    expect(
      await benutzerBeimServerAnlegen({
        kasten: k,
        client: attrappe(new Gesperrt()).c,
        kennung: 'anna',
        passphrase: PASS,
        ...opt,
      }),
    ).toMatchObject({ art: 'fehler', nachholen: false });
  });
  it('a new passphrase: login with the old secret, then both secrets and the re-sealed access, then logout', async () => {
    const k = await geraetImVerein();
    const { c, aufrufe } = attrappe();
    const neu = 'eine neue lange Passphrase';
    expect(
      await passphraseBeimServerAendern({
        kasten: k,
        client: c,
        kennung: 'anna',
        alt: PASS,
        neu,
        ...opt,
      }),
    ).toEqual({ art: 'ok' });
    expect(aufrufe.map((a) => a.was)).toEqual(['anmelden', 'passphrase', 'abmelden']);
    const [alt, nGeh, bund] = aufrufe[1]?.arg as [string, string, string];
    expect(alt).toBe(await anmeldegeheimnis(PASS, 'anna', RUNDEN));
    expect(nGeh).toBe(await anmeldegeheimnis(neu, 'anna', RUNDEN));
    expect(await serverBundOeffnen(bund, neu, RUNDEN)).toMatchObject({ art: 'ok' });
    // the old passphrase is unknown at the server: a hint, nothing broken
    const f = await passphraseBeimServerAendern({
      kasten: k,
      client: attrappe(new ServerFehler('anmeldung-falsch', '', 401)).c,
      kennung: 'anna',
      alt: PASS,
      neu,
      ...opt,
    });
    expect(f).toMatchObject({ art: 'fehler', nachholen: false });
  });
  it('SRV-11: a passphrase changed without the server is carried to it later, after a local check', async () => {
    const k = await geraetImVerein();
    const jetzige = 'eine neue lange Passphrase';
    // the change while the server was away says where to repeat it
    const weg = await passphraseBeimServerAendern({
      kasten: k,
      client: attrappe(new ServerFehler('netz', 'x')).c,
      kennung: 'anna',
      alt: PASS,
      neu: jetzige,
      ...opt,
    });
    expect(serverHinweis(weg, 'geaendert')).toContain(
      '„Neue Passphrase am Vereinsserver nachholen“',
    );
    // a mistyped current passphrase never reaches the server
    const falsch = attrappe();
    const f = await passphraseAmServerNachholen({
      kasten: k,
      client: falsch.c,
      kennung: 'anna',
      alt: PASS,
      jetzige: 'vertippt vertippt',
      jetzigeStimmt: async (p) => p === jetzige,
      ...opt,
    });
    expect(f).toMatchObject({ art: 'fehler', nachholen: false });
    expect(falsch.aufrufe).toHaveLength(0);
    // the right one: login with the old secret, the current one replaces it
    const { c, aufrufe } = attrappe();
    expect(
      await passphraseAmServerNachholen({
        kasten: k,
        client: c,
        kennung: 'anna',
        alt: PASS,
        jetzige,
        jetzigeStimmt: async (p) => p === jetzige,
        ...opt,
      }),
    ).toEqual({ art: 'ok' });
    expect(aufrufe.map((a) => a.was)).toEqual(['anmelden', 'passphrase', 'abmelden']);
    const [alt, nGeh] = aufrufe[1]?.arg as [string, string, string];
    expect(alt).toBe(await anmeldegeheimnis(PASS, 'anna', RUNDEN));
    expect(nGeh).toBe(await anmeldegeheimnis(jetzige, 'anna', RUNDEN));
  });
  it('SRV-11: the page „Benutzer“ offers the repair and logs in again after it', () => {
    const s = readFileSync('src/ui/seiten/Benutzer.tsx', 'utf8');
    expect(s).toContain('<summary>Neue Passphrase am Vereinsserver nachholen</summary>');
    expect(s).toMatch(
      /passphraseAmServerNachholen\(serverAlt, serverJetzt\)[\s\S]{0,300}serverAnmelden\(\)/,
    );
    const k = readFileSync('src/ui/benutzerKontext.tsx', 'utf8');
    expect(k).toMatch(/jetzigeStimmt: async \(p\) =>[\s\S]{0,80}hashPruefen\(p, eintrag\.hash\)/);
  });
  it('no sentence when there is no server', () => {
    expect(serverHinweis({ art: 'kein-server' }, 'angelegt')).toBeUndefined();
    expect(serverHinweis({ art: 'ok' }, 'geaendert')).toContain('geändert');
  });
});
