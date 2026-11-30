// Where a document's content comes from when it is not on this device: the club's server (Weg D). The real connection follows with the server; until then `keineQuelle` answers that
// there is none, and tests use `FakeQuelle`.
import { istKennung } from '../logic/dokumente/datei';
import { ServerFehler, type ServerClient } from './server/client';

export class QuelleFehler extends Error {}
/** The server cannot be reached (offline, down, no server set up yet). */
export class QuelleNichtErreichbar extends QuelleFehler {}

export interface Dokumentquelle {
  /** The whole content for an identifier; throws `QuelleFehler` when it cannot be delivered. */
  hole(kennung: string): Promise<Uint8Array>;
  /** Whether the server holds this identifier. */
  hat(kennung: string): Promise<boolean>;
  /** Hands a content to the server under its identifier. */
  lege(kennung: string, bytes: Uint8Array): Promise<void>;
}

/** Until a server exists: nothing can be fetched, nothing is held there. */
export const keineQuelle: Dokumentquelle = {
  hole: () => Promise.reject(new QuelleNichtErreichbar('Es ist noch kein Server eingerichtet')),
  hat: () => Promise.resolve(false),
  lege: () => Promise.reject(new QuelleNichtErreichbar('Es ist noch kein Server eingerichtet')),
};

const unterwegs = (e: unknown): QuelleFehler =>
  e instanceof ServerFehler && ['netz', 'server', 'zu-viele-anfragen', 'gesperrt'].includes(e.art)
    ? new QuelleNichtErreichbar(e.message)
    : e instanceof ServerFehler
      ? new QuelleFehler(
          e.art === 'nicht-gefunden' ? 'Der Server kennt dieses Dokument nicht' : e.message,
        )
      : new QuelleFehler(e instanceof Error ? e.message : String(e));

/**
 * The club's server as the source of documents. Only transport: the check of the content against its
 * identifier stays in the cache (`io/dokumentcache.ts`), which never trusts what a source hands out.
 */
export function serverQuelle(
  client: Pick<ServerClient, 'dokumentHolen' | 'dokumentDa' | 'dokumentLegen'>,
): Dokumentquelle {
  return {
    hole: (kennung) =>
      client.dokumentHolen(kennung).catch((e: unknown) => Promise.reject(unterwegs(e))),
    hat: (kennung) =>
      client.dokumentDa(kennung).catch((e: unknown) => Promise.reject(unterwegs(e))),
    lege: (kennung, bytes) =>
      client
        .dokumentLegen(kennung, bytes as Uint8Array<ArrayBuffer>)
        .catch((e: unknown) => Promise.reject(unterwegs(e))),
  };
}

let aktuell: Dokumentquelle = keineQuelle;
/**
 * The source the pages use; set once the server connection exists — by the runner (`Betrieb`) with its own
 * client, which holds the user's session at the server (SRV-13: with the club's rights a fresh client gets 401).
 */
export const aktuelleQuelle = (): Dokumentquelle => aktuell;
export function quelleSetzen(q: Dokumentquelle): void {
  aktuell = q;
}

/** In-memory source for tests: counts calls, can delay, fail or hand out wrong bytes. */
export class FakeQuelle implements Dokumentquelle {
  readonly inhalte = new Map<string, Uint8Array>();
  holeAufrufe: string[] = [];
  /** Waits this long before answering (lets tests overlap calls). */
  verzoegerungMs = 0;
  /** Set to make every call fail as „not reachable“. */
  offline = false;
  /** Answers with these bytes instead of the stored ones (a damaged or foreign delivery). */
  falscheBytes: Uint8Array | undefined;

  private async warte(): Promise<void> {
    if (this.verzoegerungMs > 0) await new Promise((r) => setTimeout(r, this.verzoegerungMs));
    if (this.offline) throw new QuelleNichtErreichbar('Der Server ist nicht erreichbar');
  }
  async hole(kennung: string): Promise<Uint8Array> {
    this.holeAufrufe.push(kennung);
    await this.warte();
    if (this.falscheBytes) return this.falscheBytes;
    const b = this.inhalte.get(kennung);
    if (!b) throw new QuelleFehler('Der Server kennt dieses Dokument nicht');
    return b;
  }
  async hat(kennung: string): Promise<boolean> {
    await this.warte();
    return this.inhalte.has(kennung);
  }
  async lege(kennung: string, bytes: Uint8Array): Promise<void> {
    await this.warte();
    if (!istKennung(kennung)) throw new QuelleFehler('Ungültige Kennung');
    this.inhalte.set(kennung, bytes);
  }
}
