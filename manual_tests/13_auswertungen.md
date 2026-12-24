# Auswertungen und Konfigurator

Stand 20.11.2026. Getestet wird die gebaute Datei `dist/index.html` mit dem Beispielverein (erfundene Daten).
Die Seiten „Auswertungen“ und „Konfigurator“ sind erst erreichbar, wenn sie im Rad eingetragen sind. Alles muss auch nur mit der Tastatur gehen (Tab, Pfeiltasten,
Leertaste, Enter).

## MT-13-01: Vordefinierte Auswertung ausführen

1. Seite „Auswertungen“ öffnen, Stichtag auf heute lassen.
2. Bei „Mitgliederliste“ „Ausführen“ wählen.
3. Bei „Beitragsliste“ „Ausführen“ wählen.
4. Bei „Geburtstage“ nachsehen.

**Erwartet:** 2. Vorschautabelle mit Nummer, Name, Straße, PLZ, Ort, Eintritt, nach Nachname sortiert, darüber
die Zeilenzahl. 3. Zeilen je Beitragsart gruppiert („Beitragsart: … (Anzahl)“), je Gruppe eine Summenzeile,
unten „Gesamt“; Beträge mit Komma („1.234,50“). 4. Statt „Ausführen“ der Hinweis auf die Seite „Geburtstage“.

## MT-13-02: Text und CSV

1. Bei einer ausgeführten Auswertung „Als Text kopieren“, dann in einen Texteditor einfügen.
2. „CSV laden“, die Datei in Excel oder LibreOffice öffnen.

**Erwartet:** 1. Kopfzeile und Zeilen mit Tabulator getrennt, Daten als TT.MM.JJJJ. Den Text in eine
Tabellenkalkulation einfügen: jede Summe steht genau unter ihrer Spalte (z. B. unter „Jahresbeitrag“, nicht eine
Spalte weiter rechts), „Summe“ in der ersten Spalte (R9-1). 2. Umlaute stimmen,
Spalten durch Semikolon getrennt, Beträge als Zahlen (rechnbar), bei Gruppierung Summenzeilen
(„Summe … (n)“, „Gesamt (n)“). Ein Name, der mit `=` oder `+` beginnt (im Beispielverein von Hand anlegen),
steht mit vorangestelltem `'`, wird also nicht als Formel ausgeführt.

## MT-13-03: Stichtag

1. Stichtag auf ein Datum vor 10 Jahren stellen, „Mitgliederliste“ erneut ausführen.

**Erwartet:** Es erscheinen nur Mitglieder, die damals eingetreten und noch nicht ausgetreten waren.

## MT-13-04: Auswertung zusammenstellen und speichern

1. Seite „Konfigurator“ öffnen. Ausgangspunkt „Vorlage: Mitgliederliste“ wählen.
2. Name „Meine Liste“. Spalte „E-Mail“ hinzufügen, mit „Nach oben“ an die zweite Stelle setzen,
   Überschrift „Mail“ eintragen.
3. Bedingung hinzufügen: „E-Mail“ „ist nicht leer“. Sortierung: „Ort“ absteigend hinzufügen.
4. „Vorschau“, dann „Speichern“.
5. Seite „Auswertungen“ öffnen.

**Erwartet:** 4. Vorschau zeigt nur Mitglieder mit E-Mail, Überschrift „Mail“, Orte absteigend; nach dem Speichern
Meldung „gespeichert“. 5. „Meine Liste“ steht unter „Gespeicherte Auswertungen“ und lässt sich ausführen.
Nach „Verwerfen“ oder erneutem Laden des Beispielvereins ist sie weg (Beispielverein wird nicht gespeichert).

## MT-13-05: Fehler werden benannt

1. Im Konfigurator den Namen leeren.
2. Bedingung „Eintritt“ „ist gleich“ mit leerem Wert, dann mit einem Datum; „liegt zwischen“ mit „bis“ vor „von“.
3. Bei der Quelle „Mitglieder“ Summe „Saldo“ ankreuzen und die Spalte „Saldo“ entfernen.

**Erwartet:** Rote Meldung nennt jeweils das Problem („Name … darf nicht leer sein“, „Wert muss ein Tag …“,
„von liegt nach bis“); „Vorschau“ und „Speichern“ sind gesperrt, bis alles stimmt. Bei 3. wird die Summe
stillschweigend nicht mehr gebildet.

## MT-13-06: Ändern und Entfernen

1. Im Konfigurator die gespeicherte Auswertung als Ausgangspunkt wählen, Name ändern, „Änderungen speichern“.
2. Auf „Auswertungen“ bei ihr „Entfernen“, „Wirklich entfernen“.

**Erwartet:** 1. Der Name ändert sich in der Liste (kein zweiter Eintrag). 2. Sie verschwindet aus der Liste;
im Verlauf des Bestands bleibt sie erhalten (nichts wird gelöscht).

## MT-13-07: Bedienung mit der Tastatur

1. Im Konfigurator nur mit Tab, Pfeiltasten und Enter eine Spalte hinzufügen, verschieben, entfernen und
   eine Bedingung anlegen.

**Erwartet:** Alles erreichbar, jeder Knopf und jedes Feld hat einen verständlichen Namen
(z. B. „Bedingung 1 Wert“, „E-Mail nach oben“); kein Ziehen mit der Maus nötig.

## MT-13-08: Beitragszuordnungen ohne Ausgetretene

Die Regel ist automatisch getestet (`tests/logic/auswertung/auswertung.test.ts`, MIT-7). Hier nur der Vergleich auf
dem Bildschirm.

1. Eine Auswertung mit der Quelle „Beitragszuordnungen“ und der Summe über „Satz“ ausführen.
   Die Zeilenzahl und die Summe stehen unter der Tabelle.
2. Seite „Beitragsarten“ mit demselben Stichtag öffnen und „Zusammen: … Zuordnungen“ ablesen.
   Die Zeilenzahl aus Schritt 1 ist gleich dieser Zahl; ein ausgetretenes Mitglied steht in der Auswertung nicht mehr.

## MT-13-09: Ausgetretene Familie behält Saldo und Beitragsart

1. Bei einer Familie mit offenem Betrag einen Austritt zum Ende des Vormonats erfassen.
2. Eine Auswertung mit der Quelle „Mitglieder“, den Spalten „Saldo“ und „Beitragsart“ und der Summe über „Saldo“
   ausführen.
   **Erwartet:** In der Zeile des bisherigen Hauptmitglieds stehen Saldo und Beitragsart, bei den Angehörigen kein Saldo;
   die Summe ist dieselbe wie mit einem Stichtag am Austrittstag.
3. Dasselbe bei einer Familie, deren Hauptmitglied früher einmal aus der Familie entfernt und wieder aufgenommen wurde.
   **Erwartet:** Der Saldo steht nur in einer Zeile dieser Person, die Summe zählt ihn einmal.
4. Nach dem Austritt einer Familie mit offenem Betrag das bisherige Hauptmitglied auf der Seite „Dubletten“ mit einem
   Doppeleintrag zusammenführen. **Erwartet:** Der Saldo der Familie steht in der Zeile der behaltenen Person, die Summe
   bleibt gleich.
5. Dieselbe Auswertung mit einem Stichtag vor dem Tag der Zusammenführung ausführen. **Erwartet:** Beide Einträge
   stehen in der Liste, der Saldo der Familie nur in der Zeile der behaltenen Person; die Summe zählt ihn einmal.

## Recht auf die IBAN bei früherem Stichtag

1. Einem Benutzer heute das Leserecht auf „Mitglieder“ nehmen, „Auswertungen“ und „Konfigurator“ lassen. Mit diesem
   Benutzer den Stichtag auf einen Tag vor dem Entzug stellen und eine Auswertung mit der Spalte „IBAN“ ansehen.
   **Erwartet:** Die IBAN fehlt, im „Konfigurator“ wird die Spalte nicht angeboten.
