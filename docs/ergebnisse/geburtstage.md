# Ergebnis: Paket „geburtstage“

## Registrierung der Seite

- `src/ui/App.tsx`: Seite `Geburtstage` aus `src/ui/seiten/Geburtstage.tsx` (`export function Geburtstage()`)
  einer Seite im Bereich „Auswertungen“ zuordnen.
- `src/logic/navigation/baum.ts`: Seite „Geburtstage“ im Bereich Auswertungen eintragen.

## Zeilen für die CLAUDE.md-Tabelle

| `src/logic/ansichten/geburtstage.ts` | Birthday list: `geburtstageImZeitraum` (active members on the birthday, age, 29.2. → 28.2. in non-leap years, count of members without birth date), rules per age group as data (`Regel`: `ab`, `bis`, `bezeichnung`, `aktion`, optional `alter` list / `jahrestakt`; first match wins; `STANDARDREGELN` = proposal), stored as object `auswertung:geburtstage`, field `regeln` (JSON text with validity) via `regelnLesen`/`regelnSpeichern`; `nachMonat`, `alsText`, `alsCsv` |
| `src/ui/seiten/Geburtstage.tsx` | Page „Geburtstage“: period (default next 30 days), list by month, copy as text, CSV download (UTF-8 BOM, semicolon), view/edit rules |

Außerdem: `manual_tests/06_geburtstage.md` (MT-07–10) in die Zeile „Manual tests“ aufnehmen.

## Offene Punkte

- Geändert außerhalb des Pakets (minimal): Objektart `auswertung` in `src/logic/modell/typen.ts` und in
  `OBJEKTARTEN` von `src/logic/speicher/vereinsstand.ts` (sonst wäre ein gespeicherter Bestand mit den Regeln
  nicht lesbar).
- Die SPG-Ehrung `GS` (Geburtstag in der Vereinszeitschrift erwähnt) wird noch nicht ausgewertet (kein „schon erwähnt“-Hinweis in der Liste).
- Geburtsdatum: Wert am Tag „von“; Mitglied „aktiv“ am Geburtstag selbst. Ohne Geburtsdatum gezählt = aktive Personen am Tag „von“.
- Standardregeln sind ein Vorschlag (ab 90 „Ehrung“ erfunden); der Verein legt sie fest.
- Neue Regeln gelten ab heute; ein rückwirkendes Datum bietet die Seite nicht an.
- 29.2. wird in Nicht-Schaltjahren am 28.2. gefeiert.
- Aktion „Vereinsheft“ nur mit gültiger Einwilligung `geburtstagVeroeffentlichung` (am Geburtstag und, wenn er vorbei ist, auch heute).
