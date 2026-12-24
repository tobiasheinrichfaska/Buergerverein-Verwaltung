# Paket beitragslauf

## Registrierung der Seite

Bereits eingetragen (erlaubt in der Aufgabe): `src/ui/App.tsx` (`beitraege` → `Beitraege`, benannter Export aus
`src/ui/seiten/Beitraege.tsx`), `src/logic/navigation/baum.ts` (`geplant: true` bei `beitraege` entfernt).

## Zeilen für die CLAUDE.md-Tabelle

| `src/logic/beitraege/lauf.ts` | Beitragslauf: `laufVorschau` (aktive Zuordnungen am Stichtag, Zahlweise j/h/v(q)/m, Cent-Teilung mit Restcent auf den ersten Raten, „nicht zuordenbar“ für unbekannte Kennungen, „schon gebucht“), `laufBuchen` (alles oder nichts, `kontobuchung` art `soll`, `bezug` `{mitgliedschaftId, personId?, zuordnungId, laufId, periode, zeitraum}`), `laufRueckgaengig` (Gegenbuchungen art `stornoSoll` mit `storniertId`), `laeufe` |
| `src/ui/seiten/Beitraege.tsx` | Seite „Beiträge“: Zeitraum, Vorschau, Buchen mit Rückfrage, Liste der Läufe mit Rückgängig |
| `manual_tests/14_beitragslauf.md` | MT-14-01–14-05 |

## Offene Punkte

- SPG-Kennung für vierteljährlich ist `v` (SPG-Tabelle `tbl_Zahlweise`), nicht `q`; beide werden
  als vierteljährlich gelesen. `s` (sonstige) und alle anderen Kennungen sind „nicht zuordenbar“, `-` (keine)
  bucht nichts (Meldung nur, wenn ein Beitrag über 0 € zugeordnet ist). Im Beispielverein kommen `j`, `-`, `m` vor.
- Neue Buchungsart `stornoSoll`: in den Mengen `ZAHLUNG` von `ansichten/mitgliedDetail.ts` und
  `auswertung/ausfuehren.ts` ergänzt (mindert den Kontostand; getestet über die Detailansicht, nicht über die Auswertung).
- Fälligkeit = erster Tag des Raten-Monats; Satz und aktive Zuordnungen werden am Stichtag beurteilt;
  keine anteilige Berechnung für Zuordnungen, die erst im Jahr beginnen.
- Eine Zuordnung, die nach dem Stichtag beginnt oder endet, wird für spätere Raten desselben Laufs nicht neu beurteilt.
- `laufBuchen` bucht nur noch nicht gebuchte Positionen (neu beurteilt am aktuellen Bestand); gibt es nichts
  Neues, wird mit „Schon gebucht“ abgelehnt statt einen leeren Lauf zu speichern.
- Eine am Fälligkeitstag beendete Beitragsart wird nicht berechnet und je Zuordnung einmal gemeldet; die Seite
  „Beitragsarten“ zählt ihre Zuordnungen dann nicht mehr mit.
- MT-Nummer 14 angenommen.
