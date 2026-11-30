// The catalogue of an evaluation: which sources exist and which columns each offers. An
// evaluation is data (see `definition.ts`) that names only ids from here.

export type Quelle = 'mitglieder' | 'personen' | 'beitragszuordnungen' | 'buchungen';
export const QUELLEN: readonly Quelle[] = [
  'mitglieder',
  'personen',
  'beitragszuordnungen',
  'buchungen',
];
export const QUELLEN_TEXT: Readonly<Record<Quelle, string>> = {
  mitglieder: 'Mitglieder (eine Zeile je Mitgliedschaftsteilnahme)',
  personen: 'Personen',
  beitragszuordnungen: 'Beitragszuordnungen',
  buchungen: 'Buchungen (Beitragskonto)',
};

/**
 * `text`: text; `zahl`: whole number; `datum`: day `JJJJ-MM-TT`; `betrag`: amount in cent (shown as euro).
 */
export type Spaltenart = 'text' | 'zahl' | 'datum' | 'betrag';

export interface Spaltenkatalog {
  readonly id: string;
  readonly name: string;
  readonly art: Spaltenart;
}

const t = (id: string, name: string): Spaltenkatalog => ({ id, name, art: 'text' });
const d = (id: string, name: string): Spaltenkatalog => ({ id, name, art: 'datum' });
const z = (id: string, name: string): Spaltenkatalog => ({ id, name, art: 'zahl' });
const e = (id: string, name: string): Spaltenkatalog => ({ id, name, art: 'betrag' });

const PERSON: readonly Spaltenkatalog[] = [
  t('nummer', 'Nummer'),
  t('name', 'Name'),
  t('nachname', 'Nachname'),
  t('vorname', 'Vorname'),
  t('strasse', 'Straße'),
  t('plz', 'PLZ'),
  t('ort', 'Ort'),
  t('email', 'E-Mail'),
  t('telefon', 'Telefon'),
  t('mobil', 'Mobil'),
  d('geburtsdatum', 'Geburtsdatum'),
  z('alter', 'Alter'),
  t('iban', 'IBAN'),
];

export const KATALOG: Readonly<Record<Quelle, readonly Spaltenkatalog[]>> = {
  mitglieder: [
    ...PERSON,
    t('art', 'Mitgliedschaftsart'),
    t('rolle', 'Rolle'),
    d('eintritt', 'Eintritt'),
    d('austritt', 'Austritt'),
    t('beitragsart', 'Beitragsart'),
    e('jahresbeitrag', 'Jahresbeitrag'),
    e('saldo', 'Saldo'),
    t('ehrungen', 'Ehrungen'),
    // Ja/Nein as text; „GS“ is an SPG honour kind (birthday mentioned in the club magazine), its meaning for the club is
    // still open, hence the neutral name
    t('ehrungGs', 'Ehrung GS (Veröffentlichung)'),
  ],
  personen: [...PERSON, t('geschlecht', 'Geschlecht'), t('geloescht', 'Gelöscht am')],
  beitragszuordnungen: [
    t('nummer', 'Nummer'),
    t('name', 'Name'),
    t('beitragsartCode', 'Beitragsart (Code)'),
    t('beitragsart', 'Beitragsart'),
    e('satz', 'Jahresbeitrag'),
    t('zahlweise', 'Zahlweise'),
    t('status', 'Status'),
    d('seit', 'Seit'),
  ],
  buchungen: [
    t('nummer', 'Nummer'),
    t('name', 'Name'),
    d('datum', 'Datum'),
    t('buchungsart', 'Buchungsart'),
    e('betrag', 'Betrag'),
    t('text', 'Buchungstext'),
  ],
};

export const spaltenDerQuelle = (q: Quelle): readonly Spaltenkatalog[] => KATALOG[q];

export function spalteFinden(q: Quelle, id: string): Spaltenkatalog | undefined {
  return KATALOG[q].find((s) => s.id === id);
}

export type Operator =
  | 'gleich'
  | 'ungleich'
  | 'enthaelt'
  | 'groesser'
  | 'kleiner'
  | 'leer'
  | 'nichtLeer'
  | 'zwischen'
  | 'aktiv';

export const OPERATOREN: readonly Operator[] = [
  'gleich',
  'ungleich',
  'enthaelt',
  'groesser',
  'kleiner',
  'leer',
  'nichtLeer',
  'zwischen',
  'aktiv',
];

export const OPERATOR_TEXT: Readonly<Record<Operator, string>> = {
  gleich: 'ist gleich',
  ungleich: 'ist nicht gleich',
  enthaelt: 'enthält',
  groesser: 'ist größer als',
  kleiner: 'ist kleiner als',
  leer: 'ist leer',
  nichtLeer: 'ist nicht leer',
  zwischen: 'liegt zwischen (einschließlich)',
  aktiv: 'ist Mitglied am Stichtag',
};

/** Which operators a column kind allows (`aktiv` belongs to no column). */
export const OPERATOREN_JE_ART: Readonly<Record<Spaltenart, readonly Operator[]>> = {
  text: ['gleich', 'ungleich', 'enthaelt', 'leer', 'nichtLeer'],
  zahl: ['gleich', 'ungleich', 'groesser', 'kleiner', 'zwischen', 'leer', 'nichtLeer'],
  datum: ['gleich', 'ungleich', 'groesser', 'kleiner', 'zwischen', 'leer', 'nichtLeer'],
  betrag: ['gleich', 'ungleich', 'groesser', 'kleiner', 'zwischen', 'leer', 'nichtLeer'],
};
