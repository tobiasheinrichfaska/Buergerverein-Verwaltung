// The name of this device in the device list: checking the name and changing it in the list.
import type { Geraet } from './uebersicht';

export const NAME_MAX = 60;

/** Control, format (zero-width, bidi overrides), line and paragraph separators: invisible or layout-changing. */
const UNZULAESSIG = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

/** An error text (German), or `undefined`: 1–60 characters, no control, format or separator characters. */
export function geraetenamePruefen(name: string): string | undefined {
  const t = name.trim();
  if (t === '') return 'Bitte einen Namen für das Gerät eingeben.';
  if ([...t].length > NAME_MAX) return `Der Name darf höchstens ${NAME_MAX} Zeichen haben.`;
  if (UNZULAESSIG.test(t)) return 'Der Name enthält Steuer- oder unsichtbare Zeichen.';
  return undefined;
}

/**
 * A device name read back from the store: cut to the limit; a name with characters not allowed
 * (or empty after trimming) is replaced by „Gerät“ and the device id.
 */
export function gespeicherterName(name: string, kennung: string): string {
  const t = name.trim();
  if (t === '' || UNZULAESSIG.test(t)) return `Gerät ${kennung}`;
  return [...t].length > NAME_MAX ? [...t].slice(0, NAME_MAX).join('') : t;
}

/**
 * The list with this device renamed. A device that is not in the list yet is added (`neu` says how);
 * the rest of the list stays as it is.
 */
export function geraetUmbenennen(
  liste: readonly Geraet[],
  kennung: string,
  name: string,
  neu: Omit<Geraet, 'kennung' | 'geraetename'>,
): Geraet[] {
  const fehler = geraetenamePruefen(name);
  if (fehler) throw new Error(fehler);
  const t = name.trim();
  return liste.some((g) => g.kennung === kennung)
    ? liste.map((g) => (g.kennung === kennung ? { ...g, geraetename: t } : g))
    : [...liste, { ...neu, kennung, geraetename: t }];
}
