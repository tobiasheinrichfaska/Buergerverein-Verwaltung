# Abgleich ohne Server und Vorschläge

Stand 19.11.2026. Getestet wird die gebaute Datei `dist/index.html` mit dem Beispielverein. Zwei
Geräte simulieren Sie mit zwei Browserprofilen (oder einem normalen und einem privaten Fenster).

## MT-03-01: Änderungen exportieren

1. Im Profil „B“ unter „Mitglieder“ bei einer Person einen Nachnamen ändern (neuer Wert ab einem Tag).
2. Seite „Abgleich“: Gerätename `geraet-b`, Passphrase `test123`, „Änderungen exportieren (Datei)“.

**Erwartet:** Eine Datei `abgleich-geraet-b-….verschluesselt.json` wird gespeichert; Meldung „1 Änderungen
in 1 Objekten exportiert (verschlüsselt)“. Die Datei zeigt im Texteditor keine Namen. Ein zweiter Export
mit „nur seit dem letzten Export“ meldet „Keine neuen Änderungen zu exportieren.“

## MT-03-02: Datei einlesen

1. Im Profil „A“ Seite „Abgleich“, Passphrase `test123`, „Datei einlesen …“, die Datei wählen.
2. Dieselbe Datei noch einmal einlesen.
3. Mit falscher Passphrase einlesen. Danach eine Datei mit von Hand geändertem Inhalt einlesen.

**Erwartet:** 1. „1 neue Vorschläge, 0 schon bekannt, 0 abgelehnt“; der Nachname der Person ist noch
unverändert. 2. „0 neue Vorschläge, 1 schon bekannt“. 3. „Entschlüsseln fehlgeschlagen: falsche
Passphrase oder beschädigte Datei“ bzw. „Prüfsumme … stimmt nicht“; nichts wird eingetragen.

## MT-03-03: Vorschläge prüfen, bearbeiten, übernehmen

1. Seite „Vorschläge“ öffnen: Der Vorschlag zeigt Person, Feld „Nachname“, Wer und Wann.
2. „Prüfen“: drei Ansichten (vorher, jetzt, vorgeschlagen). Den vorgeschlagenen Wert ändern, „Übernehmen“.
3. Einen zweiten Vorschlag mit „Verwerfen“ ablehnen.
4. Vor dem Übernehmen den Nachnamen derselben Person in A anders ändern, dann prüfen.

**Erwartet:** 2. Die Person hat den bearbeiteten Nachnamen; der Vorschlag verschwindet aus der Liste; im
Verlauf der Person steht die Änderung mit dem ursprünglichen Urheber. 3. Der Vorschlag verschwindet, der
Bestand bleibt. 4. „inzwischen geändert“ mit dem Hinweis „bitte genau prüfen“.

## MT-03-04: Halb getipptes Datum in einem Vorschlag

Die Regel ist automatisch getestet (`tests/logic/abgleich/vorschlag-bearbeitung.test.ts`). Hier nur die Anzeige.

1. Einen offenen Vorschlag mit Gültigkeit aufklappen und bei „bis“ mit der Tastatur nur das Jahr `0002` tippen.
   Die Seite bleibt stehen (kein Fehlerbildschirm). Rot erscheint „Eingabe unvollständig oder ungültig: … „Übernehmen“ ist gesperrt, bis die Eingabe stimmt.“; „Übernehmen“ ist grau.
2. Das Datum vollständig und nach „ab“ eintragen.
   Die rote Meldung verschwindet, „Übernehmen“ ist wieder aktiv.
