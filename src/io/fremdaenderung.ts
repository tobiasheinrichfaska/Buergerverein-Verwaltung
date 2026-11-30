// Another window of the app (same browser, same device) changed what this window works on: it gave up the
// device's data (deadline, block, reset) or changed the users / a passphrase. This window's data key and its
// view are then of the old state; going on silently could write under a dead key into the fresh storage. So the
// vault of this window is closed at once and the screen says what happened. What the screen does with it
// (reload, back to the login) is up to the page.
import type { Tresor } from './tresor';

export interface FremdHinweis {
  readonly art: 'startAnew' | 'keys';
  /** The notice for the screen (German). */
  readonly text: string;
  /** The data of this window are gone: the page must be loaded anew (no way back to the login form). */
  readonly neuLaden: boolean;
}

export const HINWEIS_GELOESCHT =
  'Die Daten dieses Geräts wurden in einem anderen Fenster gelöscht – bitte neu laden.';
export const HINWEIS_BENUTZER =
  'Benutzer wurden in einem anderen Fenster geändert – bitte neu anmelden.';

/**
 * Listens for changes made by other windows. Closes the vault first (`schliessen` ends the session at once:
 * worker, server login), then reports. After a wipe later events add nothing (one notice, one reload). The
 * vault does not announce a change back to the window that made it, so this window's own wipe is silent.
 * Returns the function that ends the listening.
 */
export function fremdeAenderungAbonnieren(
  tresor: Tresor,
  bei: (hinweis: FremdHinweis) => void,
): () => void {
  let geloescht = false;
  return tresor.beiFremderAenderung((art) => {
    if (geloescht) return;
    if (art === 'startAnew') {
      geloescht = true;
      void tresor.schliessen().then(() => bei({ art, text: HINWEIS_GELOESCHT, neuLaden: true }));
    } else {
      void tresor
        .schliessen({ ringNeuLesen: true })
        .then(() => bei({ art, text: HINWEIS_BENUTZER, neuLaden: false }));
    }
  });
}
