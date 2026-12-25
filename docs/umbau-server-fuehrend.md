# Umbau: der PHP-Server wird die maßgebliche Instanz

Stand 23.12.2026. Arbeitsplan für den Umbau; wird mit jedem Paket fortgeschrieben (Abschnitt „Fortschritt“).
Dies ist ein Plan, kein Beschluss über Einzelheiten: Abweichungen werden hier festgehalten.

## Ziel

Heute tauschen Geräte verschlüsselte, signierte Pakete über den Server aus; jedes Gerät hält den ganzen Bestand, die
Rechte gelten nur in der Oberfläche, der Server prüft keine Fachregeln und kann nichts lesen.

Künftig führt der **PHP-Server** Benutzer, Anmeldung, Rechte, Bestand, Änderungsprotokoll und Dokumente. Die geprüfte
Fachlogik (Beiträge, Lastschrift, Mahnwesen, Ansichten) **bleibt TypeScript im Client** (Variante „V2 hybrid“). Der
Server prüft generisch und erzwingt:

- Anmeldung mit Sitzung (ein Faktor; kein zweiter Faktor, es gibt dafür keine Technik),
- Recht je Seite, Lesen und Schreiben, aus einer gemeinsamen Regeltabelle,
- Version: ein Auftrag gilt nur auf dem aktuellen Kopfstand („Basis = Kopf“), sonst 409 und Nachladen,
- Eindeutigkeit (Mitgliedsnummer, Mandatsreferenz, Auszugszeile, Einzugsposten),
- Urheber und Zeit vom Server, vollständiges Protokoll.

## Entscheidungen (alle nach Vorgabe des Plans bestätigt; Anmeldung nur mit einem Faktor)

| Nr | Entscheidung |
|---|---|
| E1 | Fachlogik bleibt TypeScript im Client (V2). |
| E2 | Der Server darf Klartext lesen (Folge: Auftragsverarbeitungsvertrag mit dem Hoster, Datenbank unverschlüsselt). |
| E3 | Offline-Arbeit, Austauschdatei und Gerätekopplung entfallen. |
| E4 | Die Seite „Vorschläge“ entfällt, sobald geklärt ist, dass der Import keine braucht. |
| E5 | **Kein zweiter Faktor.** Einfaktor-Anmeldung; Mitigation: starke Passwortregeln, Sperre nach Fehlversuchen, Sitzungsablauf. |
| E6 | Benutzer und Rechte liegen in eigenen Servertabellen, nicht mehr als Objekte im Bestand. |
| E7 | Die Regel „ohne Rechteobjekt darf jeder alles“ entfällt; der erste Verwalter hat alle Rechte. |
| E8 | Leserechte zuerst grob (wer irgendein Leserecht hat, bekommt den ganzen Bestand; als Known Limitation geführt), Filter nach Objektart später (P4c). |
| E9 | Der eingebaute Beispielverein bleibt als Vorführmodus ohne Anmeldung (nie gespeichert). |
| E10 | Die Sicherungsdatei bleibt clientseitig mit Passphrase verschlüsselt; Wiederherstellen nur für Verwalter. |
| E11 | Passwort vergessen: Verwalter setzt ein Einmalpasswort, kein E-Mail-Versand. |
| E12 | Die Arbeit geschieht in Cloud-Sitzungen (Zweig → PR gegen `test`). |
| E13 | `test` → `main` erst am Ende, nach Abschlussprüfung und Handtests, nur auf ausdrückliches Wort des Eigentümers. |

## Vorgehen

„Würgefeige“: Der neue Weg entsteht **neben** dem alten hinter der vorhandenen Naht; der Rückbau kommt erst nach Prüfpunkt
G4. So bleibt `test` nach jedem PR grün und benutzbar, `main` bleibt bis zum Ende auf `v0.1.0`. Rückfallpunkte: Tag
`v0.1.0` (`main`) und Tag `vor-server-umbau` (`test` vor dem Umbau).

**Die Naht:** Alle Schreibwege enden in `Maschine.stellen(...)`: die benannten Aktionen über `aktionAusfuehren`
(`src/io/abgleich/aktion.ts`), alles Übrige über `bestandSchreiben` (`src/ui/bestandKontext.ts`) → `aenderungStarten` →
`aenderungAusfuehren(maschine, 'allgemein', f)`. Eine neue Maschine mit derselben Methode ersetzt den Transport, ohne
die Seiten anzufassen. `Maschine` ist heute eine konkrete Klasse (`src/io/abgleich/maschine.ts`); P6 beginnt mit dem
Herausziehen einer schmalen Schnittstelle.

**Fachregeln, die ihren Ort wechseln statt zu entfallen:** Eindeutigkeitsschlüssel und Lesevoraussetzungen
(`src/logic/abgleich/fachvorgang.ts`), Prüfreihenfolge Echtheit → Nummern → Recht → Anlegen → Eindeutigkeit →
Voraussetzungen → Feldänderung (`anwenden.ts`), „nächste freie Mitgliedsnummer/Mandatsreferenz“, Seitenrechte
(`seiten.ts`: `AKTION_SEITE` ist eine Tabelle, `seiteVon` aber eine `switch`-Funktion mit Feldmuster und
Sonder-IDs — sie wird in P3a erst in Regeldaten umgeformt). Vor dem Rückbau übernehmen P4a/P6 diese Regeln mit Tests.

## Pakete

Zweige beginnen von `test`, jeder PR geht nach `test`. Modelle: **Fable** nur dort, wo ein Fehler Daten offenlegt oder
Rechte aushebelt (P0c, P1, P2, P4a, P9-Server, PZ); **Opus** baut die neue Maschine (P6) und prüft unabhängig mit
frischem Kontext; **Sonnet** Umformungen, Routen, Seiten, Rückbau, Doku; **Haiku** Listen und Abgleiche.

| Nr | Ziel | Agent | Abhängig von | Prüfpunkt |
|---|---|---|---|---|
| P0a | Entscheidungen E1–E13 | Hauptsitzung + Eigentümer | – | G0 (erledigt) |
| P0b | Hoster-Probe `server/bin/umgebung-pruefen.php` (PHP-Version, `intl`, `sodium`, Argon2id, `max_execution_time`, Speicher, Cookie `__Host-`, Zeitmessungen); Ergebnis meldet der Eigentümer | Sonnet | – | Check |
| P0c | Architekturvertrag: Tabellen, API (Routen, Fehlerkennungen, Versionskopf), Prüfreihenfolge, „Basis = Kopf“ atomar (`UPDATE … WHERE wert = :basis`), Protokoll, Auftragsformat ohne Signatur, Bedrohungsmodell, Testplan; als `docs/server-vertrag.md` | Fable, Gegenlesen Opus | P0b | G1 (Eigentümer stimmt zu) |
| P0d | Leseinventar je Seite (Seite → gelesene Objektarten), Vorschlagsquellen im Import, tote Dateien | Sonnet (nur lesen) | – | Stichprobe |
| P0e | Rückfallpunkt, Bestandsgröße (nur Zahlen) | Eigentümer/PC | – | – |
| TA | Importzyklen auflösen (`modell` ↔ `ansichten`/`pruefung`, `beitraege` → `abgleich/sha256`) | Sonnet | – | Check |
| TB | Schema-Versionierung: Tabelle `schema_version`, nummerierte Migrationen statt Datei-Marke | Sonnet | – | PHP-Tests, Opus-Stichprobe |
| P1 | Benutzer, Sitzungen, Anmeldung: Passwort-Hash (Argon2id oder bcrypt nach P0b), Sperrstatus, Verwalter, Pflichtwechsel; Sitzungen in DB (Token-Hash); Cookie `__Host-bv` (HttpOnly, Secure, SameSite=Strict); CSRF über Herkunftsprüfung plus Pflichtkopf; Fehlversuche je Name und Adresse, gleiche Antwortzeit bei unbekanntem Namen; erster Verwalter über Einrichtungscode; Ab-/Anmelden, Passwort ändern | Fable | TB, P0c | G2 |
| P2 | Rechte und Benutzerverwaltung: Recht je Seite mit Gültigkeitstag; Schreiben schließt Lesen ein; niemand gibt sich selbst mehr; mindestens ein nicht gesperrter Verwalter; Entzug streicht künftige Rechte; Sperre beendet Sitzungen; `/ich`, `/benutzer…` | Fable | P1 | G2 |
| P3a | `seiteVon` als Regeldaten, Äquivalenztest alt/neu | Sonnet | P0c | Check |
| P3b | Gemeinsame Tabellen als erzeugte JSON-Datei (Seitenregeln, `AKTION_SEITE`, Objektarten, Schlüsselnormalisierung), PHP-Auswerter, Test „Datei aktuell“, Vertragstest TS = PHP | Sonnet | P3a, P2 | Opus-Review |
| P4a | Schreib- und Lesekern: `GET /bestand`, `GET /aenderungen?seit=N`, `POST /vorgaenge` in einer Transaktion (Sitzung → Version → Basis = Kopf → Recht je Teil → Anlegen → Eindeutigkeit → vorher = aktuell → schreiben → Protokoll); 409 mit Kopfnummer | Fable | P1, P2, P3b | G3 |
| P4b | Nebenrouten: Dokumente auf Sitzung und Seitenrecht, Protokoll-Abruf, `/einrichtung/bestand` (nur leerer Bestand, nur Verwalter), `/sicherung` | Sonnet | P4a | Opus-Stichprobe |
| P4c | Lesefilter nach Objektart (nur wenn E8 = Filter) | Fable | P4a, P0d | Opus-Review |
| P5 | Client: Serverclient (kein Gerätekopf), Anmeldeseite, Sitzungsende, Versionskopf; `useSeitenRecht`/`useDarfLesen` aus `/ich` | Sonnet | P1, P2 | Opus-Review, E2E 01 neu |
| P6 | Neue Maschine: Schnittstelle aus `Maschine` ziehen; `ServerMaschine.stellen` (Auftrag auf Kopfstand bauen, senden, bei 409 nachladen und erneut ausführen, begrenzt); Nachladen bei Fokus und im Takt; Bestand nur im Arbeitsspeicher; neue Betriebsart neben den alten | Opus | P4a, P5 | G4 |
| P7 | Seiten Benutzer und Rechte an die Server-API (Hilfe, Baum, `manual_tests` im selben PR) | Sonnet | P5, P2 | Check, Handtest |
| P8 | Dokumente hoch-/herunterladen; Known Limitation streichen | Sonnet | P4b, P6 | Check, Handtest |
| P9 | Datenschutz und Schwärzen: Löschauftrag mit Zwei-Personen-Regel am Server (zwei Benutzer), Werte aus Feldern, Historie, Protokollteilen und Dokumenten wirklich entfernen; Auskunft Art. 15 bleibt im Client | Fable (Server), Sonnet (Seite) | P4a, P6 | G5 |
| P10 | Sicherung (E10), Wiederherstellen über `/einrichtung/bestand` | Sonnet | P4b, P6 | Opus-Stichprobe |
| P11 | Erstbefüllung: Abbildung → `/einrichtung/bestand` in Portionen (öffentlicher Teil mit erfundenen Daten) | Sonnet | P4b, P6 | Probelauf Eigentümer |
| P12 | Rückbau in fünf PRs nacheinander: (a) Seiten Abgleich, Geräte, Sperre, Vorschläge; (b) `io/abgleich`, Tresor, `local-vault`, Schreibsperre, Wiederbefüllen; (c) Transport-Logik, `logic/geraete`, `echtheit`, `sperre`; (d) alte Servertabellen, Routen, Klassen per Migration; (e) Service Worker, CSP, Freigabe — je Schritt Tests, `manual_tests` und Hilfe | Haiku (Liste), Sonnet | G4 und P6–P11 grün | Check je PR, Opus bei (d) |
| P13 | Doku: `docs/data-model.html`, `docs/architektur.md`, `server/README.md`, `FEATURES_REQUIRED.md`, `CLAUDE.md`, Known Limitations | Sonnet | P12 | Hilfe-Tests |
| P14 | Optional: (b) Lesecache, (c) PHP-Einzelregeln je Aktion | Opus/Fable | P12 | wie P1 |
| PZ | Gesamtprüfung `v0.1.0..test` (Fable) plus `security-review`; Befunde werden Regressionstests | Fable | P13 | G6 |

Ein TOTP-Paket gibt es nicht (E5).

## Wellen

- **Welle 0** (alles parallel): P0b, P0d, TA, TB; danach P0c → G1.
- **Welle 1** (Server-Fundament, für jede Variante nötig; der Client merkt nichts): P1 → P2 nacheinander (beide berühren `App.php` und die Migrationen), daneben P3a.
- **Welle 2:** P3b und P5 parallel, dann P4a.
- **Welle 3:** P6 in zwei PRs (Schnittstelle ziehen, dann Server-Maschine), daneben P4b. Nach G4 parallel P7–P11, höchstens zwei bis drei gleichzeitig (gemeinsame Dateien: `orte.ts`, `baum.ts`, `App.php`).
- **Welle 4:** P12 (a–e streng nacheinander), P13, PZ, Handtests, dann `test` → `main` auf Wort des Eigentümers.

Gleichzeitigkeit: nie zwei Vitest-Läufe zugleich.

## Prüfpunkte

- **Jeder PR:** Check „Tests“ grün; dazu `php server/tests/run.php` auf SQLite und MariaDB. Neue Logik mit Tests, jeder Befund wird ein Regressionstest. Schranken für neuen PHP-Code: `tests/build/serverSql.test.ts` (keine doppelten benannten SQL-Parameter), `tests/logic/hilfe`, `tests/build/sw.test.ts`.
- **G1:** Architekturvertrag von Opus gegengelesen, Eigentümer stimmt zu.
- **G2 (nach P1 und P2):** unabhängiger Opus-Review mit frischem Kontext plus `security-review`. Pflichtfälle: Sitzungsfixierung, Cookie-Attribute, CSRF, Zeitverhalten bei unbekanntem Namen, Sperre beendet Sitzungen, letzter Verwalter, Selbsterhöhung.
- **G3 (nach P4a):** Opus-Review und Nebenläufigkeitstest auf MariaDB (zwei gleichzeitige Aufträge mit derselben Basis: genau einer gewinnt); Negativtest je Prüfschritt; Vertragstest aus P3b.
- **G4 (nach P6):** Äquivalenztest je benannter Aktion (lokales Ergebnis = Serverstand nach dem Nachladen), 409-Wiederholung, E2E mit PHP, Opus-Review; der Eigentümer probiert `test` in der Testinstallation.
- **G5 (nach P9):** Opus-Review; ein Test belegt, dass der geschwärzte Wert in keiner Tabelle, keinem Protokollteil und keiner Sicherung mehr steht; fachliche Prüfung durch den Eigentümer.
- **G6:** Fable-Gesamtprüfung, alle `manual_tests`, dann `test` → `main`.

## Risiken

| Risiko | Gegenmittel |
|---|---|
| Der Server prüft keine Fachregeln: ein angemeldeter Benutzer mit Schreibrecht kann fachlich Falsches schreiben | bewusst so in V2; Known Limitation; Protokoll mit Urheber vom Server; P14c als Ausbau |
| Hoster-Grenzen (Laufzeit, Speicher, kein Argon2, kein InnoDB) | P0b vor P0c; Portionen bei Erstbefüllung und `/bestand` |
| Regeltabellen in TS und PHP laufen auseinander | erzeugte JSON-Datei, Test „Datei aktuell“, Vertragstest |
| Zwei Schreiber zugleich | atomare Kopfnummer, Test auf MariaDB, begrenzte Wiederholung im Client |
| Ganzer Bestand im Browser trotz Seitenrechten | E8; in Stufe 1 offen benannt |
| Einfaktor-Anmeldung bei Erreichbarkeit aus dem Internet | Passwortregeln, Fehlversuchssperre, Ratenbegrenzung, Sitzungsablauf; als Known Limitation führen |
| `test` wochenlang halb umgebaut | neue Betriebsart neben der alten; Rückbau erst nach G4 |
| Verlust geprüfter Eigenschaften beim Rückbau (ca. 750 Transport-Testfälle entfallen) | P12 löscht nur, was P0d als tot listet; Fachregeln vorher in P4a/P6 mit Tests übernommen |
| Echte Daten oder Hoster im öffentlichen Repo | nur erfundene Daten; Probewerte nur beim Eigentümer; Review-Punkt in jedem PR |

Ab P12(d) (alte Tabellen fallen) geht es nur noch über den Tag zurück; deshalb liegt P12 hinter G4 und der Probe des Eigentümers.

## Was nur der Eigentümer oder der PC des Eigentümers kann

- Beim Hoster: Subdomains für Test und Live, Dokumentwurzel auf `public/`, Datenbank anlegen, PHP-Version einstellen, HTTPS, Auftragsverarbeitungsvertrag prüfen.
- `config.php` mit Datenbankpasswort und Hash des Einrichtungscodes: nur im eigenen Terminal, nie in einer Sitzung oder einem Repo.
- Probe und spätere Stände hochladen; Probewerte zurückmelden.
- Ersten Verwalter anlegen, Passwörter vergeben.
- Erstbefüllung mit der echten Sicherung nur auf dem PC des Eigentümers (die Datei verlässt ihn nicht).
- Handtests, fachliche Abnahme des Schwärzens, Freigabeschlüssel erzeugen (falls die Freigabe bleibt), Anweisung `test` → `main`.

## Falls eine Entscheidung anders fällt

- **E2 = nein (Server ohne Klartext, „V2b“):** P3 entfällt am Server; P4a wird ein versionierter Ablageort mit „Basis = Kopf“ und groben Rechten; P1 behält das heutige Verfahren mit abgeleitetem Anmeldegeheimnis und Schlüsselhülle; Passwort-Zurücksetzen (E11) geht nicht ohne Schlüsselhinterlegung; P4c entfällt, P9 bleibt clientseitig.
- **E1 = nein (Fachlogik in PHP):** P3 wird die Portierung von rund 15 700 Zeilen Fachlogik samt rund 790 Testfällen (`intl`, Dezimalgeld, kanonisches JSON werden relevant); P5/P6 werden durch servergerenderte Seiten oder einen dünnen Client ersetzt.
- **Nur Anmeldung (V3):** nur P0, TB, P1, P2 (grob), P5, P7, P13; Geräte, Schreibsperre und Pakete bleiben.

## Fortschritt

| Paket | Stand |
|---|---|
| Rückfallpunkt | Tag `vor-server-umbau` gesetzt |
| P0b | Skript in `test`; die Messwerte des Hosters fehlen noch |
| TB | in `test` |
| TA | fertig: `modell` importiert keinen Nachbarordner mehr, `beitraege` nichts mehr aus `abgleich`; Wächter: `tests/build/importzyklen.test.ts` |
| P0d | fertig: `docs/leseinventar.md` (Seite → Objektarten, Quellen der Vorschläge, Kandidaten für P12); der Import braucht keine Vorschläge (E4) |
