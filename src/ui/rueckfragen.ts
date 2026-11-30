// Questions before an action that ends, takes back, removes or discards something (UI-12, UI-13, UI-26):
// one click used to do it at once. Each text names what is affected and, where there is one, the day.

export type Fragen = (text: string) => boolean;

const imBrowser: Fragen = (t) => window.confirm(t);

const datum = (t: string) => `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`;

/** True when the user confirmed `text`; the pages return early otherwise. */
export const bestaetigt = (text: string, fragen: Fragen = imBrowser): boolean => fragen(text);

export const RUECKFRAGE = {
  beitragsartBeenden: (code: string, bezeichnung: string, letzterTag: string) =>
    `Beitragsart ${code}${bezeichnung ? ` („${bezeichnung}“)` : ''} mit dem ${datum(letzterTag)} beenden? Danach wird sie nicht mehr berechnet und nicht mehr angeboten.`,
  zuordnungBeenden: (code: string, letzterTag: string) =>
    `Zuordnung ${code} mit dem ${datum(letzterTag)} (letzter Tag) beenden? Danach wird dieser Beitrag für die Mitgliedschaft nicht mehr berechnet.`,
  zuordnungZuruecknehmen: (code: string, ab: string) =>
    `Zuordnung ${code} ab ${datum(ab)} zurücknehmen? Sie hat noch nicht begonnen und wird nie berechnet.`,
  austrittZuruecknehmen: (namen: string, austritt: string) =>
    `Austritt${namen ? ` von ${namen}` : ''} zum ${datum(austritt)} zurücknehmen? Die Mitgliedschaft läuft dann ohne Ende weiter.`,
  vorgangVerwerfen: (vorgang: string) =>
    `Alle Vorschläge des Vorgangs ${vorgang} verwerfen? Sie werden nicht übernommen.`,
  vorschlagVerwerfen: (objekt: string, feld: string) =>
    `Vorschlag für ${objekt}, ${feld} verwerfen? Er wird nicht übernommen.`,
  benutzerSperren: (name: string, kennung: string) =>
    `Benutzer ${name} (${kennung}) sperren? Er kann danach im Verein nichts mehr ändern, bis er entsperrt wird; der Vereinsschlüssel wird gewechselt.`,
  dokumentartBeenden: (art: string, letzterTag: string) =>
    `Dokumentart „${art}“ mit dem ${datum(letzterTag)} nicht mehr anbieten? Abgelegte Dokumente dieser Art bleiben.`,
  vertrauenEntziehen: (name: string) =>
    `„${name}“ aus den vertrauten Geräten entfernen? Seine Dateien werden danach wie die eines unbekannten Absenders behandelt.`,
  einwilligungWiderrufen: (bezeichnung: string, ab: string) =>
    `Einwilligung „${bezeichnung}“ ab ${datum(ab)} als widerrufen erfassen?`,
  klartextExport: () =>
    'Ohne Passphrase wird die Datei unverschlüsselt gespeichert: Wer sie bekommt, kann Namen, Anschriften und Bankverbindungen lesen. Trotzdem unverschlüsselt exportieren?',
  entwurfVerwerfen: () =>
    'Der Entwurf hat nicht gespeicherte Änderungen. Verwerfen und weitermachen?',
} as const;
