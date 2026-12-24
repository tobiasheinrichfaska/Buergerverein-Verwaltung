# Datenschutz

Stand 20.11.2026. Getestet wird die gebaute Datei `dist/index.html` mit dem Beispielverein.
Die Seite ist technische Hilfe, keine Rechtsberatung.

## MT-17-01: Einwilligung erfassen und widerrufen

1. Seite „Datenschutz“ öffnen (sobald sie im Rad eingehängt ist), eine Person suchen und antippen.
2. Zweck „Veröffentlichung des Geburtstags“, Datum heute, Nachweis „Formular“, „Einwilligung erfassen“.
3. „Widerrufen (ab heute)“ antippen.

**Erwartet:** 2. neue Zeile „(gilt)“ mit Datum und Nachweis. 3. Zeile „(gilt nicht)“ mit Widerrufsdatum. Der Widerruf
klappt auch am selben Tag wie die Einwilligung (NEU-G, automatisch getestet); früher kam die Meldung „Der Widerruf muss
nach dem Tag der Einwilligung wirksam werden“.

## MT-17-02: Auskunft

1. Bei einer Person „Auskunft anzeigen“.
2. „IBAN maskieren“ anhaken, noch einmal anzeigen.
3. „Als Text laden“ und „Als JSON laden“.

**Erwartet:** 1. Text mit Person, Anschriften, Kontakten, Bankdaten, Mitgliedschaft, Konto, Dokumenten, Einwilligungen
und Änderungsverlauf; IBAN vollständig. 2. IBAN nur Anfang und Ende, auch im Verlauf. 3. zwei Dateien.

## MT-17-03: Löschkandidaten anonymisieren

1. Frist auf `0` stellen: ausgetretene Mitglieder erscheinen. Frist `abc` oder `-1`: rote Meldung.
2. Bei einer Person „Anonymisieren …“, dann „Abbrechen“.
3. Noch einmal „Anonymisieren …“, „Ja, anonymisieren“.

**Erwartet:** 2. nichts geändert. 3. Meldung mit Hinweis auf das Änderungsprotokoll; Name „Anonymisiert“ in der Mitgliederliste,
die Person ist kein Kandidat mehr.
Wer noch für eine laufende Mitgliedschaft bezahlt (Feld „Zahler (Person)“ dort), steht nicht unter den Kandidaten.

## MT-17-04: Personen ohne Mitgliedschaft

Welche Personen dort stehen und mit welchem Grund, ist automatisch getestet (`tests/logic/datenschutz/runde4.test.ts`,
MIT-14). Hier nur die Anzeige.

1. Seite „Datenschutz“ öffnen und ganz nach unten scrollen.
   Unter „Löschkandidaten“ steht der Abschnitt „Personen ohne Mitgliedschaft“ mit der Zahl der Personen.
2. Eine Zeile lesen.
   Neben dem Namen steht der Grund, z. B. „Zahler einer Mitgliedschaft“, „Kontoinhaber“, „zusammengeführt“ oder
   „ohne Bezug zu einer Mitgliedschaft“. Es gibt hier keinen Knopf „Anonymisieren“ (die Liste dient nur zum Prüfen).
