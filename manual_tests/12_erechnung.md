# E-Rechnung schreiben

Stand 19.11.2026. Getestet wird die gebaute Datei `dist/index.html` mit dem Beispielverein
(erfundene Daten). Die Seite „Rechnung“ muss dafür im Rad eingehängt sein (siehe
`docs/ergebnisse/erechnung-schreiber.md`, „Registrierung der Seite“). Die erzeugten Dateien
prüft man mit dem E-Rechnungs-Prüfer (Repo `e-rechnung-pruefer`, Datei in das Fenster ziehen).

## MT-12-01: Vorbelegung und Hinweis

1. Seite „Rechnung“ öffnen.

**Erwartet:** gelber Hinweis „Technische Erzeugung, keine steuerliche Beratung …“. Verkäufer: Name,
Straße, PLZ, Ort, E-Mail und IBAN/BIC des Beispielvereins sind ausgefüllt, Datum von heute, „Fällig am“
14 Tage später. „Noch nicht vollständig“ listet, was fehlt (Rechnungsnummer, USt-IdNr. oder Steuernummer,
Käufer, Einzelpreis …). Die Knöpfe „XML laden“ und „PDF laden“ sind ausgegraut.

## MT-12-02: Käufer aus einer Person, Rechnung vollständig machen

1. Im Feld „Person suchen“ `a` eintippen, in der Liste eine Person wählen.
2. Rechnungsnummer `2026-001` eintragen, Steuernummer `12/345/67890`.
3. Position: Bezeichnung `Saalmiete`, Menge `2,5`, Einheit „Stunde“, Einzelpreis `24,90`, Steuer „steuerpflichtig“, 19 %.

**Erwartet:** Name, Anschrift, E-Mail des Käufers sind gefüllt. Unter „Summen“: netto 62,25 EUR, Umsatzsteuer
19 % 11,83 EUR, brutto 74,08 EUR. Fehlerkasten verschwindet, beide Knöpfe sind bedienbar.

## MT-12-03: XML und PDF laden, mit dem Prüfer prüfen

1. „XML laden“, dann „PDF laden“ antippen.
2. Beide Dateien in den E-Rechnungs-Prüfer ziehen.

**Erwartet:** Der Prüfer meldet „E-Rechnung erkannt (EN 16931)“, Schema ohne Befund, Beträge passen
zusammen, alle Pflichtangaben vorhanden. Beim PDF: „Anhang factur-x.xml“. Das PDF zeigt Absender,
Empfänger, Positionen, Summen, Zahlungsangaben und unten eine Fußzeile mit der Steuernummer.

## MT-12-04: Fehler werden benannt

1. Menge `abc` eintragen; IBAN des Vereins um eine Ziffer ändern; Rechnungsdatum nach dem Fälligkeitsdatum setzen.

**Erwartet:** je Feld eine rote Meldung („… ist keine Zahl …“, „IBAN des Verkäufers ist ungültig.“,
„Das Fälligkeitsdatum liegt vor dem Rechnungsdatum.“), Knöpfe ausgegraut, keine Datei wird erzeugt.

## MT-12-05: Lastschrift, Steuerbefreiung

1. Zahlungsart „SEPA-Lastschrift“ wählen: Gläubiger-ID ist aus dem Verein vorbelegt; bei gewählter
   Person kommen Mandatsreferenz und Käufer-IBAN (falls gespeichert). Wird das Mandat auf der Seite „Mandate“ beendet
   und die Person neu gewählt, bleibt „Mandatsreferenz“ leer.
2. Bei der Position Umsatzsteuer „steuerfrei / befreit (E)“ wählen.

**Erwartet:** 1. Eine ungültige Käufer-IBAN (die erfundenen Beispieldaten haben nicht immer eine gültige
Prüfsumme) wird gemeldet. 2. Das Feld „Befreiungsgrund“ erscheint und ist Pflicht; ohne Text bleibt die
Erzeugung gesperrt; mit Text steht er auf dem PDF unter den Summen („Steuerbefreiung …“) und im XML.

## MT-12-06: PDF ist ehrlich als „kein PDF/A-3“ gekennzeichnet

1. Auf der Seite „Rechnung“ unter den Knöpfen für XML und PDF nachsehen.

**Erwartet:** Unter den Knöpfen steht, dass das PDF nicht als PDF/A-3 erzeugt oder geprüft ist. Ein
PDF/A-Prüfer (z. B. veraPDF) würde die Datei ablehnen; das ist bekannt und vermerkt.
