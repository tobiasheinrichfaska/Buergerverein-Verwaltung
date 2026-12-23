# Paket „mitglied-anlegen“

## Registrierung der Seite

- Neue Seite `src/ui/seiten/MitgliedNeu.tsx`, Export `MitgliedNeu` (nutzt `useBestand()`), in `App.tsx`
  einzuhängen, z. B. unter „Mitglieder“ (Rad „Mitglieder“, Blatt „Mitglieder“ oder ein eigenes Blatt
  „Neues Mitglied“ in `baum.ts`). Eigene Seiten für Austritt/Anschrift gibt es nicht: `AustrittErfassen.tsx` und
  `AnschriftKontaktNeu.tsx` sind bereits in `MitgliedDetail.tsx` eingebunden.
- Optional: ein Knopf „Neues Mitglied“ auf der Seite „Mitglieder“ (nicht angefasst).

## Zeilen für die CLAUDE.md-Tabelle

| `src/logic/modell/mitglied.ts` | `mitgliedAnlegen` (Person, Anschrift, Kontakte, Einzelmitgliedschaft, Teilnahme haupt, Zahler), `naechsteMitgliedsnummer` (höchste rein numerische Nummer + 1 im Format der vorhandenen, Personennummern zählen mit), `anschriftAnlegen`, `kontaktAnlegen`, `austrittErfassen` (Kündigung/Grund/Austritt als neue Einträge; Familie: alle Teilnahmen enden am Austrittstag), `austrittZuruecknehmen` (Korrektur-Eintrag, Familie: Teilnahmen wieder wie vor dem Austritt, abgelehnt, wenn das nicht eindeutig ist) |
| `src/ui/seiten/MitgliedNeu.tsx`, `AustrittErfassen.tsx`, `AnschriftKontaktNeu.tsx` | Formular „Neues Mitglied“; Abschnitt „Austritt“ und Knöpfe „Anschrift/Kontakt hinzufügen“ im Detail |

Zusätzlich im Eintrag zu `src/logic/ansichten/mitgliedDetail.ts`: `BEKANNTE_FELDER` je Objektart; bekannte Felder
erscheinen auch ohne Eintrag (Wert `null`, keine Einträge), damit ein erster Wert eingetragen werden kann. Der
Satz „a field with no entry yet cannot be added until „Anlegen/Austritt““ in der Zeile zu `MitgliedDetail.tsx`
entfällt.

## Offene Punkte

- Annahmen: Ein Austritt wird als Eintrag ohne Gültigkeit angelegt (wie im SPG-Import); eine spätere Änderung
  beendet den alten Eintrag am Vortag des Erfassungstags. Die Rücknahme schreibt einen leeren Wert ab heute;
  Kündigungsdatum und -grund bleiben stehen (über „Ändern / Verlauf“ änderbar).
- Familie: Zurücknehmen und Verschieben (früher, später; Kasten „Austritt“ und Feld „Austritt“) stellen die Rollen von
  vor dem Erfassen genau wieder her (laut Protokoll) und beenden sie am neuen Tag. Entscheidung des Inhabers: Das geht
  nur, wenn es eindeutig ist, sonst wird es abgelehnt und nichts geändert. Abgelehnt wird es, wenn seit dem Erfassen
  Rollen, Teilnahmen, Zahler oder Personen geändert wurden oder beim Erfassen schon etwas davon für nach dem
  Austrittstag vorgemerkt war. Es zählen die Werte an jedem Tag: Eine zurückgeänderte Änderung steht nicht mehr im Weg.
  Das Verschieben des Austritts selbst ist keine Änderung. Der Zahler wird dabei nie angefasst.
- Kam der Austritt mit den übernommenen Daten, gelten alle Teilnahmen, die am Austrittstag enden, als von ihm beendet.
- Ausweg nach einer Ablehnung: zurückändern oder die Familie als neue Mitgliedschaft weiterführen (Hilfe „Austritt
  erfassen, ändern oder zurücknehmen“). Für einen früheren Austrittstag gibt es nur das Zurückändern.
- Der Austritt gilt nur für die ganze Mitgliedschaft; der Austritt einzelner Angehöriger läuft über „Familie“.
- Neue Mitglieder haben keine `spgMitgliedId`; die Mitgliederliste findet die Anschrift jetzt auch über die
  Person (kleine Änderung in `mitgliederliste.ts`).
- Mitgliedsnummer: Zahlen der Personen (Angehörige mit SPG-Nummer) zählen als vergeben. Nicht rein numerische
  Nummern werden bei der Vergabe ignoriert.
- Kein Beitrag wird beim Anlegen zugeordnet und kein Bankkonto/Mandat angelegt (liegt außerhalb des Pakets).
- Kein Duplikat-Hinweis bei gleichem Namen und Geburtsdatum.
