// Whom a bank account belongs to, and the note a payer change leaves (board decisions 9 and 10).

/** Values of the field `lautetAuf` of a bank account (`kontoinhaberName` names someone else, optional). */
export const LAUTET_AUF = ['Mitglied', 'Mitglied und Partner', 'Partner', 'anderer'] as const;

/** What the user confirms at a payer change; stored as the field `zahlerwechselVermerk` of the membership. */
export const ZAHLERWECHSEL_VERMERKE = [
  'Konto lautet auch auf den neuen Zahler',
  'Neues Mandat wird eingeholt',
] as const;
export type ZahlerwechselVermerk = (typeof ZAHLERWECHSEL_VERMERKE)[number];

/** A payer change that needs the user's confirmation before it is carried out. */
export interface Bestaetigung {
  /** „Das Konto lautet auf <A>. Bestätigen: …“ */
  readonly text: string;
  readonly optionen: readonly ZahlerwechselVermerk[];
}
