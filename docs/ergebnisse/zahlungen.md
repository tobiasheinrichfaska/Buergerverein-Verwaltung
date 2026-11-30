# Ergebnis Paket `zahlungen`

## Registrierung der Seite

Bereits erledigt (laut Auftrag erlaubt): `src/ui/App.tsx` (`rueckstaende` → `RueckstaendeReiter`) und
`geplant: true` bei `rueckstaende` in `baum.ts` entfernt. `RueckstaendeReiter` verdrahtet „Mitglied öffnen“
wie `MitgliederReiter` (Detailseite statt Liste).

## Zeilen für die CLAUDE.md-Tabelle

| `src/logic/beitraege/zahlungen.ts` | `zahlungErfassen` (Kontobuchung Art `zahlung`, Bezug Mitgliedschaft + Zahler), `zahlungStornieren` (Gegenbuchung Art `soll` mit `bezug.stornoVon`, einmalig, nichts wird gelöscht), `kontoauszugLesen` (CSV: `;` `,` Tab, Kopfzeile erkannt, deutsches Datum/Betrag, Cent per String-Parsing, Fehler mit Zeilennummer), `betragParsen`, `datumParsen`, `zahlungenZuordnen` (Vorschlag je Zeile mit Treffergrund Mitgliedsnummer/Mandatsreferenz/IBAN/Name und Sicherheit hoch/mittel/keine; bucht nichts) |
| `src/logic/beitraege/rueckstaende.ts` | `rueckstaende(b, tag, filter)`: offener Saldo je Mitgliedschaft, älteste offene Forderung (Zahlungen tilgen die ältesten zuerst), Alter in Tagen, Status, Hauptmitglied als Ansprechperson, Summe; `rueckstaendeAlsCsv` |
| `src/logic/ansichten/mitgliedDetail.ts` | exportiert zusätzlich `saldoCent`, `SOLL`, `ZAHLUNG` (gemeinsam mit den Rückständen) |
| `src/ui/seiten/Rueckstaende.tsx`, `RueckstaendeReiter.tsx` | Seite „Rückstände“: Liste, Filter, Sortierung, CSV; „Zahlung erfassen“ mit Storno; „Kontoauszug einlesen“ mit Bestätigung je Zeile |
| `manual_tests/15_rueckstaende.md` | MT-15-01–15-03 |

## Offene Punkte

- Storno ist eine Gegenbuchung der Art `soll` (kein neuer Buchungsschlüssel), erkennbar an `bezug.stornoVon`; die Auswertung „Buchungen“ zeigt sie als `soll`.
- Kontoauszug: Spaltennamen der gängigen Bankexporte (Sparkasse/Volksbank-ähnlich) sind geraten, nicht gegen echte Dateien geprüft; mehrdeutiges „1,234“ wird abgelehnt. Eine Datei mit Fehlerzeilen wird ganz abgelehnt.
- Zuordnung über IBAN gilt nur für die Konten des Zahlers/der Mandate der Mitgliedschaft. Mitgliedsnummer ohne Stichwort („Mitglied“, „Nr“) im Text zählt nur „unsicher“.
- Rückstände enthalten nur Mitgliedschaften mit Buchungen; das Soll für das laufende Jahr wird nicht erzeugt (kein Beitragslauf).
