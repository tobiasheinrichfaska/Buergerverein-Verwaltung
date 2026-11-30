# Paket beitragsarten

## Registrierung der Seite

In `src/ui/App.tsx` die Seite `Beitragsarten` (`src/ui/seiten/Beitragsarten.tsx`, benannter Export) für
den Knoten `beitragsarten` einhängen; in `src/logic/navigation/baum.ts` bei `beitragsarten` `geplant: true`
entfernen.

## Zeilen für die CLAUDE.md-Tabelle

| `src/logic/modell/beitraege.ts` | Beitragsarten, Sätze (`betragJahr`, Euro, Dezimal, ≤ 2 Nachkommastellen) mit „gültig ab“, Beitragszuordnung |
| `src/logic/ansichten/beitragsarten.ts` | Ansicht je Beitragsart: Satz am Tag, Satzverlauf, Anzahl, Jahressumme (Cent) |
| `src/ui/seiten/Beitragsarten.tsx`, `BeitragZuordnen.tsx` | Seite „Beitragsarten“; „Beitrag zuordnen“ bei der Mitgliedschaft |
| `manual_tests/05_beitragsarten.md` | MT-07–10 |

## Offene Punkte

- Einheit unverändert: `betragJahr` = Euro als Dezimalzahl (wie der SPG-Import); Summen intern in Cent.
- Beenden (Beitragsart und Zuordnung) über ein Feld `gueltig` (true, mit `gueltigBis`); importierte Objekte
  haben es nicht und gelten als immer in Kraft.
- Das Familien-Kennzeichen (`familie`) gibt es nur bei in der App angelegten Beitragsarten; der Import setzt es nicht.
- Zahlweise und Status sind Freitext (Import: SPG-Kennungen); die Bedeutung von SPG-Zahlweise/Status ist offen.
- Zuordnungen für Angehörige mit eigenem Beitrag (`personId`) kann die Logik, die Oberfläche legt nur je Mitgliedschaft an.
- MT-Nummern 07–10 angenommen; bei Kollision in der Integration umnummerieren.
