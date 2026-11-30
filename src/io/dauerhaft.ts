// SPE-7: without a club server the browser's storage holds the only copy of the stock. Once a real stock is
// on this device, the browser is asked to keep it (not to clear it under storage pressure); a refusal is
// shown, so the user knows the backup file is the safeguard.
import { requestPersistence, type StorageNavigator } from 'local-vault';

export const NICHT_DAUERHAFT =
  'Hinweis: Der Browser hat nicht zugesagt, die Vereinsdaten auf diesem Gerät dauerhaft aufzubewahren – bei Speichermangel darf er sie löschen. Bitte regelmäßig unter „Sicherung“ eine Sicherung speichern.';

/** Asks once; `undefined` when the browser keeps the data, else the notice to show. */
export async function dauerhaftAnfragen(nav?: StorageNavigator): Promise<string | undefined> {
  const ok = nav === undefined ? await requestPersistence() : await requestPersistence(nav);
  return ok ? undefined : NICHT_DAUERHAFT;
}
