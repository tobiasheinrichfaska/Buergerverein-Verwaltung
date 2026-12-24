# Rückstände und Zahlungseingänge

Stand 20.11.2026. Getestet wird `dist/index.html` mit dem Beispielverein (erfundene Daten).

## MT-15-01: Liste, Filter, CSV

1. Seite „Rückstände“ (Bereich Beiträge) öffnen.
2. „nur aktive Mitglieder“ anhaken, „ab Betrag“ 50 eingeben, „älter als“ 365 eingeben; Sortierung wechseln.
3. „CSV laden“ drücken und die Datei in einem Tabellenprogramm öffnen.

**Erwartet:** Die Liste zeigt je Mitgliedschaft Nummer, Ansprechperson, Status, offenen Betrag, älteste Forderung und
Alter. Die Summe oben passt zur Summe der gezeigten Zeilen; Filter und Sortierung wirken sofort. Die CSV hat
Umlaute richtig, Semikolon als Trenner, Beträge mit Komma und eine Summenzeile. „Mitglied öffnen“ zeigt das Mitglied;
„Zurück“ führt zur Liste.

## MT-15-02: Zahlung erfassen und stornieren

1. Unter „Zahlung erfassen“ Mitgliedsnummer eines Mitglieds mit Rückstand, Datum, Betrag `12,50` und Text eingeben, „Buchen“.
2. In der Liste und im Detail des Mitglieds (Beitragskonto) nachsehen.
3. In der Liste unter „Zahlungen zur Mitgliedsnummer“ (Feld leer: die 10 neuesten) bei der Zahlung „Stornieren“ drücken.

**Erwartet:** Der offene Betrag sinkt um 12,50 €. Nach dem Stornieren steigt er wieder; die Zahlung bleibt im
Beitragskonto sichtbar, daneben eine Buchung „Storno: …“. Eine zweite Stornierung ist nicht möglich. Falsche
Eingaben (unbekannte Nummer, 31.02., Betrag 0) geben eine verständliche Meldung und buchen nichts.
In einem Tab, der nur liest, sind Eingabefelder und Knöpfe gesperrt.

## MT-15-03: Kontoauszug einlesen

1. Eine CSV mit der Kopfzeile `Buchungstag;Name;IBAN;Verwendungszweck;Betrag` und drei Zeilen anlegen (eine mit
   „Mitgliedsnr 100“ im Verwendungszweck, eine mit Betrag `1.234,50`, eine mit Betrag `-80,00`).
2. Unter „Kontoauszug einlesen“ die Datei wählen.
3. Zeile mit Treffer prüfen und „Als Zahlung buchen“ drücken; danach dieselbe Datei erneut einlesen.
4. Eine Zeile mit Datum `31.02.2026` einfügen und erneut einlesen.

**Erwartet:** Je Zeile steht Betrag, Datum, Treffergrund (Mitgliedsnummer, Mandatsreferenz, IBAN, Name) und
Sicherheit; nichts wird ohne Knopfdruck gebucht. Der Ausgang (`-80,00`) wird nicht zugeordnet. Beim zweiten Einlesen
warnt die Zeile „gleiche Zahlung schon gebucht“. Bei Fehlern erscheint eine Liste mit Zeilennummern, und es wird
nichts angeboten.

## MT-15-04: CSV mit „Buchungstext“ und „Verwendungszweck“

1. Eine CSV mit der Kopfzeile `Buchungstag;Buchungstext;Verwendungszweck;Name;IBAN;Betrag` und der Zeile
   `20.11.2026;GUTSCHR. UEBERWEISUNG;Mitgliedsnr 100;Testperson;;10,00` anlegen.
2. Unter „Kontoauszug einlesen“ die Datei wählen.

**Erwartet:** Die Zeile zeigt „Mitgliedsnr 100“ als Verwendungszweck (nicht „GUTSCHR. UEBERWEISUNG“) und den Treffer
über die Mitgliedsnummer.

Wiedererkennen gebuchter Zeilen aus der Version vor dem 27.11.2026 (sie las hier „GUTSCHR. UEBERWEISUNG“ als
Verwendungszweck) ist automatisch getestet (`tests/logic/beitraege/auszugsschluessel.test.ts`, NA-8): eine so gebuchte
Zeile steht beim erneuten Einlesen als „bereits gebucht“ da.

## MT-15-04a: CSV in Windows-1252 (Umlaute)

Die Umwandlung ist automatisch getestet (`tests/logic/beitraege/kontoauszug.test.ts`, GLD-13); hier geht es um eine
echte Datei aus Excel.

1. In Excel eine Tabelle mit den Spalten `Buchungstag`, `Name`, `IBAN`, `Verwendungszweck`, `Betrag` und einer Zeile
   mit dem Namen „Jürgen Müßig“ anlegen und als „CSV (Trennzeichen-getrennt)“ speichern (nicht „CSV UTF-8“).
   Die Datei ist gespeichert.
2. Unter „Kontoauszug einlesen“ die Datei wählen.
   Die Zeile zeigt „Jürgen Müßig“ mit richtigen Umlauten, ohne Fragezeichen oder Kästchen.
3. Dieselbe Tabelle als „CSV UTF-8“ speichern und einlesen.
   Der Name erscheint genauso.

## MT-15-05: Jede Zahlung lässt sich stornieren

1. Bei einem Mitglied eine Zahlung mit altem Datum buchen, danach elf Zahlungen mit heutigem Datum (beliebige Mitglieder).
2. Die alte Zahlung steht nicht in der Liste der 10 neuesten.
3. Im Feld „Zahlungen zur Mitgliedsnummer“ die Nummer des Mitglieds eingeben und bei der alten Zahlung „Stornieren“, „Ja, stornieren“.

**Erwartet:** Mit der Nummer erscheinen alle Zahlungen dieser Mitgliedschaft, auch aus dem Import. Nach dem
Stornieren verschwindet die Zahlung aus der Liste und der offene Betrag steigt. Eine unbekannte Nummer zeigt „Zu dieser
Nummer gibt es keine stornierbare Zahlung.“

## MT-15-06: Storno einer Zahlung lässt das Alter der Forderung stehen

Die Regel ist automatisch getestet (`tests/logic/beitraege/zahlungen.test.ts`, GLD-9). Hier nur die Anzeige.

Voraussetzung: Ein Mitglied mit einer offenen Forderung, die mehr als 30 Tage alt ist.

1. Unter „Rückstände“ die Spalte „Alter (Tage)“ des Mitglieds ablesen und notieren.
   Das Alter ist größer als 30.
2. „Zahlung erfassen“ über den ganzen offenen Betrag buchen.
   Das Mitglied verschwindet aus der Liste.
3. Die Zahlung mit „Stornieren“ und „Ja, stornieren“ zurücknehmen.
   Das Mitglied steht wieder in der Liste, mit derselben ältesten Forderung und demselben Alter wie in Schritt 1 (nicht 0 Tage).
4. Einen Beitragslauf buchen, zurücknehmen und noch einmal buchen (Seite „Läufe“ › „Beitragslauf“).
   Alter und älteste Forderung bleiben wie in Schritt 1; im Mahnschreiben steht der neue Beitrag nur einmal.

## MT-15-07: Mitglied öffnen während der Kontoauszug-Zuordnung

1. Unter „Rückstände“ einen Kontoauszug (CSV) einlesen, aber noch keine Zeile bestätigen.
   Die Zeilen mit den vorgeschlagenen Mitgliedern stehen da.
2. Bei einer Zeile das Mitglied öffnen.
   Das Mitglieddetail erscheint.
3. Im Detail auf „Zurück“ klicken.
   Die Liste ist wieder da, mit derselben Datei und denselben Zuordnungen wie in Schritt 1.

## MT-15-08: CSV mit Soll/Haben-Kennzeichen

Das Lesen ist automatisch getestet (`tests/logic/beitraege/sollhaben.test.ts`, GLD-18); hier geht es um eine echte
Datei der eigenen Bank, falls sie Beträge ohne Vorzeichen liefert.

1. Bei der Bank einen Umsatz-Export als CSV laden, der eine Spalte „Soll/Haben“ (Werte `S` und `H`) oder getrennte
   Spalten „Soll“ und „Haben“ hat.
   Die Datei ist gespeichert.
2. Unter „Rückstände“ bei „Kontoauszug einlesen“ die Datei wählen.
   Ausgänge (z. B. Gebühren, Überweisungen des Vereins) stehen mit Minus da und bekommen keinen Vorschlag; nur
   Eingänge werden einem Mitglied zugeordnet.
3. Eine Zeile prüfen, bei der weder `S` noch `H` steht (falls es eine gibt).
   Sie steht in der Fehlerliste mit „Soll/Haben-Kennzeichen … unbekannt (S oder H erwartet)“.
