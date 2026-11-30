// Country tables for the checks. The SEPA tables (IBAN length, territories, ISO country codes) live in
// the module `sepa-lastschrift`; only the postcode formats are the app's own.

// Formats of postcodes abroad by country sign (N = digit, A = letter, anything else itself).
// Source: Fragebogen repo, src/logic/data/plzFormate.ts (Gemeinsames Rundschreiben „Meldeverfahren
// zur Sozialversicherung“, Anlage 18, DBAN026).
export const PLZ_FORMATE: Readonly<Record<string, string>> = {
  A: 'NNNN',
  B: 'NNNN',
  CDN: 'ANA NAN',
  CH: 'NNNN',
  DK: 'NNNN',
  F: 'NNNNN',
  NL: 'NNNN AA',
  PL: 'NN-NNN',
  CZ: 'NNN NN',
  L: 'NNNN',
  BG: 'NNNN',
  EST: 'NNNNN',
  GR: 'NNN NN',
  E: 'NNNNN',
  HR: 'NNNNN',
  I: 'NNNNN',
  CY: 'NNNN',
  LV: 'NNNN',
  LT: 'NNNNN',
  H: 'NNNN',
  M: 'AAA NNNN',
  P: 'NNNN-NNN',
  RO: 'NNNNNN',
  SLO: 'NNNN',
  SK: 'NNN NN',
  FIN: 'NNNNN',
  S: 'NNN NN',
};
