# Paket „mitglied-anlegen“

## Registrierung der Seite

- Neue Seite `src/ui/seiten/MitgliedNeu.tsx`, Export `MitgliedNeu` (nutzt `useBestand()`), in `App.tsx`
  einzuhängen, z. B. unter „Mitglieder“ (Rad „Mitglieder“, Blatt „Mitglieder“ oder ein eigenes Blatt
  „Neues Mitglied“ in `baum.ts`). Eigene Seiten für Austritt/Anschrift gibt es nicht: `AustrittErfassen.tsx` und
  `AnschriftKontaktNeu.tsx` sind bereits in `MitgliedDetail.tsx` eingebunden.
- Optional: ein Knopf „Neues Mitglied“ auf der Seite „Mitglieder“ (nicht angefasst).

## Zeilen für die CLAUDE.md-Tabelle

| `src/logic/modell/mitglied.ts` | `mitgliedAnlegen` (Person, Anschrift, Kontakte, Einzelmitgliedschaft, Teilnahme haupt, Zahler), `naechsteMitgliedsnummer` (höchste rein numerische Nummer + 1 im Format der vorhandenen, Personennummern zählen mit), `anschriftAnlegen`, `kontaktAnlegen`, `austrittErfassen` (Kündigung/Grund/Austritt als neue Einträge; Familie: alle Teilnahmen enden am Austrittstag), `austrittZuruecknehmen` (Korrektur-Eintrag, Familie: am Austrittstag beendete Teilnahmen wieder offen) |
| `src/ui/seiten/MitgliedNeu.tsx`, `AustrittErfassen.tsx`, `AnschriftKontaktNeu.tsx` | Formular „Neues Mitglied“; Abschnitt „Austritt“ und Knöpfe „Anschrift/Kontakt hinzufügen“ im Detail |

Zusätzlich im Eintrag zu `src/logic/ansichten/mitgliedDetail.ts`: `BEKANNTE_FELDER` je Objektart; bekannte Felder
erscheinen auch ohne Eintrag (Wert `null`, keine Einträge), damit ein erster Wert eingetragen werden kann. Der
Satz „a field with no entry yet cannot be added until „Anlegen/Austritt““ in der Zeile zu `MitgliedDetail.tsx`
entfällt.

## Offene Punkte

- Annahmen: Ein Austritt wird als Eintrag ohne Gültigkeit angelegt (wie im SPG-Import); eine spätere Änderung
  beendet den alten Eintrag am Vortag des Erfassungstags. Die Rücknahme schreibt einen leeren Wert ab heute;
  Kündigungsdatum und -grund bleiben stehen (über „Ändern / Verlauf“ änderbar).
- Familien-Rücknahme öffnet die Teilnahmen wieder, die der Austritt beendet hat (laut Protokoll), höchstens bis zu
  einem Ende, das schon vorher vorgemerkt war. Wurde die Rolle seit dem Austritt nicht geändert, gilt wieder die
  Liste von vorher, mit vorgemerkten Einträgen (Wechsel des Hauptmitglieds). Wer für sich entfernt wurde, auch zum selben Tag, bleibt entfernt.
  Kam der Austritt ohne Protokoll mit den Daten, werden alle am Austrittstag beendeten Teilnahmen wieder geöffnet.
- Der Austritt gilt nur für die ganze Mitgliedschaft; der Austritt einzelner Angehöriger läuft über „Familie“.
- Neue Mitglieder haben keine `spgMitgliedId`; die Mitgliederliste findet die Anschrift jetzt auch über die
  Person (kleine Änderung in `mitgliederliste.ts`).
- Mitgliedsnummer: Zahlen der Personen (Angehörige mit SPG-Nummer) zählen als vergeben. Nicht rein numerische
  Nummern werden bei der Vergabe ignoriert.
- Kein Beitrag wird beim Anlegen zugeordnet und kein Bankkonto/Mandat angelegt (liegt außerhalb des Pakets).
- Kein Duplikat-Hinweis bei gleichem Namen und Geburtsdatum.
