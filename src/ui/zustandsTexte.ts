// UI-19: texts that depend on the state of this device or build. They used to say „there is no club server
// yet“ and pointed to a page „SPG einlesen“ that the tree no longer has.

/** „Wo Ihre Daten liegen“ on „Meine Daten“: with or without the club's server. */
export function datenOrt(imVerein: boolean): string {
  return imVerein
    ? 'Der Mitgliederbestand liegt verschlüsselt im Speicher dieses Browsers auf diesem Gerät. Dieses Gerät gleicht sich mit dem Vereinsserver ab: Es sendet seine Änderungen dorthin und holt die der anderen Geräte, als verschlüsselte, signierte Pakete, die der Server nicht lesen kann. Eine Sicherungsdatei erstellen Sie trotzdem unter „Ich › Sicherung“.'
    : 'Der Mitgliederbestand liegt verschlüsselt im Speicher dieses Browsers auf diesem Gerät. Dieses Gerät benutzt keinen Vereinsserver; es wird nichts ins Netz gesendet. Wird der Browser-Speicher gelöscht (zum Beispiel in einem privaten Fenster oder durch „Websitedaten löschen“), ist der Bestand weg. Eine Sicherungsdatei erstellen Sie unter „Ich › Sicherung“.';
}

/** Where a backup of the earlier program is read in: only a build with an import module can. */
export function uebernahmeText(mitImportmodul: boolean): string {
  return mitImportmodul
    ? 'Eine Sicherung des bisherigen Programms lesen Sie unter „Übernahme › Import“ ein.'
    : 'In dieser Fassung ist kein Importmodul eingebaut; eine eigene Sicherung spielen Sie unter „Ich › Sicherung“ ein.';
}

/** The stored stock cannot be read: say why, and that it stays untouched. */
export function unlesbarText(grund: string): string {
  return `Der gespeicherte Bestand ist nicht lesbar (${grund}). Er bleibt unverändert gespeichert; bis dahin zeigt die App den Beispielverein. Mehr unter „Ich › Hilfe“, Abschnitt „Speicher voll“.`;
}

/** A hint kept for one user (R5A-5): the server's word on the start passphrase. */
export interface BenutzerHinweis {
  readonly kennung: string;
  readonly text: string;
}

/** The hint to show to the user logged in now: only the one kept for that same user. */
export function hinweisFuer(
  h: BenutzerHinweis | undefined,
  benutzer: string | undefined,
): string | undefined {
  return h !== undefined && benutzer !== undefined && h.kennung === benutzer ? h.text : undefined;
}
