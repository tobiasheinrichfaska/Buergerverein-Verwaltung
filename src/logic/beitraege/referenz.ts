// References banks write when there is none. Such a placeholder stands in many unrelated transactions, so
// it must never match anything: it counts as empty. Pure; imports nothing.

const PLATZHALTER = new Set(['notprovided', 'nonref', 'not provided', 'n/a', 'na']);

/** The reference without surrounding blanks; empty for a placeholder. */
export const referenzWert = (s: string): string =>
  PLATZHALTER.has(s.trim().toLowerCase()) ? '' : s.trim();
