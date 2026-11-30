// Proposals after a lifted offline lock (F'). A device that
// worked offline under a lock which an authorised user lifted meanwhile does NOT send its pending transactions as
// packages but as proposals (`POST /vorschlaege`, with the mark of the lifted lock). A device with write right takes
// them in (`Maschine.vorschlaegeAufnehmen`): each becomes a transaction of kind `vorschlag` that applies as open
// proposals on every device; they are decided one by one on the page „Vorschläge“ (the page of the stock, with
// before / now / proposed). The proposal is deleted at the server once that transaction is uploaded.
//
// INTERFACE for the write lock (`src/logic/sperre/`, `src/io/sperre*.ts`): when this device comes back with an
// offline lock and wants to upload, it calls `nachOfflineSperre(maschine, client, marke)` INSTEAD of `hochladen()`
// when `sperreAufgehoben(client, marke)` is true. Everything about the lock itself (asking, holding, the mark, the
// read mode) stays there; here the mark is only a parameter.
import type { ServerClient } from '../server/client';
import type { Maschine } from './maschine';

export const PLATZ_VORSCHLAEGE = 'abgleich:vorschlaege';

/** What handing in needs from the server. */
export type VorschlagSender = Pick<ServerClient, 'vorschlagSenden'>;
/** What taking in needs from the server. */
export type VorschlagEmpfaenger = Pick<ServerClient, 'vorschlaegeHolen' | 'vorschlagLoeschen'>;

/** The server access as a taker of proposals, `undefined` when it cannot (a stand-in without those calls). */
export function empfaengerAus(
  server: Partial<VorschlagEmpfaenger> | undefined,
): VorschlagEmpfaenger | undefined {
  return server?.vorschlaegeHolen && server.vorschlagLoeschen
    ? { vorschlaegeHolen: server.vorschlaegeHolen, vorschlagLoeschen: server.vorschlagLoeschen }
    : undefined;
}

export interface VorschlagAufnahme {
  /** Proposals taken in now (each became one transaction of this device). */
  readonly aufgenommen: number;
  /** Proposals deleted at the server (their transactions are uploaded). */
  readonly geloescht: number;
  /** Proposals still at the server (could not be taken in, see `meldungen`). */
  readonly uebrig: number;
  readonly meldungen: readonly string[];
}

/**
 * Which server proposal became which transaction of this device (server number → `<device>:<nr>`), kept until the
 * proposal is deleted at the server, so a break between upload and deletion does not take it in twice.
 */
export function vorschlaegeErledigtLesen(roh: unknown): Record<number, string> {
  const aus: Record<number, string> = {};
  if (typeof roh !== 'object' || roh === null || Array.isArray(roh)) return aus;
  for (const [nr, k] of Object.entries(roh))
    if (/^[1-9]\d{0,15}$/.test(nr) && typeof k === 'string' && k !== '') aus[Number(nr)] = k;
  return aus;
}

/** Did the server lift the offline lock with this mark? (`GET /sperre` with the mark answers `meine.aufgehoben`.) */
export async function sperreAufgehoben(
  client: Pick<ServerClient, 'sperreStatus'>,
  marke: string,
): Promise<boolean> {
  return (await client.sperreStatus(marke)).meine?.aufgehoben === true;
}

export type NachOfflineSperre =
  | { readonly art: 'nicht-aufgehoben' }
  | {
      readonly art: 'als-vorschlaege';
      readonly abgegeben: number;
      readonly bloecke: number;
    };

/**
 * The call for the lock's code when a device returns with an offline lock: when the server says the lock was
 * lifted, the pending transactions go as proposals and the pending list is emptied; otherwise nothing happens
 * (the caller uploads the packages with the lock's mark as before).
 */
export async function nachOfflineSperre(
  m: Pick<Maschine, 'ausstehendAlsVorschlaegeAbgeben'>,
  client: Pick<ServerClient, 'sperreStatus' | 'vorschlagSenden'>,
  marke: string,
): Promise<NachOfflineSperre> {
  if (!(await sperreAufgehoben(client, marke))) return { art: 'nicht-aufgehoben' };
  const r = await m.ausstehendAlsVorschlaegeAbgeben(marke, client);
  return { art: 'als-vorschlaege', ...r };
}
