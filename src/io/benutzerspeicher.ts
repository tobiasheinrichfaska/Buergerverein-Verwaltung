// The users of this device in the same IndexedDB as the stock (`io/ablage`), under their own key
// `benutzer`. Only hashes are stored. The stock's key is never touched.
import type { Kasten } from './ablage';
import { istHash } from '../logic/benutzer/hash';
import type { Benutzer, Benutzerliste } from '../logic/benutzer/benutzer';

export const PLATZ_BENUTZER = 'benutzer';

export class BenutzerSpeicherFehler extends Error {}

function pruefen(roh: unknown): Benutzer {
  const o = roh as Partial<Record<keyof Benutzer, unknown>> | null;
  if (
    !o ||
    typeof o.kennung !== 'string' ||
    typeof o.anzeigename !== 'string' ||
    !istHash(o.hash) ||
    !Number.isInteger(o.fehlversuche) ||
    (o.fehlversuche as number) < 0 ||
    !Number.isFinite(o.letzterFehlversuch) ||
    (o.letzterFehlversuch as number) < 0 ||
    (o.passphraseAendernNoetig !== undefined && typeof o.passphraseAendernNoetig !== 'boolean')
  )
    throw new BenutzerSpeicherFehler('Die gespeicherte Benutzerliste ist nicht lesbar.');
  return {
    kennung: o.kennung,
    anzeigename: o.anzeigename,
    hash: o.hash,
    fehlversuche: o.fehlversuche as number,
    letzterFehlversuch: o.letzterFehlversuch as number,
    ...(o.passphraseAendernNoetig === true ? { passphraseAendernNoetig: true } : {}),
  };
}

/** The stored list (empty if nothing is stored yet); throws `BenutzerSpeicherFehler` if unreadable. */
export async function benutzerLaden(k: Kasten): Promise<Benutzerliste> {
  const da = await k.get(PLATZ_BENUTZER);
  if (da === undefined) return [];
  if (!Array.isArray(da))
    throw new BenutzerSpeicherFehler('Die gespeicherte Benutzerliste ist nicht lesbar.');
  return da.map(pruefen);
}

export function benutzerSpeichern(k: Kasten, liste: Benutzerliste): Promise<void> {
  return k.put(
    PLATZ_BENUTZER,
    liste.map((b) => ({ ...b })),
  );
}
