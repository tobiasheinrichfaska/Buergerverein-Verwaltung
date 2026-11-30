# Bürgerverein-Verwaltung

> **Nicht unabhängig geprüft – nicht mit echten Daten einsetzen.** Weder die App noch der PHP-Server wurde von
> jemand Unabhängigem auf Sicherheit geprüft. Die Tests des Servers laufen im GitHub-Check auf SQLite und
> MariaDB 10.11 (Job `server-mariadb`). Es wird kein Signierschlüssel für Veröffentlichungen mitgeliefert
> (siehe [`docs/veroeffentlichung.md`](docs/veroeffentlichung.md)). Mehrere Funktionen (u. a. Datenschutz: Auskunft,
> Anonymisieren, Löschfristen) sind noch in Entwicklung.

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](https://www.gnu.org/licenses/agpl-3.0)

Mitgliederverwaltung für einen Verein (Web-App, deutsche Oberfläche). Die Daten liegen verschlüsselt auf den Geräten
der Vorstandsmitglieder; ein kleiner PHP-Server dient nur als Austauschpunkt und Sicherung und kann nichts lesen.

**Stand:** in Entwicklung, nicht geprüft, noch nicht im Einsatz. Alle Daten in den Tests und im eingebauten Beispielverein sind erfunden.

## Was drin ist

- Stammdaten: Personen, Mitgliedschaften (auch Familien), Beitragsarten und Beitragsläufe, Zahlungen und Rückstände,
  Mandate, SEPA-Lastschriftdatei (pain.008), Mahnwesen, Dokumente je Mitglied
- Auswertungen (Konfigurator) und Geburtstagsliste, Datenschutz-Funktionen (Auskunft, Einwilligungen, Anonymisieren)
- Rechte je Benutzer, eine Schreibsperre für die ganze App, Arbeit ohne Verbindung mit Vorschlägen, Gerätesperre
- Import als **Modul**: Die Schnittstelle ist in `src/logic/import/modul.ts`; ein Modul für ein bestimmtes
  Programm gehört nicht zu diesem Repo, ohne Modul sagt die Seite „Import“ das.

Aufbau und Entscheidungen in Kürze: [`docs/architektur.md`](docs/architektur.md). Server: [`server/README.md`](server/README.md).

## Voraussetzungen

- Node.js 24 und npm
- PHP 8.3 mit den Erweiterungen `pdo_sqlite`, `pdo_mysql` und `openssl` (nur für den Server und seine Tests)

## Bauen und prüfen

```bash
npm ci
npm run typecheck && npm run lint && npm run format:check
npm test
npm run build            # dist/index.html, eine einzige Datei
php server/tests/run.php
```

Entwicklungsserver: `npm run dev` (Port 5181). Ende-zu-Ende-Szenarien in `tests/e2e/` brauchen Playwright.

## Bibliotheken

React, `rad-navi` (Rad-Navigation), `local-vault` (verschlüsselter Speicher im Browser), `sepa-lastschrift`
(SEPA-Lastschriftdateien pain.008 und SEPA-Prüfungen) und `e-rechnung-schreiber` (E-Rechnungen nach EN 16931). Die Lizenztexte stehen in der
App unter „Hilfe“ und in `THIRD-PARTY-NOTICES.md`.

## Mitarbeit

Fehler und Ideen: [GitHub Issues](https://github.com/tobiasheinrichfaska/Buergerverein-Verwaltung/issues).
Siehe [CONTRIBUTING.md](CONTRIBUTING.md). Echte Mitgliedsdaten, Zugangsdaten und Schlüssel gehören nie in dieses Repo.

## Lizenz

GNU Affero General Public License v3.0 (AGPLv3); eine kommerzielle Lizenz ist möglich, siehe
[LICENSE_COMMERCIAL.md](LICENSE_COMMERCIAL.md) und [LICENSE](LICENSE).

Copyright (C) 2026 Tobias Heinrich
