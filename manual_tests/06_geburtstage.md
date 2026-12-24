# Geburtstagsliste

Stand 19.11.2026. Getestet wird die gebaute Datei `dist/index.html` mit dem Beispielverein (erfundene Daten).
Die Seite ist erst erreichbar, wenn sie im Rad eingetragen ist (siehe `docs/ergebnisse/geburtstage.md`).

## MT-06-01: Zeitraum und Liste

1. Seite „Geburtstage“ öffnen.
2. „von“ auf den 01.01. und „bis“ auf den 31.12. des laufenden Jahres stellen.

**Erwartet:** Voreinstellung ist heute bis heute + 30 Tage. Die Liste ist nach Monat gegliedert (Überschrift
„Januar 2026“ usw.), je Zeile Datum, Name, Alter, Aktion. Ohne Haken bei „auch Geburtstage ohne Aktion“
fehlen Kinder und nicht erwähnte Alter (z. B. 45). Ein Hinweis nennt die Zahl aktiver Mitglieder ohne
Geburtsdatum. Ausgetretene erscheinen nicht.

## MT-06-02: Jahreswechsel

1. „von“ 20.12., „bis“ 10.01. des Folgejahres.

**Erwartet:** Geburtstage aus beiden Jahren, in zeitlicher Reihenfolge, Alter jeweils richtig.

## MT-06-03: Kopieren und CSV

1. „Als Text kopieren“, dann in einen Editor einfügen. 2. „CSV laden“, Datei in Excel öffnen.

**Erwartet:** 1. Eine Zeile je Geburtstag `TT.MM.JJJJ  Name, Vorname (Alter) – Aktion`. 2. Semikolon als
Trenner, Umlaute richtig (UTF-8 mit BOM), Kopfzeile Datum;Nummer;Nachname;Vorname;Alter;Aktion;Regel.

## MT-06-04: Regeln ändern

1. „Regeln je Altersgruppe“ aufklappen, „Bearbeiten“. 2. Bei der Regel „70 und 75“ im Feld „Alter“ `70, 75, 78`
   eintragen, „Speichern“. 3. Seite neu laden (nicht beim Beispielverein; dort nur bis zum Neuladen).
4. Eine Regel mit „Bis“ kleiner als „Ab“ speichern.

**Erwartet:** 2. Meldung „Regeln gespeichert“, Liste passt sich an (78-Jährige erscheinen). 3. Regeln
bleiben erhalten. 4. Fehlermeldung „Regel n: „bis“ muss … sein“, nichts wird gespeichert.

## MT-06-05: Vereinsheft nur mit Einwilligung

1. In der Liste eine Person suchen, bei der „keine (Einwilligung fehlt)“ steht. „Als Text kopieren“ und einfügen.
2. Auf der Seite „Datenschutz“ für diese Person die Einwilligung „Veröffentlichung des Geburtstags“ mit Datum heute
   erfassen, zurück zu „Geburtstage“ (Geburtstag heute oder später).
3. Die Einwilligung mit Datum heute widerrufen, wieder „Geburtstage“ öffnen.
4. „auch Geburtstage ohne Aktion“ ankreuzen, „CSV laden“.

**Erwartet:** 1. Ein Hinweis nennt die Zahl der Geburtstage ohne Einwilligung; die Person fehlt im Text. 2. Aktion
„Vereinsheft“, die Person steht im Text. 3. Wieder „keine (Einwilligung fehlt)“, nicht im Text. 4. Die Person steht in der
CSV mit Aktion „keine“ und dem Zusatz „(keine Einwilligung)“ bei der Regel.
