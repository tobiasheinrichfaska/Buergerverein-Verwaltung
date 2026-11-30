// Writes to the device store still under way (SPE-5): the stock after a change or a restored backup, the
// document files of a backup. While one is open, closing the tab warns and logging out asks first, because
// what was not written yet is gone afterwards (the old stock stays, silently).

let offen = 0;

/** Counts `p` as an open write until it settles; returns `p`. */
export function schreibvorgang<T>(p: Promise<T>): Promise<T> {
  offen++;
  const fertig = () => {
    offen--;
  };
  p.then(fertig, fertig);
  return p;
}

export const schreibvorgaengeOffen = (): boolean => offen > 0;

export const ABMELDEN_RUECKFRAGE =
  'Es wird noch gespeichert. Wer jetzt abmeldet oder die Seite schließt, verliert, was noch nicht gespeichert ist (z. B. eine eben eingespielte Sicherung). Trotzdem abmelden?';

/** Logs out at once when nothing is being written, else only after the user confirmed. */
export function abmeldenNachRueckfrage(
  abmelden: () => void,
  fragen: (text: string) => boolean = (t) => window.confirm(t),
): void {
  if (schreibvorgaengeOffen() && !fragen(ABMELDEN_RUECKFRAGE)) return;
  abmelden();
}

export const EINSPIELEN_LAEUFT =
  'Sicherung wird eingespielt … Bitte die Seite nicht schließen und nicht abmelden, bis hier „Sicherung eingespielt ✓“ steht.';

/**
 * The line after „Ja, Bestand ersetzen“: the tick only once the stock is stored and the document files are
 * through. `dateien`: `undefined` while the files are being written, else their result text ('' for none).
 */
export function einspielenStatus(
  dateien: string | undefined,
  speicher: { readonly art: string; readonly grund?: string },
  wirdGespeichert: string,
): { readonly art: 'laeuft' | 'fertig' | 'fehler'; readonly text: string } {
  if (speicher.art === 'nicht-gespeichert' && speicher.grund !== wirdGespeichert)
    return {
      art: 'fehler',
      text: `Sicherung nicht gespeichert: ${speicher.grund ?? ''}. Beim nächsten Anmelden ist der alte Bestand da.`,
    };
  if (dateien === undefined || speicher.art !== 'gespeichert')
    return { art: 'laeuft', text: EINSPIELEN_LAEUFT };
  return { art: 'fertig', text: `Sicherung eingespielt ✓${dateien && ` (${dateien})`}` };
}

/** For `beforeunload`: asks the browser to warn while a write is open. */
export function verlassenWarnen(e: { preventDefault(): void; returnValue?: unknown }): void {
  if (!schreibvorgaengeOffen()) return;
  e.preventDefault();
  e.returnValue = '';
}
