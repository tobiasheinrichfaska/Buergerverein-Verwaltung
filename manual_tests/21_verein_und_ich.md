# Verein und Ich: Vereinsdaten, Einstellungen, Meine Daten, Hilfe

Stand 20.11.2026. Getestet wird die gebaute Datei `dist/index.html` mit dem Beispielverein (erfundene
Daten). Die vier Seiten müssen dafür im Rad eingehängt sein (siehe `docs/ergebnisse/vereinsdaten.md`,
„Registrierung der Seite“). Angemeldet sein.

## MT-21-01: Vereinsdaten lesen und eine USt-IdNr. eintragen

1. Seite „Vereinsdaten“ öffnen.
2. Bei „USt-IdNr.“ auf „Ändern / Verlauf“ klicken, bei „Neuer Wert“ `DE12345` eintippen.
3. Wert auf `DE123456789` ändern, „Speichern“ klicken.

**Erwartet:** Die Felder Name, Straße, PLZ, Ort, E-Mail, Gläubiger-ID, IBAN, BIC und Kennung der
Mandatsreferenz sind mit den Werten des Beispielvereins gefüllt; USt-IdNr., Steuernummer und
Registernummer sind leer; eine „vereinskennung“ oder „dokumentarten“ wird nicht gezeigt (auch nach der
Server-Gründung nicht). Zu `DE12345` erscheint der Hinweis „Die USt-IdNr. hat in Deutschland die Form
DE und neun Ziffern …“, der das Speichern nicht sperrt. Nach dem Speichern zeigt das Feld `DE123456789`;
„Ändern / Verlauf“ zeigt den Eintrag mit „gilt ab“ heute, Erfasser und „App“.

## MT-21-02: Gläubiger-ID prüfen, Wert zu einem Datum ändern

1. Bei „Gläubiger-ID“ „Ändern / Verlauf“, Neuer Wert `DE00ZZZ09999999999`.

**Erwartet:** Hinweis, dass die Prüfziffer nicht stimmt. Mit `DE98ZZZ09999999999` kein Hinweis.
2. Bei „Name des Vereins“ einen neuen Namen „gilt ab“ in einem Monat speichern.

**Erwartet:** Heute gilt weiter der alte Name; der alte Eintrag endet am Tag davor („gilt bis …“).
Auf der Seite „Rechnung“ steht heute der alte Name.

## MT-21-03: Einstellungen: Vorschau der Geburtstagsliste

1. Seite „Einstellungen“ öffnen: „Vorschau der Geburtstagsliste 30 Tage (Standardwert)“.
2. Neuen Wert `90` eingeben, „Speichern“.
3. Seite „Geburtstage“ öffnen.

**Erwartet:** Meldung „Gespeichert (gilt ab heute).“ In „Geburtstage“ steht bei „bis“ der Tag in 90 Tagen.
Ein Wert `0`, `abc` oder `1.5` wird mit einer Meldung abgelehnt. Die Platzhalter (Stichtag,
Dokumentgrenzen) haben keinen Eingabeknopf und sind als „Platzhalter, ohne Wirkung“ bezeichnet. Unter „Feste
Werte“ stehen 10 Zeichen Passphrase und 15 Minuten Leerlauf, nicht änderbar.

## MT-21-04: Meine Daten: Gerätename

1. Seite „Meine Daten“ öffnen. Gerätename `Büro-PC` eintragen, „Namen speichern“.
2. Seite „Geräte“ öffnen.

**Erwartet:** Benutzer mit Anzeigename und Kennung, Gerätekennung, „Letzter Kontakt … noch nie“. Auf der
Seite „Geräte“ heißt dieses Gerät „Büro-PC (dieses Gerät)“. Ein leerer Name wird abgelehnt.

## MT-21-05: Hilfe suchen

1. Seite „Hilfe“ öffnen: das Inhaltsverzeichnis steht nach Aufgabenbereichen geordnet da („Erste Schritte“ bis
   „Gut zu wissen“).
2. Im Suchfeld `buchfuehrung` eintippen.
3. Danach `PASSPHRASE`.
4. Danach `xyzzy`.

**Erwartet:** Zu `buchfuehrung` steht „Was die App nicht tut“ in der Trefferliste. Zu `PASSPHRASE` mehrere Themen
(Anmelden, Sicherung, Benutzer …). Zu `xyzzy` die Meldung, dass dazu nichts in der Hilfe steht. Die Zahlen im Text
(zehn Zeichen, fünfzehn Minuten) stimmen mit „Einstellungen“ überein. Ganz unten stehen weiter die „Lizenzen der
verwendeten Bibliotheken“. Die Hilfe als Fenster über einer Seite prüft `47_online_hilfe.md`.
