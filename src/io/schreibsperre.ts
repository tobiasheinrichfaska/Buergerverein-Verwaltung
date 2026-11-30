// ---- write lock of a tab that only reads (owner decision 2026-11-20) ------------------------------------------
// Besides the disabled fields, a change is still refused when it is saved: every write to the store of a
// reading tab is refused here, whatever page or module tries it. Only the slots a reading tab needs
// stay open: login counters and the device's own bookkeeping. Every write to the vault (the encrypted
// pieces: stock, documents, outbox, club key) is refused, without exception.

export class NurLesenFehler extends Error {
  constructor(
    text = 'Nicht gespeichert: dieser Tab ist nur zum Lesen, die App ist in einem anderen Tab geöffnet.',
  ) {
    super(text);
  }
}

// Read-only mode of the write lock (decision F′, 2026-11-21): without the lock of the club's server the
// pages only read. Unlike the tab flag it does NOT stop the store from taking what the sync downloads: the
// device keeps following the club; only changes the user starts are refused (the fields are disabled, the
// action functions check it).
let serverLesemodus = false;

/** Set by the write-lock service whenever this device may not write (no lock held) or may again. */
export function serverLesemodusSetzen(an: boolean): void {
  serverLesemodus = an;
}

/** Does the write lock keep this device from changing the stock? */
export const serverLesemodusAktiv = (): boolean => serverLesemodus;

/** The refusal for a change the user starts without holding the write lock; `undefined` when it is allowed. */
export function aenderungVerweigert(): NurLesenFehler | undefined {
  return serverLesemodus
    ? new NurLesenFehler(
        'Nicht gespeichert: Du hast die Schreibsperre nicht – bitte oben „Schreiben“ wählen.',
      )
    : undefined;
}

// SPE-10: also the counter of the signed calls (the lock's sign of life) and the deletion marker: the device
// lock must work in a reading tab too
const AUCH_BEIM_LESEN =
  /^(benutzer$|geraet:(kennung|letzteNutzung|letzterKontakt|gesperrtVomServer|uhrZurueckGesehen|serverZaehler|geloeschtWegenSperre)$)/;
let nurLesen = false;
let sperrLoeschungen = 0;

/**
 * SPE-10: the deletion of the device lock (`datenBeiSperreLoeschen`) is never refused by the tab flag: a block by
 * the club must wipe the data also when the tab in front only reads.
 */
export async function sperrLoeschung<T>(f: () => Promise<T>): Promise<T> {
  sperrLoeschungen++;
  try {
    return await f();
  } finally {
    sperrLoeschungen--;
  }
}

/** Set by the stock provider whenever this tab becomes a reading or a writing tab. */
export function schreibsperreSetzen(an: boolean): void {
  nurLesen = an;
}

/** Does this tab only read (another tab writes)? */
export const schreibsperreAktiv = (): boolean => nurLesen;

/** Throws for a write to a plain store key while this tab only reads (login counters and device bookkeeping stay open). */
export const schreibenPruefen = (schluessel: string): void => {
  if (nurLesen && sperrLoeschungen === 0 && !AUCH_BEIM_LESEN.test(schluessel))
    throw new NurLesenFehler();
};

/** Throws for any write to the vault (every encrypted piece) while this tab only reads. */
export const tresorSchreibenPruefen = (): void => {
  if (nurLesen && sperrLoeschungen === 0) throw new NurLesenFehler();
};
