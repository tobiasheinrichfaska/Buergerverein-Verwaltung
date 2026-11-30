// CSV writing shared by the reports (birthday list, evaluations): semicolon-separated, CRLF lines, the
// caller adds the UTF-8 BOM when saving.

/** Quotes a cell when needed. */
export function csvQuoten(s: string): string {
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * A text cell. One starting with = + - @ (or a tab / carriage return) would be run as a formula by
 * spreadsheets, so it gets a leading apostrophe.
 */
export function csvZelle(s: string): string {
  const sicher = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return csvQuoten(sicher);
}

/** A cell that is a plain number (formatted by the caller, may start with a minus): not escaped. */
export const csvZahl = (s: string): string => csvQuoten(s);

/** Joins cells (already escaped) to a line; lines end with CRLF. */
export const csvZeilen = (zeilen: readonly (readonly string[])[]): string =>
  zeilen.map((z) => z.join(';')).join('\r\n') + '\r\n';
