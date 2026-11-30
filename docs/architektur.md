# Architektur in Kürze

**Daten.** Jedes Feld ist eine Liste von Einträgen mit Gültigkeit (`gueltigAb`, `gueltigBis`); eine Änderung speichert
die ganze Liste vorher und nachher. Personen und Mitgliedschaften sind getrennt, Familienmitgliedschaften gibt es.

**Geräte und Server.** Jedes Gerät hält den Bestand verschlüsselt: Der Datenschlüssel liegt in einem Tresor (Paket `local-vault`, Benutzermodus), je Benutzer mit dessen Passphrase eingewickelt; Bestand und Dokumente sind Blobs darin (IndexedDB). Der Server
ist nur Austauschpunkt und Sicherung: Er speichert verschlüsselte, signierte Pakete in der Reihenfolge ihres Eingangs,
Vollstände und Dokumente. Er prüft keine Fachregeln und kann nichts lesen.

**Schreiben.** Es gibt **eine Schreibsperre für die ganze App**: nur wer sie hält, darf Pakete anfügen. Sie endet
5 Minuten nach dem letzten Kontakt. Für die Arbeit ohne Verbindung gibt es eine **Offline-Sperre**, die ein anderer
Nutzer mit Schreibrecht aufheben kann; die Änderungen des früheren Halters kommen dann als Vorschläge.
Jeder Nutzer hat ein Leserecht und ein Schreibrecht.

**Sicherung.** Ein Gerät mit der Sperre legt Vollstände ab; behalten werden die letzten 4 Tage, 4 Wochen und 12 Monate.
Pakete löscht der Server nie: Er kann weder feststellen, ob jedes Gerät sie schon übernommen hat, noch ob ein zweites
Gerät einen Vollstand bestätigt hat (Entscheidung 27.11.2026). Mehr Speicher am Server ist dafür in Kauf genommen.

**Fristen.** Ein Gerät, das 10 Tage keinen Kontakt zum Server hatte, löscht seine Daten, ohne gesperrt zu sein. Es holt
sich nach der Anmeldung den Stand neu; den Datenschlüssel des Benutzers hält der Server nur eingewickelt und gibt ihn
nur bei richtiger Anmeldung heraus.

**Bibliotheken.** Selbständige Bausteine haben eigene öffentliche Repos und werden als Git-Abhängigkeit mit festem Commit eingebunden; die App nutzt sie über dünne Adapter. Dazu gehören `sepa-lastschrift` (SEPA-Lastschrift, pain.008) und `e-rechnung-schreiber` (E-Rechnung).

**Navigation.** Die Räder („Reibräder“) kommen aus dem öffentlichen Paket `rad-navi`. Den verschlüsselten Speicher liefert `local-vault`.

**Hilfe.** Die Online-Hilfe ist Daten: Themen in Aufgabenbereichen (`src/daten/hilfe/`), je Thema Zweck, Schritte mit
den genauen Knopf- und Feldnamen, Hinweise und was noch nicht geht. Die Orte der App (jede Seite des Baums, die Reiter
mit eigenem Recht, die Unterseiten wie das geöffnete Mitglied und die Anmeldung) und das Suchen, Ordnen und Prüfen
stehen in `src/logic/hilfe/`. Jeder Ort hat genau ein Thema; ein Test schlägt fehl, wenn eine neue Seite, ein neuer
Reiter oder eine neue Unterseite keins hat, und wenn ein Name in „…“ nicht im Quelltext steht. Die Oberfläche
(`src/ui/hilfe/`) legt die Hilfe als Fenster über die Seite, die dabei stehen bleibt (keine Eingabe geht verloren); der
Anbieter umschließt die ganze App, so geht die Hilfe vor der Anmeldung, ohne Rechte und im Lesemodus. Seiten melden sich
als Ort (Ebene 0), Reiter und Unterseiten darüber (Ebene 1); „Hilfe zu dieser Seite“ öffnet das Thema des tiefsten
gemeldeten Orts, die Mitte des unteren Rades und die Seite „Hilfe“ das Inhaltsverzeichnis. Ändert sich eine Seite, ändert
sich ihr Thema im selben Commit.

Einzelheiten zum Server: `server/README.md`.
