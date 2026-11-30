# Ergebnis: Ende-zu-Ende-Tests (Browser-Szenarien)

Playwright-Skripte gegen die gebaute Einzeldatei `dist/index.html` (über `file://`). Sie laufen **nicht** in `npm test`
(Vitest sammelt nur `src/**/*.test.ts` und `tests/**/*.test.ts`; die Skripte heißen `*.cjs` und liegen in `tests/e2e/`).
Playwright steht nicht in `package.json` und wird von den Skripten über `NODE_PATH` gefunden (z. B. eine globale
Installation, `NODE_PATH=$(npm root -g)`, oder eine vorhandene Kopie im npx-Zwischenspeicher). Passt die erwartete
Browserversion nicht zur vorhandenen, kann ein Vorschaltskript per `NODE_OPTIONS=--require …` `executablePath` setzen.

## Starten

```bash
npm run build && NODE_PATH=$(npm root -g) node tests/e2e/alle.cjs --ohne-build
```

- `alle.cjs` baut (außer mit `--ohne-build`), startet die Szenarien nacheinander und gibt am Ende je Szenario
  „bestanden“, „FEHLGESCHLAGEN“, „übersprungen“ oder „nicht lauffähig“ aus, dazu die Zeile
  `N Szenarien: … bestanden, … fehlgeschlagen, … übersprungen, … nicht lauffähig`.
- Exit-Codes eines Szenarios (`tests/e2e/zusammenfassung.cjs`): 0 bestanden, 1 fehlgeschlagen, 2 nicht lauffähig
  (kein Build, kein Playwright, Server nicht startbar), 3 übersprungen (z. B. ohne PHP). Ein übersprungenes
  Szenario zählt **nicht** als bestanden; der Lauf endet mit 1, sobald eines fehlschlägt oder nicht lauffähig ist.
- Auswahl: `alle.cjs --ohne-build 3 7`; einzeln: `node tests/e2e/03-familie.cjs`.
- Jedes Szenario startet einen frischen Browserkontext (leere IndexedDB) und zählt `console.error` und `pageerror` als
  Fehler.

## Szenarien

| Datei | Inhalt |
|---|---|
| `01-anmeldung.cjs` | Einrichtung, Abmelden, falsche Passphrase, Anmelden, Neuladen |
| `02-mitglieder.cjs` | Liste, Suche, Detail, Wert ab Datum ändern, Verlauf nennt Benutzer und Grund |
| `03-familie.cjs` | Angehörige/r abtrennen; Hauptmitglied: Person aufnehmen, Fehlermeldung |
| `04-anlegen-austritt.cjs` | Pflichtfeld-Fehler, Mitglied anlegen, Austritt erfassen und zurücknehmen |
| `06-dubletten.cjs` | Seite lädt, zeigt Funde |
| `07-tastatur.cjs` | Tab-Reihenfolge Einrichtung/Anmeldung/Detail, Enter sendet, Fokus nach Speichern |
| `08-barrierefreiheit.cjs` | Namen für Felder/Knöpfe/Links, keine doppelten IDs; Kontrastverhältnisse nur ausgegeben |
| `09-zweiter-tab.cjs` | Zweiter Tab lädt; mit `ZWEITER_TAB_NUR_LESEN=1` zusätzlich „nur lesen“ |
| `10-beitragslauf.cjs` | Vorschau, buchen mit Rückfrage, kein zweites Buchen, rückgängig |
| `11-zahlungen.cjs` | Zahlung erfassen, stornieren, Kontoauszug einlesen |
| `12-mahnlauf.cjs` | Mahnlauf buchen und zurücknehmen, Mahnvorlagen mit Platzhaltern |
| `16-schluesselwechsel.cjs` | Schlüsselwechsel nach einer Sperre, gegen den echten Server (`php -S`); ohne PHP übersprungen |
| `17-schwaerzen.cjs` | Schwärzen mit zwei Benutzern, gegen den echten Server; ohne PHP übersprungen |
| `18-zwei-fenster.cjs` | Zwei Fenster eines Geräts: fremde Schlüsseländerung und Löschen |

Die Nummern 05 und 13 bis 15 sind nicht vergeben. **Es gibt kein Szenario** für „Sicherung speichern / einspielen“ und
für „Speichern über Neuladen“; diese Wege prüfen die Unit-Tests (`tests/io/`) und die Handtests
`manual_tests/08_sicherung_und_uebernahme.md`.

## Annahmen über die Oberfläche

- Navigation: Die Räder sind SVG-Gruppen mit `aria-label` („Sicherung · Ich“); `geheZu` klickt in der Brotkrume
  „Start“, wartet die Radanimation ab und aktiviert die Gruppe mit Fokus + Enter, bis die Brotkrume die Seite zeigt.
- Texte werden deutsch gesucht („Ändern / Verlauf“, „Mitglieder suchen“ …). Eine Umbenennung bricht die Tests.
- Die Seite „Import“ heißt in einem Build ohne Importmodul „Import“ (`src/ui/seiten/ImportLeer.tsx`); Szenario 08
  erwartet diesen Titel.
- Getestet wird nur mit dem erfundenen Beispielverein.

## Letzter Lauf (28.11.2026, Branch `claude/audit-2026-11-27`)

Frischer Build (`npm run build`, Exit 0), dann `alle.cjs --ohne-build 1 2 3 4 6 7 8 9 10 11 12 16 17 18`, Chromium
(Headless-Shell 1228) mit Playwright 1.60.0, ohne PHP:

```
14 Szenarien: 12 bestanden, 0 fehlgeschlagen, 2 übersprungen, 0 nicht lauffähig
```

Exit-Code 0. Übersprungen: 16 und 17 (kein PHP). Szenario 08: 37 bestanden, 0 fehlgeschlagen.

## Offen

- Kein Test für Touch/Wischgesten der Räder, kein Viewportwechsel, nur Chromium.
- Kein Szenario für Sicherung speichern/einspielen (siehe oben).
- Die Szenarien 16 und 17 brauchen PHP mit `pdo_sqlite` und `openssl`.
