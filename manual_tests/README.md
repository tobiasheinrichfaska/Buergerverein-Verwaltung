# Manuelle Tests – Bürgerverein-Verwaltung

Schritt-für-Schritt-Anleitungen für Testerinnen und Tester ohne Entwicklerkenntnisse. Sie ergänzen die
automatischen Tests und prüfen nur, was allein ein Mensch am Bildschirm feststellen kann.

| Datei | Bereich | Fälle |
|---|---|---|
| `03_abgleich_und_vorschlaege.md` | Abgleich ohne Server und Vorschläge | MT-03-01 – MT-03-04 |
| `04_anmeldung.md` | Persönliche Anmeldung, Tresor | MT-04-01 – MT-04-06 |
| `05_beitragsarten.md` | Beitragsarten und Beitragssätze, Zuordnung (auch künftige, zurücknehmen) | MT-05-01 – MT-05-07 |
| `06_geburtstage.md` | Geburtstagsliste | MT-06-01 – MT-06-04 |
| `07_geraete.md` | Gerätesperre und Geräteübersicht | MT-07-01 – MT-07-05 |
| `08_sicherung_und_uebernahme.md` | Sicherung, Prüfprotokoll und Vergleich | MT-08-01 – MT-08-06 |
| `09_dubletten.md` | Dubletten finden und zusammenführen | MT-09-01 – MT-09-03 |
| `10_mitglied_anlegen.md` | Mitglied anlegen, Austritt, leere Felder | MT-10-01 – MT-10-06 |
| `11_familie_umhaengen.md` | Familie: Umhängen und Hauptmitglied | MT-11-01 – MT-11-04 |
| `12_erechnung.md` | E-Rechnung schreiben | MT-12-01 – MT-12-06 |
| `13_auswertungen.md` | Auswertungen und Konfigurator | MT-13-01 – MT-13-07 |
| `14_beitragslauf.md` | Beitragslauf | MT-14-01 – MT-14-05 |
| `15_rueckstaende.md` | Rückstände, Zahlungen, Kontoauszug | MT-15-01 – MT-15-08 |
| `16_mahnlauf.md` | Mahnlauf und Vorlagen | MT-16-01 – MT-16-06 |
| `17_datenschutz.md` | Datenschutz (Einwilligungen, Auskunft, Anonymisieren, Personen ohne Mitgliedschaft) | MT-17-01 – MT-17-04 |
| `18_dokumentablage.md` | Dokumentablage | MT-18-01 – MT-18-08 |
| `19_echtheit.md` | Echtheit der Austauschdateien | MT-19-01 – MT-19-04 |
| `20_familien.md` | Familienübersicht | MT-20-01 – MT-20-03 |
| `21_verein_und_ich.md` | Vereinsdaten, Einstellungen, Meine Daten, Hilfe | MT-21-01 – MT-21-05 |
| `22_…` bis `27_…` | Einzug, Mandate, Zahlart, Kontoinhaber, Vorabankündigung, Einzugsverlauf | MT-22-01 – MT-27-12 |
| `30_rechte.md` | Rechte je Seite, Vorlagen, Start-Passphrase | MT-30-01 – MT-30-12 |
| `31_sperre.md` | Frist löscht, sperrt nicht; Sperre durch den Verein löscht und sperrt | MT-31-01 – MT-31-05 |
| `32_dokumentcache.md` | Dokumente bei Bedarf holen | MT-32-01 – MT-32-06 |
| `33_server.md` | Verbindung zum Vereinsserver (Anmeldung, Kontakt, Sperre) | MT-33-01 – MT-33-06 |
| `34_abgleich.md` | Abgleich der Fachdaten mit dem Vereinsserver (Maschine, Mitglieder, Nummern, Beitragslauf, Sperre, ohne Server) | MT-34-01 – MT-34-09 |
| `35_verein_oberflaeche.md` | Verein gründen, Geräte koppeln (Prüfcode vor dem Aufnehmen vergleichen), Statuszeile, Benutzer, Meine Änderungen, Prüfmarke, Entscheidungen | MT-35-01 – MT-35-07 |
| `36_schwaerzen.md` | Schwärzen (Art. 17) im Verein: Vorschau, Warnung, Löschauftrag mit zweitem Gerät, neues Gerät, späte Änderung, Rechte | MT-36-01 – MT-36-05 |
| `37_arbeiter.md` | Rechenarbeit im Hintergrund (Gründen, erste Runde, Fortschritt, Sperre während der Arbeit, ohne Worker, sehr großer Verein) | MT-37-01 – MT-37-05 |
| `38_schluesselwechsel.md` | Schlüsselwechsel nach einer Sperre (Epoche, Umschläge je Gerät, neue Änderungen, neues Gerät, Benutzer sperren, von Hand) | MT-38-01 – MT-38-06 |
| `39_familie_verein.md` | Familienaktionen im Verein mit zwei Geräten (Aufnehmen, Entfernen, Abtrennen, Hauptmitglied wechseln, gleichzeitige Aktionen) | MT-39-01 – MT-39-06 |
| `40_kontoauszug_verein.md` | Kontoauszug im Verein: jede Zeile höchstens einmal buchen (zwei Geräte, erneut einlesen, Storno, gleiche Zeilen, anderer Ausschnitt, von Hand) | MT-40-01 – MT-40-06 |
| `41_schreibsperre.md` | Schreibsperre (Beschluss F′): Lesemodus, Schreiben/Fertig, Lebenszeichen, verlorene Sperre, Offline-Sperre mit Erinnerungen, Aufheben, Vollstand | MT-41-01 – MT-41-13 |
| `42_wiederbefuellen.md` | Schlüssel am Server, Löschen nach der Frist und Wiederbefüllen, Vorschläge nach einer aufgehobenen Offline-Sperre | MT-42-01 – MT-42-06 |
| `43_rueckfragen_und_lesen.md` | Rückfragen vor Beenden/Verwerfen/Sperren, Rechte auf „Abgleich“, Doppelklick, Texte je Zustand, Familienaktion, Lesen ohne Schreibrecht, abgeschnittene Listen | MT-43-01 – MT-43-08 |
| `44_abgleich_und_speicher_runde4.md` | Passphrase am Server nachholen, Anmeldung nach Netzfehler, Dokument vom Server mit Benutzerrechten, Gerät noch nicht aufgenommen, langes Wiederbefüllen, Sicherung mit fehlenden oder zu großen Dateien, Lesetab | MT-44-01 – MT-44-07 |
| `45_runde5.md` | Anonymisieren mit Abgleich (Dateien erst nach Annahme), Sicherung nach dem Aufräumen, Hinweis zur Start-Passphrase beim Benutzerwechsel, abgebrochenes Wiederbefüllen | MT-45-01 – MT-45-04 |
| `46_runde6.md` | Aufräumen auf „Dokumente“ mit Abgleich erst nach der Annahme des Entfernens | MT-46-01 |
| `47_online_hilfe.md` | Online-Hilfe: „Hilfe zu dieser Seite“, Reiter und Unterseiten, Eingaben bleiben, Tastatur, Telefon, vor der Anmeldung, ohne Rechte | MT-47-01 – MT-47-07 |

Hinweis: Die Nummern `01`, `02`, `28` und `29` sind nicht vergeben (die Fälle zur SPG-Sicherung und zur Testfassung
sind nicht Teil dieses Repos).

Die Fälle heißen `MT-<Datei>-<Nr>` (zweistellig, z. B. `MT-20-03`) und haben ein „:“ hinter der Nummer: So liest sie die Testseite
der Testfassung und so stehen sie im Bericht. Früher hießen sie `MT-20.3` (mit Punkt, ohne Doppelpunkt).

Getestet wird nur mit dem **Beispielverein** (erfundene Daten), nie mit echten Vereinsdaten.
