// The login at the club's server for the user logged in here (F'): the secret derived at the local login is what
// the runner logs in with; logout ends it; nothing breaks without it.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import type { Dokumentquelle } from '../../src/io/dokumentquelle';
import {
  serverSitzungDaten,
  serverSitzungLoeschen,
  serverSitzungVorbereiten,
} from '../../src/io/serverSitzung';
import { anmeldegeheimnis } from '../../src/logic/speicher/anmeldegeheimnis';
import { ServerFehler } from '../../src/io/server/client';
import { vereinGruenden } from '../../src/io/abgleich/verwaltung';
import { abgleichAktivSetzen } from '../../src/io/abgleich/aktion';
import { betriebBauen, fakeServer, geraetBauen } from './abgleich/hilfen';

const RUNDEN = 1000;
afterEach(() => {
  serverSitzungLoeschen();
  abgleichAktivSetzen(undefined);
});

describe('serverSitzung', () => {
  it('keeps the derived secret (not the passphrase) under the normalised user name and forgets it', async () => {
    expect(await serverSitzungDaten()).toBeUndefined();
    serverSitzungVorbereiten('  Anna ', 'Eine lange Passphrase', RUNDEN);
    const d = await serverSitzungDaten();
    expect(d?.name).toBe('anna');
    expect(d?.geheimnis).toBe(await anmeldegeheimnis('Eine lange Passphrase', 'anna', RUNDEN));
    expect(JSON.stringify(d)).not.toContain('Eine lange Passphrase');
    serverSitzungLoeschen();
    expect(await serverSitzungDaten()).toBeUndefined();
  });
});

describe('Betrieb.serverAnmelden', () => {
  const mitLogin = async () => {
    const server = fakeServer();
    const g = await geraetBauen(server, 1);
    const aufrufe: { anmeldung: [string, string][]; abmeldung: number } = {
      anmeldung: [],
      abmeldung: 0,
    };
    const nachgemacht = {
      ...server.fuer(g.id),
      benutzerAnmelden: async (name: string, geheimnis: string) => {
        aufrufe.anmeldung.push([name, geheimnis]);
        return {
          sitzung: 'f'.repeat(48),
          gueltigBis: 1,
          benutzer: name,
          lesen: true,
          schreiben: true,
          bund: '',
          serverzeit: 1,
        };
      },
      benutzerAbmelden: async () => void (aufrufe.abmeldung += 1),
    };
    const betrieb = betriebBauen(server, g, 'anna', { server: () => nachgemacht });
    return { betrieb, aufrufe };
  };

  it('logs in at the start with the secret of the local login, and again when the user changes', async () => {
    const { betrieb, aufrufe } = await mitLogin();
    serverSitzungVorbereiten('anna', 'Eine lange Passphrase', RUNDEN);
    const erwartet = await anmeldegeheimnis('Eine lange Passphrase', 'anna', RUNDEN);
    await betrieb.neuPruefen();
    expect(aufrufe.anmeldung).toEqual([['anna', erwartet]]);
    expect(await betrieb.serverAnmelden()).toBe('ok');
    betrieb.benutzerSetzen('anna');
    await new Promise((r) => setTimeout(r, 20));
    expect(aufrufe.anmeldung.length).toBeGreaterThanOrEqual(3);
    betrieb.beenden();
  });

  it('logout ends the session at the server; without a login nothing is sent', async () => {
    const { betrieb, aufrufe } = await mitLogin();
    expect(await betrieb.serverAnmelden()).toBe('kein-server'); // not started yet: no server access
    await betrieb.neuPruefen();
    expect(aufrufe.anmeldung).toEqual([]); // nobody logged in here
    expect(await betrieb.serverAnmelden()).toBe('kein-login');
    betrieb.benutzerSetzen(undefined);
    expect(aufrufe.abmeldung).toBe(1);
    betrieb.beenden();
  });

  it('SRV-4: a login lost to the network is tried again once per round, a refused one never', async () => {
    const server = fakeServer();
    const g = await geraetBauen(server, 1);
    let versuche = 0;
    let art: 'netz' | 'anmeldung-falsch' = 'netz';
    const betrieb = betriebBauen(server, g, 'anna', {
      server: () => ({
        ...server.fuer(g.id),
        benutzerAnmelden: async (name: string) => {
          versuche += 1;
          if (versuche === 1) throw new ServerFehler(art, 'weg');
          return {
            sitzung: 'f'.repeat(48),
            gueltigBis: 1,
            benutzer: name,
            lesen: true,
            schreiben: true,
            bund: '',
            serverzeit: 1,
          };
        },
      }),
    });
    serverSitzungVorbereiten('anna', 'Eine lange Passphrase', RUNDEN);
    await betrieb.neuPruefen();
    await vereinGruenden(betrieb, { benutzer: { kennung: 'anna', name: 'Anna' }, leer: true });
    await betrieb.anstossen();
    expect(versuche).toBe(2); // the failed start, then once in the round
    await betrieb.anstossen();
    expect(versuche).toBe(2); // logged in: no further attempt
    betrieb.beenden();

    // a refused login (wrong user or secret) is not repeated by the rounds
    versuche = 0;
    art = 'anmeldung-falsch';
    const g2 = await geraetBauen(server, 2);
    const zweiter = betriebBauen(server, g2, 'anna', {
      server: () => ({
        ...server.fuer(g2.id),
        benutzerAnmelden: async () => {
          versuche += 1;
          throw new ServerFehler(art, 'falsch');
        },
      }),
    });
    await zweiter.neuPruefen();
    await vereinGruenden(zweiter, { benutzer: { kennung: 'anna', name: 'Anna' }, leer: true });
    await zweiter.anstossen();
    await zweiter.anstossen();
    expect(versuche).toBe(1);
    zweiter.beenden();
  });

  it('SRV-13: documents are fetched through the runner’s client, the one logged in at the server', async () => {
    const server = fakeServer();
    const g = await geraetBauen(server, 1);
    const kennung = 'd'.repeat(64);
    let angemeldet = false;
    const geholt: boolean[] = [];
    const client = {
      ...server.fuer(g.id),
      benutzerAnmelden: async (name: string) => {
        angemeldet = true;
        return {
          sitzung: 'f'.repeat(48),
          gueltigBis: 1,
          benutzer: name,
          lesen: true,
          schreiben: true,
          bund: '',
          serverzeit: 1,
        };
      },
      dokumentHolen: async () => {
        geholt.push(angemeldet);
        return new Uint8Array([1]);
      },
    };
    let quelle: Dokumentquelle | undefined;
    const betrieb = betriebBauen(server, g, 'anna', {
      server: () => client,
      quelleSetzen: (q) => (quelle = q),
    });
    serverSitzungVorbereiten('anna', 'Eine lange Passphrase', RUNDEN);
    await betrieb.neuPruefen();
    await quelle?.hole(kennung);
    expect(geholt).toEqual([true]);
    expect(readFileSync('src/main.tsx', 'utf8')).not.toContain('quelleAusGespeichertem');
    betrieb.beenden();
  });

  it('a server that refuses (or has no logins) never breaks the app', async () => {
    const server = fakeServer();
    const g = await geraetBauen(server, 1);
    const betrieb = betriebBauen(server, g, 'anna', {
      server: () => ({
        ...server.fuer(g.id),
        benutzerAnmelden: async () => {
          throw new Error('nein');
        },
      }),
    });
    serverSitzungVorbereiten('anna', 'Eine lange Passphrase', RUNDEN);
    await betrieb.neuPruefen();
    expect(await betrieb.serverAnmelden()).toBe('fehler');
    // the stand-in without logins (as before F')
    const alt = betriebBauen(server, await geraetBauen(server, 2));
    await alt.neuPruefen();
    expect(await alt.serverAnmelden()).toBe('kein-server');
    betrieb.beenden();
    alt.beenden();
  });
});
