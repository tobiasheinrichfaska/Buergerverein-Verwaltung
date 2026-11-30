// Creating a user of the club (UI-8): first the signed transaction (the user in the club's stock), then — with
// a start passphrase — the login on this device and the key hand-over. When the second part fails, the user
// exists in the club already: the message must be an error, the inputs stay, and a second „Anlegen“ only
// repeats the part that is missing (the club part would be refused as a duplicate).

export type TeilErgebnis =
  | { readonly ok: true; readonly hinweis?: string }
  | { readonly ok: false; readonly fehler: string };

export interface AnlegenErgebnis {
  readonly art: 'ok' | 'fehler';
  readonly text: string;
  /** Clear the inputs (only when everything went through). */
  readonly leeren: boolean;
}

export async function benutzerAnlegenAblauf(o: {
  /** The identifier as typed (trimmed and lower-cased for the message). */
  readonly kennung: string;
  /** Is a user with this identifier already in the club's stock (an earlier attempt)? */
  readonly schonImVerein: boolean;
  readonly startPassphrase: string;
  readonly imVereinAnlegen: () => Promise<unknown>;
  readonly aufDiesemGeraet: () => Promise<TeilErgebnis>;
}): Promise<AnlegenErgebnis> {
  const k = o.kennung.trim().toLowerCase();
  if (!o.schonImVerein) await o.imVereinAnlegen();
  else if (o.startPassphrase === '')
    return {
      art: 'fehler',
      text: `Benutzer „${k}“ gibt es im Verein schon.`,
      leeren: false,
    };
  if (o.startPassphrase === '')
    return {
      art: 'ok',
      text: `Benutzer „${k}“ ist im Verein angelegt. Ohne Start-Passphrase gibt es keine Anmeldung am Vereinsserver; der Benutzer legt sie auf seinem Gerät fest.`,
      leeren: true,
    };
  const r = await o.aufDiesemGeraet();
  if (!r.ok)
    return {
      art: 'fehler',
      text: `Benutzer „${k}“ ist im Verein angelegt, aber auf diesem Gerät nicht: ${r.fehler} Die Anmeldung am Vereinsserver ist nicht eingerichtet. Die Eingaben bleiben stehen; nach dem Beheben noch einmal „Anlegen“ – dann wird nur dieser Teil wiederholt.`,
      leeren: false,
    };
  return {
    art: 'ok',
    text: `Benutzer „${k}“ ist im Verein angelegt. ${r.hinweis ?? ''}`.trim(),
    leeren: true,
  };
}
