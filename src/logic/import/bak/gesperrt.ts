// Columns whose values must never be read, whatever table holds them: passwords and keys. The reader
// leaves them out before any value is decoded, so they exist neither in memory nor in the stock.
// This is the general rule by name; an import module adds the list of its source program.
const MUSTER = /passw|kennwort|passphrase|schl[uü]ssel|secret|token/i;

export const gesperrtAllgemein = (spaltenname: string): boolean => MUSTER.test(spaltenname);
