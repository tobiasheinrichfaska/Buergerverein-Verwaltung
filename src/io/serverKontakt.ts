// Contact with the club's server for the device lock. Only a sign of life: no
// data travels. The real client comes with the server; until then there is an interface, a stand-in
// for „no server yet“ and a fake for tests and development.
import type { FristStand } from '../logic/geraete/frist';
import { tresorVon, type Kasten } from './ablage';
import { Gesperrt, ServerClient, type ServerClientOptionen } from './server/client';
import { serverAdresse, serverAnmeldung } from './server/zugang';
import {
  datenBeiSperreLoeschen,
  istSperrAnlass,
  kontaktVermerken,
  loeschMarke,
  loeschungFertig,
  serverSperreVermerken,
  sperrStandBewerten,
  type LoeschMarke,
} from './geraet';

export interface Lebenszeichen {
  /** The server was reached and answered. */
  readonly ok: boolean;
  /** The club blocked this device. */
  readonly gesperrt: boolean;
  /** The server's time (epoch milliseconds); only meaningful when `ok`. */
  readonly serverzeit: number;
}

export interface Serverkontakt {
  lebenszeichen(): Promise<Lebenszeichen>;
}

/** No club server exists yet: never reachable. */
export const keinServer: Serverkontakt = {
  lebenszeichen: async () => ({ ok: false, gesperrt: false, serverzeit: 0 }),
};

/** The real contact: a signed sign of life to the club's server (`io/server/client.ts`). */
export class ServerKontakt implements Serverkontakt {
  constructor(
    private readonly client: Pick<ServerClient, 'lebenszeichen'>,
    private readonly jetzt: () => number = Date.now,
  ) {}

  async lebenszeichen(): Promise<Lebenszeichen> {
    try {
      const a = await this.client.lebenszeichen();
      return { ok: true, gesperrt: false, serverzeit: a.serverzeit };
    } catch (e) {
      // blocked: the server answered, so contact counts; the lock then wipes. Any other failure
      // (offline, unknown device, server error) is „not reached“ — the grace period decides.
      if (e instanceof Gesperrt) return { ok: true, gesperrt: true, serverzeit: this.jetzt() };
      return { ok: false, gesperrt: false, serverzeit: 0 };
    }
  }
}

/**
 * The contact the lock uses: the real server once this device is enrolled there (address and enrolment
 * kept in the device store), else `ohneServer`. Decided at every call, so enrolling takes effect at once.
 */
export function kontaktWaehlen(
  k: Kasten,
  ohneServer: Serverkontakt,
  optionen: Pick<ServerClientOptionen, 'holer' | 'jetzt'> = {},
): Serverkontakt {
  return {
    lebenszeichen: async () => {
      const an = await serverAnmeldung(k);
      if (!an) return ohneServer.lebenszeichen();
      const client = new ServerClient({ adresse: await serverAdresse(k), kasten: k, ...optionen });
      return new ServerKontakt(client, optionen.jetzt).lebenszeichen();
    },
  };
}

export interface FakeServer extends Serverkontakt {
  erreichbar: boolean;
  gesperrt: boolean;
  /** Number of calls so far. */
  aufrufe: number;
}

/** A server stand-in for tests and development (`VITE_SPERRE=fake`): reachable, not blocking. */
export function fakeServer(jetzt: () => number = Date.now): FakeServer {
  const s: FakeServer = {
    erreichbar: true,
    gesperrt: false,
    aufrufe: 0,
    lebenszeichen: async () => {
      s.aufrufe += 1;
      if (!s.erreichbar) return { ok: false, gesperrt: false, serverzeit: 0 };
      return { ok: true, gesperrt: s.gesperrt, serverzeit: jetzt() };
    },
  };
  return s;
}

export type Pruefung =
  | { readonly art: 'ok' | 'warnung'; readonly stand: FristStand; readonly erreicht: boolean }
  | { readonly art: 'geloescht'; readonly marke: LoeschMarke };

/**
 * One judgement of the lock: ask the server for a sign of life, note contact / block, then judge the
 * grace period. When the lock applies, the data are deleted (the marker is written first); a deletion
 * once begun is finished at the next start. With the lock off nothing is asked and nothing is judged.
 */
export async function sperrePruefen(
  k: Kasten,
  dienst: Serverkontakt,
  geraetJetzt: number,
  aktiv: boolean,
  speicher?: Pick<Storage, 'removeItem'>,
): Promise<Pruefung> {
  // a deletion that was begun is finished and shown also with the time lock off: the club's block (the
  // sync machine) wipes the data in every build
  const frueher = await loeschMarke(k);
  if (frueher) {
    // SPE-2: only an unfinished deletion is run to its end; a finished one may be refilling right now
    if (!(await loeschungFertig(k))) await datenBeiSperreLoeschen(k, frueher, speicher);
    else if (aktiv && !istSperrAnlass(frueher.anlass)) {
      // the club's block still outranks the deletion of the grace period
      const z = await dienst.lebenszeichen().catch(() => undefined);
      if (z?.ok === true && z.gesperrt) {
        const marke: LoeschMarke = { zeit: geraetJetzt, anlass: 'server' };
        await datenBeiSperreLoeschen(k, marke, speicher);
        return { art: 'geloescht', marke };
      }
      // R5B-3: a refill under way or stopped half way (the key ring is back) keeps being judged: the grace
      // period runs from the last contact (the refill's login notes one), so a stopped refill does not keep
      // the club's data for ever
      if (await tresorVon(k).hatRing()) {
        const kontakt = z?.ok === true && Number.isFinite(z.serverzeit);
        if (kontakt) await kontaktVermerken(k, z.serverzeit, geraetJetzt);
        const stand = await sperrStandBewerten(
          k,
          geraetJetzt,
          true,
          kontakt ? z.serverzeit : geraetJetzt,
        );
        if (stand.art === 'loeschen') {
          await datenBeiSperreLoeschen(k, { zeit: geraetJetzt, anlass: stand.anlass }, speicher);
          return { art: 'geloescht', marke: (await loeschMarke(k)) ?? frueher };
        }
      }
    }
    return { art: 'geloescht', marke: frueher };
  }
  if (!aktiv)
    return { art: 'ok', stand: await sperrStandBewerten(k, geraetJetzt, false), erreicht: false };
  let z: Lebenszeichen = { ok: false, gesperrt: false, serverzeit: 0 };
  try {
    const a = await dienst.lebenszeichen();
    if (a.ok && Number.isFinite(a.serverzeit)) z = a;
  } catch {
    /* unreachable: the grace period decides */
  }
  if (z.ok) {
    if (z.gesperrt) {
      const marke: LoeschMarke = { zeit: geraetJetzt, anlass: 'server' };
      await datenBeiSperreLoeschen(k, marke, speicher);
      return { art: 'geloescht', marke };
    }
    await kontaktVermerken(k, z.serverzeit, geraetJetzt);
    await serverSperreVermerken(k, false);
  }
  const stand = await sperrStandBewerten(k, geraetJetzt, true, z.ok ? z.serverzeit : geraetJetzt);
  if (stand.art === 'loeschen') {
    const marke: LoeschMarke = { zeit: geraetJetzt, anlass: stand.anlass };
    await datenBeiSperreLoeschen(k, marke, speicher);
    return { art: 'geloescht', marke };
  }
  return { art: stand.art, stand, erreicht: z.ok };
}
