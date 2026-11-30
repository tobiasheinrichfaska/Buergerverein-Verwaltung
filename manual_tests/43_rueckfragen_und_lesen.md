# Rückfragen, Rechte auf „Abgleich“, Lesen ohne Schreibrecht

Stand 28.11.2026 (Audit Runde 4, Oberfläche). Getestet wird die gebaute Datei `dist/index.html` mit dem
**Beispielverein**.

Automatisch geprüft (`tests/ui/runde4Oberflaeche.test.ts`, `tests/logic/rechte/aktionen.test.ts`,
`tests/logic/benutzer/regeln.test.ts`): die Texte der Rückfragen, dass jede Stelle fragt, das Recht für
„Abgleich“, die Sperre gegen den Doppelklick, die Zeile „… weitere nicht gezeigt“, dass ein Ladefehler gezeigt wird.
Hier steht nur, was man am Bildschirm sehen muss.

## MT-43-01: Rückfrage vor dem Verwerfen und Sperren (UI-13)

1. Seite „Vorschläge“ öffnen (mit mindestens einem Vorschlag, z. B. nach MT-03-02) und bei einem Vorschlag
   „Verwerfen“ klicken.
   Eine Rückfrage nennt Person und Feld: „Vorschlag für …, … verwerfen?“
2. „Abbrechen“ klicken.
   Der Vorschlag steht weiter in der Liste.
3. Im Verein auf „Benutzer“ bei einem anderen Benutzer „Sperren“ klicken.
   Eine Rückfrage nennt Name und Kennung: „Benutzer … (…) sperren? …“
4. „Abbrechen“ klicken.
   Der Benutzer steht weiter als „aktiv“ da. „Entsperren“ fragt nicht.

## MT-43-02: Weitere Rückfragen (UI-26)

1. Seite „Dokumente“, Abschnitt „Dokumentarten“: bei einer Art „nicht mehr anbieten“ klicken.
   Eine Rückfrage nennt die Art und den Tag.
2. „Abbrechen“ klicken.
   Die Art steht weiter in der Liste.
3. Seite „Abgleich“, „Vertraute Geräte“: bei einem Gerät „entfernen“ klicken.
   Eine Rückfrage nennt den Namen des Geräts.
4. Seite „Datenschutz“, eine Person mit geltender Einwilligung wählen, „Widerrufen (ab heute)“ klicken.
   Eine Rückfrage nennt die Einwilligung und das heutige Datum.
5. Seite „Konfigurator“: einen Namen eintippen, dann oben eine Vorlage wählen.
   Eine Rückfrage „Der Entwurf hat nicht gespeicherte Änderungen …“ erscheint.
6. „Abbrechen“ klicken.
   Der Entwurf mit dem getippten Namen bleibt, die Auswahl oben zeigt weiter den bisherigen Eintrag.
7. Den Entwurf speichern, dann eine andere Vorlage wählen.
   Es kommt keine Rückfrage (nichts geht verloren).

## MT-43-03: „Abgleich“ ohne Schreibrecht (UI-14)

Vorbereitung: Benutzer „bert“ mit dem Recht „Abgleich: lesen“ ohne „schreiben“ (Seite „Benutzer“, „Rechte“).

1. Als „bert“ die Seite „Abgleich“ öffnen.
   Unter „Datei einlesen“ steht „Du darfst auf der Seite „Abgleich“ nur lesen: …“; „Datei einlesen …“ ist
   gesperrt.
2. Im Abschnitt „Dieses Gerät“ einen fremden Gerätecode prüfen und „Stimmt – vertrauen“ klicken.
   Rot: „Du darfst keinem Gerät vertrauen: …“; die Liste „Vertraute Geräte“ ändert sich nicht.
3. Als Benutzer mit Schreibrecht: das Feld „Passphrase“ beim Export leer lassen und „Änderungen exportieren
   (Datei)“ klicken.
   Eine Rückfrage warnt, dass die Datei unverschlüsselt ist.
4. „Abbrechen“ klicken.
   Es wird keine Datei gespeichert, die Marke bleibt, wie sie war.

## MT-43-04: Doppelklick auf „Mitglied anlegen“ (UI-15)

1. Seite „Neues Mitglied“: Nachname `Doppelklick` eintragen und auf „Mitglied anlegen“ doppelt klicken.
   Der Knopf zeigt kurz „Wird angelegt …“ und ist gesperrt; danach erscheint genau eine Erfolgsmeldung.
2. Auf „Mitglieder“ nach `Doppelklick` suchen.
   Es gibt genau ein Mitglied mit diesem Namen.

## MT-43-05: Texte je Zustand (UI-19)

1. Auf einem Gerät ohne Vereinsserver „Ich › Meine Daten“ öffnen.
   „Wo Ihre Daten liegen“ sagt „Dieses Gerät benutzt keinen Vereinsserver …“.
2. Auf einem Gerät im Verein dieselbe Seite öffnen.
   Dort steht „Dieses Gerät gleicht sich mit dem Vereinsserver ab …“; nirgends „es gibt noch keinen Server“.
3. Mit dem Beispielverein „Mitglieder“ öffnen.
   Der gelbe Kasten nennt „Übernahme › Import“ (mit Importmodul) oder „kein Importmodul“, nicht „SPG einlesen“.

## MT-43-06: Familienaktion beginnt leer (UI-22)

1. Bei einem Hauptmitglied mit Angehörigen „Hauptmitglied wechseln …“ öffnen, einen Angehörigen und einen
   Vermerk zum Zahlerwechsel wählen.
   Beides ist ausgewählt.
2. „Abbrechen“ klicken, dann „Hauptmitglied tritt aus …“ öffnen.
   Weder Person noch Vermerk sind vorausgewählt.

## MT-43-07: Lesen ohne Schreibrecht (UI-24)

Vorbereitung: Benutzer „bert“ mit „lesen“, ohne „schreiben“ auf „Beitragsarten“, „Beiträge“ und „Geräte“.

1. Als „bert“ „Beitragsarten“ öffnen, den Stichtag ändern und „Satzverlauf“ aufklappen.
   Beides geht; „Neuer Satz“, „Speichern“, „Beitragsart beenden“ und „Beitragsart anlegen“ sind gesperrt.
2. „Beiträge“ öffnen und Jahr und Zeitraum wechseln.
   Die Vorschau folgt; „Buchen“ und „Rückgängig“ sind gesperrt.
3. Im Verein „Geräte“ öffnen.
   Die Geräteliste und „Jetzt abgleichen“ gehen; „Sperren“, „Vereinsschlüssel jetzt wechseln“, „Einladung erstellen“ und
   der Abschnitt „Server“ sind gesperrt.

## MT-43-08: Abgeschnittene Liste (UI-21)

1. Auf „Datenschutz“ im Suchfeld einen einzelnen Buchstaben eingeben (z. B. `e`).
   Höchstens 20 Personen stehen da, darunter „… weitere nicht gezeigt (die ersten 20 von …). Bitte die Suche
   eingrenzen.“
