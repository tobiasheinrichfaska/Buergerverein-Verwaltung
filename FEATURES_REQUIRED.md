# Kritische Nutzerpfade – Bürgerverein-Verwaltung

Abläufe, die nicht kaputtgehen dürfen. Aufgeführt ist nur, was in der Oberfläche (`src/ui/`) wirklich vorhanden ist.
Ein offenes Kästchen heißt: noch nicht in einem Audit Ende-zu-Ende bestätigt.

Pfade mit „(Verein)“ gibt es nur auf Geräten mit Verbindung zum Vereinsserver.

## Anmeldung und Benutzer

- [ ] **Ersten Benutzer anlegen** — auf einem leeren Gerät legen Kennung, Anzeigename und Passphrase den Benutzer an und melden ihn an.
- [ ] **Anmelden und abmelden** — falsche Passphrase wird gemeldet; „Abmelden“ (Seite „Benutzer“) führt zur Anmeldemaske.
- [ ] **Automatische Abmeldung** — nach 15 Minuten ohne Eingabe wird abgemeldet, eine Minute vorher erscheint eine Warnung.
- [ ] **Start-Passphrase ändern** — beim ersten Anmelden ist vor allem anderen eine eigene Passphrase festzulegen.
- [ ] **Weiteren Benutzer anlegen** — mit Start-Passphrase und eigener Passphrase zur Bestätigung.
- [ ] **Benutzer sperren und entsperren (Verein)** — gilt auf allen Geräten.
- [ ] **Rechte je Seite vergeben** — Lesen und Schreiben je Seite, Vorlagen; Seiten ohne Leserecht verschwinden, ohne Schreibrecht ist nichts änderbar.
- [ ] **Mitglied öffnen nur mit Leserecht „Mitglieder“** — von jeder Seite („Rückstände“, „Mandate“, „Zahlart nachtragen“); ohne das Recht kein Knopf und kein Detail, im Detail gilt das Schreibrecht von „Mitglieder“.
- [ ] **Eigene Passphrase ändern** — die neue gilt ab der nächsten Anmeldung.

## Mitglieder

- [ ] **Mitglied suchen und öffnen** — Liste nach Name, Nummer, Ort; Detail mit allen Feldern und Verlauf.
- [ ] **Neues Mitglied anlegen** — Person, Anschrift, Kontakte und Einzelmitgliedschaft mit freier Mitgliedsnummer.
- [ ] **Feld ändern oder korrigieren** — „Ändern / Verlauf“: neuer Wert ab einem Tag, der Verlauf bleibt.
- [ ] **Anschrift oder Kontakt hinzufügen** — erscheint im Detail.
- [ ] **Austritt erfassen, ändern, zurücknehmen** — bei Familien scheiden alle Teilnehmer mit aus; ist Ändern oder
  Zurücknehmen dort nicht eindeutig, wird es abgelehnt.
- [ ] **Familie bearbeiten** — aufnehmen, entfernen, abtrennen, umhängen, Hauptmitglied wechseln oder austreten.
- [ ] **Familienübersicht** — Reiter „Familien“ mit Hinweisen und Sprung zum Mitglied.
- [ ] **Beitrag zuordnen und beenden** — an der Mitgliedschaft.
- [ ] **Dubletten behandeln** — zusammenführen (mit Rückfrage) oder „Kein Duplikat“.

## Beiträge und Zahlungen

- [ ] **Beitragsarten pflegen** — anlegen, neuer Satz ab einem Tag, beenden.
- [ ] **Beitragslauf buchen** — jede Rate an ihrem Fälligkeitstag beurteilt (Mitgliedschaft, Zuordnung, Zahlweise, Satz; GLD-6); Monate ohne Rate gemeldet, nie anteilig; Vorschau, Rückfrage, Buchung; nichts wird doppelt gebucht.
- [ ] **Beitragslauf rückgängig machen** — Gegenbuchungen, nichts wird gelöscht.
- [ ] **Rückstände ansehen** — Filter, Sortierung, CSV, Sprung zum Mitglied.
- [ ] **Zahlung erfassen und stornieren** — jede Zahlung ist über die Mitgliedsnummer erreichbar; Konto und Rückstände stimmen danach.
- [ ] **Kontoauszug einlesen (CSV, camt.053)** — jede Zeile einzeln bestätigen, höchstens einmal buchbar, Rücklastschriften markiert; eine Zahlung mit der End-to-End-Referenz eines vermerkten Einzugs wird sicher zugeordnet und deckt genau diesen Posten.
- [ ] **Rücklastschrift buchen** — nur mit sicherer Zuordnung über die Referenz: Storno, Bankgebühr (aus dem Auszug oder eingetippt, nie geraten), Posten nicht mehr zurückgehalten, Mandat markiert; danach kein erneuter Einzug, sondern Mahnung; nur einmal buchbar.

## SEPA und Mahnwesen

- [ ] **Mandate ansehen** — Liste mit Zustand (auch „Rücklastschrift“, „Beendet“), Warnungen, IBAN-Maskierung, CSV; Nutzung nur durch echte Lastschriften (GLD-14).
- [ ] **Mandat beenden, Markierung aufheben** — Seite „Mandate“, Recht „Mandate“, Rückfrage; Erfolg erst nach dem Speichern.
- [ ] **Zahlart nachtragen** — Seite „Einzug“, Abschnitt „Zahlart nachtragen“.
- [ ] **Lastschriftdatei erzeugen** — pain.008 nur ohne offene Fehler; Ausgeschlossene sind begründet.
- [ ] **Vorabankündigung** — Frist, Liste, Texte und E-Mail-Adressen kopieren.
- [ ] **Einzug vermerken** — mit Rückfrage; danach Folgelastschrift, Eintrag im Einzugsverlauf.
- [ ] **Kein doppelter Einzug** — vermerkte, noch nicht als bezahlt gebuchte Beträge werden nicht erneut eingezogen; eine Zahlung ohne Referenz deckt nur, was nicht für neuere Forderungen sein kann (im Zweifel zurückhalten); die Betroffenen stehen mit Grund auf der Seite.
- [ ] **Wieder freigeben** — je Mitglied oder ganzer Einzug, mit Rückfrage und Recht „Einzug“; sichtbar im Einzugsverlauf, auch auf anderen Geräten.
- [ ] **Mahnlauf buchen und zurücknehmen** — Auswahl, Rückfrage, Schreiben laden, CSV.
- [ ] **Mahnstufen und Vorlagen ändern** — unbekannte Platzhalter werden abgelehnt.

## Dokumente und Rechnung

- [ ] **Dokument ablegen** — Datei wird geprüft, verschlüsselt gespeichert und der Person zugeordnet.
- [ ] **Dokument finden, öffnen, umbenennen, entfernen** — Entfernen mit Rückfrage.
- [ ] **Dokumentarten pflegen** — hinzufügen, nicht mehr anbieten.
- [ ] **Zwischenspeicher verwalten (Verein)** — holen, behalten, von diesem Gerät löschen; die einzige Kopie wird nie gelöscht.
- [ ] **E-Rechnung schreiben** — XML und PDF; Fehlendes wird benannt.

## Auswertung

- [ ] **Geburtstagsliste** — Zeitraum, Regeln je Altersgruppe, Text und CSV; fürs Vereinsheft nur mit Einwilligung.
- [ ] **Auswertung ausführen** — Vorlagen und gespeicherte, Stichtag, Text und CSV.
- [ ] **Auswertung zusammenstellen und speichern** — Konfigurator; Entfernen mit Rückfrage.

## Datensicherheit und Datenschutz

- [ ] **Änderungen bleiben gespeichert** — nach Neuladen ist der Stand da; ein Speicherfehler wird sichtbar gemeldet.
- [ ] **Sicherung speichern** — verschlüsselte Datei, auf Wunsch mit Dokumentdateien.
- [ ] **Sicherung einspielen** — Eckdaten, Rückfrage, Ersetzen; eine Ablehnung wird begründet.
- [ ] **Vollstand am Server sichern (Verein)** — neue Geräte starten davon.
- [ ] **Einwilligungen erfassen und widerrufen** — Reiter „Datenschutz“ unter „Einstellungen“.
- [ ] **Auskunft nach Art. 15** — anzeigen, als Text oder JSON laden.
- [ ] **Anonymisieren** — Löschkandidaten, mit Rückfrage.
- [ ] **Schwärzen nach Art. 17 (Verein)** — Vorschau, Bestätigung, Löschauftrag mit zweitem Gerät.

## Geräte und Abgleich

- [ ] **Austauschdatei exportieren und einlesen** — signiert, auf Wunsch verschlüsselt; Eingelesenes wird nur Vorschlag.
- [ ] **Gerätecode austauschen** — vertraute Geräte hinzufügen, umbenennen, entfernen.
- [ ] **Vorschlag prüfen, übernehmen, verwerfen** — vorher, jetzt, vorgeschlagen.
- [ ] **Mit dem Server verbinden (Verein)** — mit Einladungs- oder Einrichtungscode.
- [ ] **Verein gründen und Gerät koppeln (Verein)** — Kopplungstext, Einmalcode, Antwort, Prüfcode (vor dem Aufnehmen verglichen, R7B-1).
- [ ] **Gerät sperren und ersetzen (Verein)** — mit Rückfrage; Schlüsselwechsel.
- [ ] **Schreiben und Fertig (Verein)** — Schreibsperre über die Leiste; ohne Sperre Lesemodus.
- [ ] **Offline-Sperre nehmen, zurückgeben, aufheben (Verein)** — Änderungen gehen nicht verloren.
- [ ] **Meine Änderungen und Prüfmarke (Verein)** — Ausgang jeder Änderung sichtbar.
- [ ] **Frist ohne Serverkontakt (Verein)** — Warnung mit „Jetzt abgleichen“; nach dem Löschen füllt die Anmeldung das Gerät neu.

## Verein, Einstellungen, Hilfe

- [ ] **Vereinsdaten pflegen** — jedes Feld mit Verlauf.
- [ ] **Einstellungen ändern** — wirken ab heute.
- [ ] **Gerätenamen ändern** — Seite „Meine Daten“.
- [ ] **Hilfe durchsuchen** — Inhaltsverzeichnis nach Aufgabenbereichen, Suche, „Siehe auch“, samt Lizenztexten.
- [ ] **Hilfe zu dieser Seite** — auf jeder Seite, jedem Reiter und im geöffneten Mitglied öffnet sie das passende Thema als Fenster über der Seite; Eingaben bleiben, Escape schließt; auch vor der Anmeldung, ohne Rechte und im Lesemodus.
- [ ] **Prüfprotokoll und Vergleich** — Zahlen und Hinweise zum Bestand.

## Wichtigste Prüfungen

| Pfad | Auswirkung | Prüfung |
|---|---|---|
| Änderungen bleiben gespeichert | Datenverlust beim Neuladen | Ändern, neu laden; Speicherfehler provozieren: Hinweis auf jeder schreibenden Seite |
| Sicherung speichern und einspielen | Kein Weg zurück nach Verlust | Rundlauf mit Dokumentdateien; Ablehnung im Verein zeigt den Grund |
| Anmelden und abmelden | Gemeinsam genutztes Gerät bleibt offen | Auch im Lesemodus und im zweiten Tab abmelden |
| Rechte je Seite | Unbefugte sehen oder ändern Daten | Je Vorlage alle Wege zu einem Mitglied prüfen (auch über „Rückstände“) |
| Beitragslauf, Zahlungen | Falsche Forderungen | Zweimal buchen, rückgängig, Rückstände vergleichen |
| Lastschriftdatei und Vermerk | Falscher oder doppelter Einzug | Summe, Ausschlüsse, Sequenz nach dem Vermerk und nach Neuladen |
| Mahnlauf | Mitglied zu Unrecht gemahnt | Kandidaten gegen Rückstände prüfen, Lauf zurücknehmen |
| Vorschläge und Abgleich | Änderungen gehen unter | Konflikt an zwei Geräten; jeder Ausgang ist sichtbar |
| Anonymisieren, Schwärzen | Unumkehrbar | Rückfrage, Vorschau, Rechte |
| Keine Fehler in der Konsole beim Start | App unbenutzbar | Start mit leerem, gefülltem und gesperrtem Speicher; nie eine leere Seite |
